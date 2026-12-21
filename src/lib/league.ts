import crypto from 'crypto';
import { db } from './db';
import { simulateMatch } from './match-engine';

function newId() { return crypto.randomUUID(); }

export async function ensureLeagueFixtures(seasonId: string): Promise<void> {
  const season = await db.leagueSeason.findUnique({ where: { id: seasonId }, include: { server: { include: { clubs: { orderBy: { sortOrder: 'asc' }, select: { id: true } } } } } });
  if (!season) return;
  const existing = await db.leagueMatch.count({ where: { seasonId } });
  if (existing > 0) return;

  const clubIds = season.server.clubs.map(c => c.id);
  // Round robin (circle method). If odd, add BYE (not needed for 10).
  const ids = [...clubIds];
  if (ids.length % 2 === 1) ids.push('BYE');
  const n = ids.length;
  const half = n / 2;
  const rounds: Array<Array<[string,string]>> = [];
  const arr = [...ids];
  for (let round = 0; round < n - 1; round++) {
    const pairs: Array<[string,string]> = [];
    for (let i = 0; i < half; i++) {
      const home = arr[i];
      const away = arr[n - 1 - i];
      if (home !== 'BYE' && away !== 'BYE') pairs.push([home, away]);
    }
    rounds.push(pairs);
    // rotate (keep first fixed)
    const fixed = arr[0];
    const rest = arr.slice(1);
    rest.unshift(rest.pop() as string);
    arr.splice(0, arr.length, fixed, ...rest);
  }
  // second leg (swap home/away)
  const secondLeg = rounds.map((pairs) => pairs.map(([h,a]) => [a,h] as [string,string]));

  const allRounds = [...rounds, ...secondLeg];
  const rows: any[] = [];
  let matchweek = 1;
  for (const pairs of allRounds) {
    for (const [homeClubId, awayClubId] of pairs) {
      rows.push({
        id: newId(),
        seasonId,
        serverId: season.serverId,
        homeClubId,
        awayClubId,
        status: 'SCHEDULED',
        matchweek,
      });
    }
    matchweek++;
  }

  // createMany in chunks
  for (let i = 0; i < rows.length; i += 50) {
    await db.leagueMatch.createMany({ data: rows.slice(i, i + 50) });
  }
}

export async function simulateNextMatchweek(serverId: string): Promise<{ ok: boolean; played: number; error?: string }> {
  const season = await db.leagueSeason.findFirst({ where: { serverId, isCurrent: true } });
  if (!season) return { ok: false, played: 0, error: 'No active season found.' };
  await ensureLeagueFixtures(season.id);

  // If preseason, move to active on first simulation
  if (season.status === 'PRESEASON') {
    await db.leagueSeason.update({ where: { id: season.id }, data: { status: 'ACTIVE' } });
  }

  const next = await db.leagueMatch.findFirst({
    where: { seasonId: season.id, status: 'SCHEDULED' },
    orderBy: [{ matchweek: 'asc' }, { id: 'asc' }],
    select: { matchweek: true },
  });
  if (!next || next.matchweek == null) {
    await db.leagueSeason.update({ where: { id: season.id }, data: { status: 'COMPLETED' } });
    return { ok: true, played: 0 };
  }

  const matches = await db.leagueMatch.findMany({
    where: { seasonId: season.id, status: 'SCHEDULED', matchweek: next.matchweek },
    orderBy: { id: 'asc' },
  });
  if (matches.length === 0) return { ok: true, played: 0 };

  let played = 0;
  for (const match of matches) {
    const result = await db.$transaction(async (tx) => {
      const fresh = await tx.leagueMatch.findUnique({ where: { id: match.id } });
      if (!fresh || fresh.status !== 'SCHEDULED') return false;

      const [homeClub, awayClub] = await Promise.all([
        tx.club.findUnique({ where: { id: fresh.homeClubId }, include: { players: true, lineup: { include: { slots: true } } } }),
        tx.club.findUnique({ where: { id: fresh.awayClubId }, include: { players: true, lineup: { include: { slots: true } } } }),
      ]);
      if (!homeClub || !awayClub) return false;

      const sim = simulateMatch(
        {
          clubId: homeClub.id,
          name: homeClub.name,
          formation: homeClub.lineup?.formation || '4-3-3',
          players: homeClub.players.map((p) => ({
            id: p.id, ovr: p.ovr, age: p.age, mainPosition: p.mainPosition,
            pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling, defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
            playstyles: (p as any).playstyles || '[]',
          })),
          slots: (homeClub.lineup?.slots || []).map((s) => ({ playerId: s.playerId, slotType: s.slotType as any, slotIndex: s.slotIndex, position: s.position })),
        },
        {
          clubId: awayClub.id,
          name: awayClub.name,
          formation: awayClub.lineup?.formation || '4-3-3',
          players: awayClub.players.map((p) => ({
            id: p.id, ovr: p.ovr, age: p.age, mainPosition: p.mainPosition,
            pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling, defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
            playstyles: (p as any).playstyles || '[]',
          })),
          slots: (awayClub.lineup?.slots || []).map((s) => ({ playerId: s.playerId, slotType: s.slotType as any, slotIndex: s.slotIndex, position: s.position })),
        },
        `${season.id}-${fresh.id}-${fresh.matchweek}`
      );

      await tx.leagueMatch.update({
        where: { id: fresh.id },
        data: { status: 'PLAYED', homeGoals: sim.homeGoals, awayGoals: sim.awayGoals, playedAt: new Date() },
      });

      // Update standings atomically inside same tx.
      const homeRow = await tx.leagueStanding.findUnique({ where: { seasonId_clubId: { seasonId: season.id, clubId: fresh.homeClubId } } });
      const awayRow = await tx.leagueStanding.findUnique({ where: { seasonId_clubId: { seasonId: season.id, clubId: fresh.awayClubId } } });
      if (!homeRow || !awayRow) throw new Error('Standing row missing');

      const homeWin = sim.homeGoals > sim.awayGoals;
      const awayWin = sim.awayGoals > sim.homeGoals;
      const draw = sim.homeGoals === sim.awayGoals;

      await tx.leagueStanding.update({
        where: { id: homeRow.id },
        data: {
          played: homeRow.played + 1,
          won: homeRow.won + (homeWin ? 1 : 0),
          drawn: homeRow.drawn + (draw ? 1 : 0),
          lost: homeRow.lost + (awayWin ? 1 : 0),
          goalsFor: homeRow.goalsFor + sim.homeGoals,
          goalsAgainst: homeRow.goalsAgainst + sim.awayGoals,
          goalDifference: (homeRow.goalsFor + sim.homeGoals) - (homeRow.goalsAgainst + sim.awayGoals),
          points: homeRow.points + (homeWin ? 3 : draw ? 1 : 0),
        },
      });
      await tx.leagueStanding.update({
        where: { id: awayRow.id },
        data: {
          played: awayRow.played + 1,
          won: awayRow.won + (awayWin ? 1 : 0),
          drawn: awayRow.drawn + (draw ? 1 : 0),
          lost: awayRow.lost + (homeWin ? 1 : 0),
          goalsFor: awayRow.goalsFor + sim.awayGoals,
          goalsAgainst: awayRow.goalsAgainst + sim.homeGoals,
          goalDifference: (awayRow.goalsFor + sim.awayGoals) - (awayRow.goalsAgainst + sim.homeGoals),
          points: awayRow.points + (awayWin ? 3 : draw ? 1 : 0),
        },
      });

      return true;
    });
    if (result) played++;
  }

  // If no more scheduled matches, mark completed.
  const remaining = await db.leagueMatch.count({ where: { seasonId: season.id, status: 'SCHEDULED' } });
  if (remaining === 0) {
    await db.leagueSeason.update({ where: { id: season.id }, data: { status: 'COMPLETED' } });
  }

  return { ok: true, played };
}
