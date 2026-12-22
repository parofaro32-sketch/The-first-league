import crypto from 'crypto';
import { db } from './db';
import { simulateMatch, createLiveState, advanceLiveMatch, finalizeReport, type LiveState, type MatchReport } from './match-engine';

function newId() { return crypto.randomUUID(); }
function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }

export async function ensureLeagueFixtures(seasonId: string): Promise<void> {
  const season = await db.leagueSeason.findUnique({ where: { id: seasonId }, include: { server: { include: { clubs: { orderBy: { sortOrder: 'asc' }, select: { id: true } } } } } });
  if (!season) return;
  const existing = await db.leagueMatch.count({ where: { seasonId } });
  if (existing > 0) return;

  const clubIds = season.server.clubs.map(c => c.id);
  const ids = [...clubIds];
  if (ids.length % 2 === 1) ids.push('BYE');
  const n = ids.length;
  const half = n / 2;
  const rounds: Array<Array<[string, string]>> = [];
  const arr = [...ids];
  for (let round = 0; round < n - 1; round++) {
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < half; i++) {
      const home = arr[i];
      const away = arr[n - 1 - i];
      if (home !== 'BYE' && away !== 'BYE') pairs.push([home, away]);
    }
    rounds.push(pairs);
    const fixed = arr[0];
    const rest = arr.slice(1);
    rest.unshift(rest.pop() as string);
    arr.splice(0, arr.length, fixed, ...rest);
  }
  const secondLeg = rounds.map((pairs) => pairs.map(([h, a]) => [a, h] as [string, string]));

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

  for (let i = 0; i < rows.length; i += 50) {
    await db.leagueMatch.createMany({ data: rows.slice(i, i + 50) });
  }
}

async function getSimTeam(tx: any, clubId: string) {
  const club = await tx.club.findUnique({
    where: { id: clubId },
    include: { players: true, lineup: { include: { slots: true } } },
  });
  if (!club) return null;
  return {
    clubId: club.id,
    name: club.name,
    formation: club.lineup?.formation || '4-3-3',
    tacticsJson: (club.lineup as any)?.tacticsJson || '{}',
    players: club.players.map((p: any) => ({
      id: p.id,
      name: `${p.firstName} ${p.lastName}`,
      ovr: p.ovr,
      age: p.age,
      mainPosition: p.mainPosition,
      pace: p.pace,
      shooting: p.shooting,
      passing: p.passing,
      dribbling: p.dribbling,
      defending: p.defending,
      physical: p.physical,
      goalkeeping: p.goalkeeping,
      playstyles: p.playstyles || '[]',
    })),
    slots: (club.lineup?.slots || []).map((s: any) => ({
      playerId: s.playerId,
      slotType: s.slotType as 'STARTER' | 'BENCH',
      slotIndex: s.slotIndex,
      position: s.position,
    })),
  };
}

function serializeLiveState(state: LiveState) {
  return JSON.stringify(state);
}
function parseLiveState(raw: string | null | undefined): LiveState | null {
  if (!raw) return null;
  try { return JSON.parse(raw) as LiveState; } catch { return null; }
}

function reportToMatchUpdate(report: MatchReport, state: LiveState) {
  return {
    homeGoals: report.homeGoals,
    awayGoals: report.awayGoals,
    homeShots: report.homeShots,
    awayShots: report.awayShots,
    homeOnTarget: report.homeOnTarget,
    awayOnTarget: report.awayOnTarget,
    homePossession: report.homePossession,
    awayPossession: report.awayPossession,
    currentMinute: report.currentMinute,
    homeTacticsJson: state ? undefined : undefined,
    report: JSON.stringify(report),
    liveState: serializeLiveState(state),
  };
}

async function finalizePlayedMatch(tx: any, matchId: string, seasonId: string, report: MatchReport, state: LiveState, kickoffAt: Date | null) {
  const fresh = await tx.leagueMatch.findUnique({ where: { id: matchId } });
  if (!fresh || fresh.status === 'PLAYED') return false;

  await tx.leagueMatch.update({
    where: { id: matchId },
    data: {
      status: 'PLAYED',
      homeGoals: report.homeGoals,
      awayGoals: report.awayGoals,
      homeShots: report.homeShots,
      awayShots: report.awayShots,
      homeOnTarget: report.homeOnTarget,
      awayOnTarget: report.awayOnTarget,
      homePossession: report.homePossession,
      awayPossession: report.awayPossession,
      currentMinute: 90,
      playedAt: new Date(),
      kickoffAt: kickoffAt ?? fresh.kickoffAt ?? new Date(),
      report: JSON.stringify(report),
      liveState: serializeLiveState({ ...state, finished: true, minute: 90 }),
    } as any,
  });

  const [homeRow, awayRow] = await Promise.all([
    tx.leagueStanding.findUnique({ where: { seasonId_clubId: { seasonId, clubId: fresh.homeClubId } } }),
    tx.leagueStanding.findUnique({ where: { seasonId_clubId: { seasonId, clubId: fresh.awayClubId } } }),
  ]);
  if (!homeRow || !awayRow) throw new Error('Standing row missing');

  const homeWin = report.homeGoals > report.awayGoals;
  const awayWin = report.awayGoals > report.homeGoals;
  const draw = report.homeGoals === report.awayGoals;

  await tx.leagueStanding.update({
    where: { id: homeRow.id },
    data: {
      played: homeRow.played + 1,
      won: homeRow.won + (homeWin ? 1 : 0),
      drawn: homeRow.drawn + (draw ? 1 : 0),
      lost: homeRow.lost + (awayWin ? 1 : 0),
      goalsFor: homeRow.goalsFor + report.homeGoals,
      goalsAgainst: homeRow.goalsAgainst + report.awayGoals,
      goalDifference: (homeRow.goalsFor + report.homeGoals) - (homeRow.goalsAgainst + report.awayGoals),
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
      goalsFor: awayRow.goalsFor + report.awayGoals,
      goalsAgainst: awayRow.goalsAgainst + report.homeGoals,
      goalDifference: (awayRow.goalsFor + report.awayGoals) - (awayRow.goalsAgainst + report.homeGoals),
      points: awayRow.points + (awayWin ? 3 : draw ? 1 : 0),
    },
  });

  return true;
}

export async function startNextMatchweek(serverId: string): Promise<{ ok: boolean; started: number; matchweek: number | null; error?: string }> {
  const season = await db.leagueSeason.findFirst({ where: { serverId, isCurrent: true } });
  if (!season) return { ok: false, started: 0, matchweek: null, error: 'No active season found.' };
  await ensureLeagueFixtures(season.id);

  if (season.status === 'PRESEASON') {
    await db.leagueSeason.update({ where: { id: season.id }, data: { status: 'ACTIVE' } });
  }

  // If there is already a LIVE matchweek, do not start another.
  const live = await db.leagueMatch.findFirst({
    where: { seasonId: season.id, status: 'LIVE' as any },
    orderBy: [{ matchweek: 'asc' }, { id: 'asc' }],
    select: { matchweek: true },
  });
  if (live?.matchweek != null) {
    return { ok: true, started: 0, matchweek: live.matchweek };
  }

  const next = await db.leagueMatch.findFirst({
    where: { seasonId: season.id, status: 'SCHEDULED' },
    orderBy: [{ matchweek: 'asc' }, { id: 'asc' }],
    select: { matchweek: true },
  });
  if (!next || next.matchweek == null) {
    await db.leagueSeason.update({ where: { id: season.id }, data: { status: 'COMPLETED' } });
    return { ok: true, started: 0, matchweek: null };
  }

  const matches = await db.leagueMatch.findMany({
    where: { seasonId: season.id, status: 'SCHEDULED', matchweek: next.matchweek },
    orderBy: { id: 'asc' },
  });
  if (matches.length === 0) return { ok: true, started: 0, matchweek: next.matchweek };

  const kickoffAt = new Date();
  let started = 0;
  for (const match of matches) {
    const ok = await db.$transaction(async (tx) => {
      const fresh = await tx.leagueMatch.findUnique({ where: { id: match.id } });
      if (!fresh || fresh.status !== 'SCHEDULED') return false;
      const [home, away] = await Promise.all([getSimTeam(tx, fresh.homeClubId), getSimTeam(tx, fresh.awayClubId)]);
      if (!home || !away) return false;
      const seedKey = `${season.id}-${fresh.id}-${fresh.matchweek}`;
      let state = createLiveState(seedKey);
      // capture starting tactics
      (state as any).lastHomeTacticsHash = home.tacticsJson || '{}';
      (state as any).lastAwayTacticsHash = away.tacticsJson || '{}';
      state = advanceLiveMatch(state, home as any, away as any, 1, seedKey); // kickoff + first minute
      const report = finalizeReport(home as any, away as any, state);
      await tx.leagueMatch.update({
        where: { id: fresh.id },
        data: {
          status: 'LIVE' as any,
          kickoffAt,
          currentMinute: state.minute,
          homeGoals: report.homeGoals,
          awayGoals: report.awayGoals,
          homeShots: report.homeShots,
          awayShots: report.awayShots,
          homeOnTarget: report.homeOnTarget,
          awayOnTarget: report.awayOnTarget,
          homePossession: report.homePossession,
          awayPossession: report.awayPossession,
          homeTacticsJson: home.tacticsJson || '{}',
          awayTacticsJson: away.tacticsJson || '{}',
          liveState: serializeLiveState(state),
          report: JSON.stringify({ ...report, status: 'LIVE' }),
        } as any,
      });
      return true;
    });
    if (ok) started++;
  }

  return { ok: true, started, matchweek: next.matchweek };
}

export async function advanceMatchById(matchId: string, opts?: { forceToEnd?: boolean }): Promise<{ ok: boolean; status: string; minute: number; error?: string }> {
  const match = await db.leagueMatch.findUnique({ where: { id: matchId } });
  if (!match) return { ok: false, status: 'NOT_FOUND', minute: 0, error: 'Match not found.' };
  if (match.status === 'PLAYED') return { ok: true, status: 'PLAYED', minute: 90 };
  if (match.status !== 'LIVE') return { ok: true, status: match.status, minute: (match as any).currentMinute ?? 0 };

  const now = Date.now();
  const kickoff = ((match as any).kickoffAt as Date | null)?.getTime() ?? now;
  // 1 match minute every 5 real seconds (a full match ~7.5 minutes). Adjustable.
  const elapsedMinutes = Math.floor(Math.max(0, now - kickoff) / 5000);
  const targetMinute = opts?.forceToEnd ? 90 : clamp(elapsedMinutes, 1, 90);
  const currentMinute = (match as any).currentMinute ?? 0;
  if (targetMinute <= currentMinute && !opts?.forceToEnd) {
    return { ok: true, status: 'LIVE', minute: currentMinute };
  }

  return await db.$transaction(async (tx) => {
    const fresh = await tx.leagueMatch.findUnique({ where: { id: matchId } });
    if (!fresh) return { ok: false, status: 'NOT_FOUND', minute: 0, error: 'Match not found.' };
    if (fresh.status === 'PLAYED') return { ok: true, status: 'PLAYED', minute: 90 };
    if (fresh.status !== 'LIVE') return { ok: true, status: fresh.status, minute: (fresh as any).currentMinute ?? 0 };

    const [home, away] = await Promise.all([getSimTeam(tx, fresh.homeClubId), getSimTeam(tx, fresh.awayClubId)]);
    if (!home || !away) return { ok: false, status: 'ERROR', minute: (fresh as any).currentMinute ?? 0, error: 'Teams not found.' };

    const seedKey = `${fresh.seasonId}-${fresh.id}-${fresh.matchweek}`;
    let state = parseLiveState((fresh as any).liveState);
    if (!state) {
      state = createLiveState(seedKey);
      (state as any).lastHomeTacticsHash = (fresh as any).homeTacticsJson || home.tacticsJson || '{}';
      (state as any).lastAwayTacticsHash = (fresh as any).awayTacticsJson || away.tacticsJson || '{}';
    }

    // Apply latest manager tactics (mid-match changes take effect on next simulated minute)
    state.lastHomeTacticsHash = state.lastHomeTacticsHash ?? ((fresh as any).homeTacticsJson || '{}');
    state.lastAwayTacticsHash = state.lastAwayTacticsHash ?? ((fresh as any).awayTacticsJson || '{}');

    const nextMinute = opts?.forceToEnd ? 90 : clamp(targetMinute, state.minute + 1, 90);
    state = advanceLiveMatch(state, home as any, away as any, nextMinute, seedKey);
    const report = finalizeReport(home as any, away as any, state);

    if (state.finished || nextMinute >= 90) {
      await finalizePlayedMatch(tx, fresh.id, fresh.seasonId, { ...report, status: 'PLAYED', currentMinute: 90 }, { ...state, finished: true, minute: 90 }, (fresh as any).kickoffAt ?? null);
      const remaining = await tx.leagueMatch.count({ where: { seasonId: fresh.seasonId, status: { in: ['SCHEDULED', 'LIVE'] as any } } });
      if (remaining === 0) {
        await tx.leagueSeason.update({ where: { id: fresh.seasonId }, data: { status: 'COMPLETED' } });
      }
      return { ok: true, status: 'PLAYED', minute: 90 };
    }

    await tx.leagueMatch.update({
      where: { id: fresh.id },
      data: {
        status: 'LIVE' as any,
        currentMinute: state.minute,
        homeGoals: report.homeGoals,
        awayGoals: report.awayGoals,
        homeShots: report.homeShots,
        awayShots: report.awayShots,
        homeOnTarget: report.homeOnTarget,
        awayOnTarget: report.awayOnTarget,
        homePossession: report.homePossession,
        awayPossession: report.awayPossession,
        homeTacticsJson: home.tacticsJson || '{}',
        awayTacticsJson: away.tacticsJson || '{}',
        liveState: serializeLiveState(state),
        report: JSON.stringify({ ...report, status: 'LIVE' }),
      } as any,
    });

    return { ok: true, status: 'LIVE', minute: state.minute };
  });
}

export async function advanceLiveMatchesForServer(serverId: string): Promise<{ advanced: number; finished: number }> {
  const season = await db.leagueSeason.findFirst({ where: { serverId, isCurrent: true }, select: { id: true } });
  if (!season) return { advanced: 0, finished: 0 };
  const liveMatches = await db.leagueMatch.findMany({
    where: { seasonId: season.id, status: 'LIVE' as any },
    select: { id: true },
    orderBy: [{ matchweek: 'asc' }, { id: 'asc' }],
  });
  let advanced = 0;
  let finished = 0;
  for (const m of liveMatches) {
    const r = await advanceMatchById(m.id).catch(() => null);
    if (r?.ok) {
      advanced++;
      if (r.status === 'PLAYED') finished++;
    }
  }
  return { advanced, finished };
}

export async function simulateNextMatchweek(serverId: string, opts?: { finishLive?: boolean }): Promise<{ ok: boolean; played: number; error?: string; started?: number; matchweek?: number | null; mode?: string }> {
  // New behavior: start next matchweek as LIVE (full match view + mid-match tactics).
  // If a LIVE matchweek exists, advance it.
  const season = await db.leagueSeason.findFirst({ where: { serverId, isCurrent: true } });
  if (!season) return { ok: false, played: 0, error: 'No active season found.' };
  await ensureLeagueFixtures(season.id);

  const live = await db.leagueMatch.findFirst({ where: { seasonId: season.id, status: 'LIVE' as any }, select: { id: true, matchweek: true } });
  if (live) {
    if (opts?.finishLive) {
      const liveMatches = await db.leagueMatch.findMany({
        where: { seasonId: season.id, status: 'LIVE' as any },
        select: { id: true },
        orderBy: [{ matchweek: 'asc' }, { id: 'asc' }],
      });
      let played = 0;
      for (const m of liveMatches) {
        const r = await finishLiveMatchNow(m.id).catch(() => null);
        if (r?.ok && r.status === 'PLAYED') played++;
      }
      return { ok: true, played, matchweek: (live as any).matchweek ?? null, mode: 'live_finished_now' };
    }
    const adv = await advanceLiveMatchesForServer(serverId);
    // If still live after natural advance, do nothing more (managers watch live).
    const stillLive = await db.leagueMatch.count({ where: { seasonId: season.id, status: 'LIVE' as any } });
    if (stillLive > 0) return { ok: true, played: 0, started: 0, matchweek: (live as any).matchweek ?? null, mode: 'live_advanced' };
    return { ok: true, played: adv.finished, matchweek: (live as any).matchweek ?? null, mode: 'live_finished' };
  }

  const started = await startNextMatchweek(serverId);
  if (!started.ok) return { ok: false, played: 0, error: started.error };
  return { ok: true, played: 0, started: started.started, matchweek: started.matchweek, mode: 'started_live' };
}

export async function finishLiveMatchNow(matchId: string) {
  return advanceMatchById(matchId, { forceToEnd: true });
}
