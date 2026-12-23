import crypto from 'crypto';
import { db } from './db';
import { simulateMatch, createLiveState, advanceLiveMatch, finalizeReport, type LiveState, type MatchReport, queueSubstitution } from './match-engine';

function newId() { return crypto.randomUUID(); }
function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }

function matchdayKickoff(seasonStart: Date, matchweek: number): Date {
  // One matchday per day. Default kickoff 18:00:00 UTC.
  const d = new Date(Date.UTC(seasonStart.getUTCFullYear(), seasonStart.getUTCMonth(), seasonStart.getUTCDate(), 18, 0, 0, 0));
  d.setUTCDate(d.getUTCDate() + Math.max(0, matchweek - 1));
  return d;
}

function defaultSeasonStart(): Date {
  // Stable default: next day 18:00 UTC from "now" at creation time, but we store it on season.
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 18, 0, 0, 0));
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

export async function ensureLeagueFixtures(seasonId: string): Promise<void> {
  const season = await db.leagueSeason.findUnique({ where: { id: seasonId }, include: { server: { include: { clubs: { orderBy: { sortOrder: 'asc' }, select: { id: true } } } } } });
  if (!season) return;

  // Ensure season has a startsAt (persisted schedule anchor).
  let seasonStart = (season as any).startsAt as Date | null;
  if (!seasonStart) {
    seasonStart = defaultSeasonStart();
    await db.leagueSeason.update({ where: { id: seasonId }, data: { startsAt: seasonStart } as any }).catch(() => {});
  }

  const existingCount = await db.leagueMatch.count({ where: { seasonId } });
  if (existingCount > 0) {
    // Backfill missing scheduledKickoffAt for existing fixtures (idempotent, no regeneration).
    const missing = await db.leagueMatch.findMany({
      where: { seasonId, scheduledKickoffAt: null as any },
      select: { id: true, matchweek: true },
      take: 500,
    }).catch(() => [] as any[]);
    for (const m of missing as any[]) {
      if (!m.matchweek) continue;
      await db.leagueMatch.update({
        where: { id: m.id },
        data: { scheduledKickoffAt: matchdayKickoff(seasonStart!, m.matchweek) } as any,
      }).catch(() => {});
    }
    return;
  }

  const clubIds = season.server.clubs.map((c: any) => c.id);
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

  const allRounds = [...rounds, ...secondLeg]; // 18 matchdays for 10 clubs
  const rows: any[] = [];
  let matchweek = 1;
  for (const pairs of allRounds) {
    for (const [homeClubId, awayClubId] of pairs) {
      rows.push({
        id: `lm_${seasonId}_mw${matchweek}_${homeClubId}_${awayClubId}`.slice(0, 80),
        seasonId,
        serverId: season.serverId,
        homeClubId,
        awayClubId,
        status: 'SCHEDULED',
        phase: 'PREMATCH',
        matchweek,
        scheduledKickoffAt: matchdayKickoff(seasonStart!, matchweek),
      });
    }
    matchweek++;
  }

  for (let i = 0; i < rows.length; i += 50) {
    try {
      await db.leagueMatch.createMany({ data: rows.slice(i, i + 50) } as any);
    } catch (e: any) {
      // Idempotent safety: unique constraint means fixtures already exist for this slice.
      if (e?.code !== 'P2002') throw e;
    }
  }
}

async function getSimTeam(tx: any, clubId: string) {
  const club = await tx.club.findUnique({
    where: { id: clubId },
    include: { players: true, lineup: { include: { slots: true } }, ownership: { select: { userId: true } } },
  });
  if (!club) return null;
  return {
    clubId: club.id,
    name: club.name,
    formation: club.lineup?.formation || '4-3-3',
    tacticsJson: (club.lineup as any)?.tacticsJson || '{}',
    managerId: club.ownership?.userId ?? null,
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

function serializeLiveState(state: LiveState) { return JSON.stringify(state); }
function parseLiveState(raw: string | null | undefined): LiveState | null {
  if (!raw) return null;
  try {
    const v: any = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    // Normalize old v1 states into v2 shape.
    if (!v.version || v.version < 2) {
      v.version = 2;
      v.phase = v.phase || (v.finished ? 'FULL_TIME' : (v.minute >= 45 ? 'SECOND_HALF' : 'FIRST_HALF'));
      v.homePossessionTicks = v.homePossessionTicks ?? 50;
      v.awayPossessionTicks = v.awayPossessionTicks ?? 50;
      v.homeXg = v.homeXg ?? 0;
      v.awayXg = v.awayXg ?? 0;
      v.homeCorners = v.homeCorners ?? 0;
      v.awayCorners = v.awayCorners ?? 0;
      v.homeFouls = v.homeFouls ?? 0;
      v.awayFouls = v.awayFouls ?? 0;
      v.homeYellowCards = v.homeYellowCards ?? 0;
      v.awayYellowCards = v.awayYellowCards ?? 0;
      v.homePasses = v.homePasses ?? 0;
      v.awayPasses = v.awayPasses ?? 0;
      v.homePassesCompleted = v.homePassesCompleted ?? 0;
      v.awayPassesCompleted = v.awayPassesCompleted ?? 0;
      v.homeTackles = v.homeTackles ?? 0;
      v.awayTackles = v.awayTackles ?? 0;
      v.homeInterceptions = v.homeInterceptions ?? 0;
      v.awayInterceptions = v.awayInterceptions ?? 0;
      v.homeSaves = v.homeSaves ?? 0;
      v.awaySaves = v.awaySaves ?? 0;
      v.seq = v.seq ?? (Array.isArray(v.events) ? v.events.length : 0);
      v.playerStats = v.playerStats ?? {};
      v.homeOnPitch = v.homeOnPitch ?? [];
      v.awayOnPitch = v.awayOnPitch ?? [];
      v.homeBench = v.homeBench ?? [];
      v.awayBench = v.awayBench ?? [];
      v.homeSubsUsed = v.homeSubsUsed ?? 0;
      v.awaySubsUsed = v.awaySubsUsed ?? 0;
      v.pendingHomeSubs = v.pendingHomeSubs ?? [];
      v.pendingAwaySubs = v.pendingAwaySubs ?? [];
      v.homeFatigue = v.homeFatigue ?? {};
      v.awayFatigue = v.awayFatigue ?? {};
      v.ball = v.ball ?? { x: 50, y: 50, possession: 'home' };
      v.events = Array.isArray(v.events) ? v.events : [];
    }
    // Ensure required arrays/objects exist even for partial v2 states
    v.events = Array.isArray(v.events) ? v.events : [];
    v.playerStats = v.playerStats && typeof v.playerStats === 'object' ? v.playerStats : {};
    v.homeOnPitch = Array.isArray(v.homeOnPitch) ? v.homeOnPitch : [];
    v.awayOnPitch = Array.isArray(v.awayOnPitch) ? v.awayOnPitch : [];
    v.homeBench = Array.isArray(v.homeBench) ? v.homeBench : [];
    v.awayBench = Array.isArray(v.awayBench) ? v.awayBench : [];
    v.pendingHomeSubs = Array.isArray(v.pendingHomeSubs) ? v.pendingHomeSubs : [];
    v.pendingAwaySubs = Array.isArray(v.pendingAwaySubs) ? v.pendingAwaySubs : [];
    v.homeFatigue = v.homeFatigue && typeof v.homeFatigue === 'object' ? v.homeFatigue : {};
    v.awayFatigue = v.awayFatigue && typeof v.awayFatigue === 'object' ? v.awayFatigue : {};
    v.ball = v.ball && typeof v.ball === 'object' ? v.ball : { x: 50, y: 50, possession: 'home' };
    v.seq = typeof v.seq === 'number' ? v.seq : (v.events.length || 0);
    return v as LiveState;
  } catch {
    return null;
  }
}

async function ensureSquadSnapshot(tx: any, matchId: string, home: any, away: any) {
  const existing = await tx.matchSquadPlayer.count({ where: { matchId } });
  if (existing > 0) return;
  const rows: any[] = [];
  const make = (team: any, side: 'home' | 'away') => {
    const starterSlots = (team.slots || []).filter((s: any) => s.slotType === 'STARTER');
    const benchSlots = (team.slots || []).filter((s: any) => s.slotType === 'BENCH');
    const starterIds = new Set(starterSlots.map((s: any) => s.playerId));
    const benchIds = new Set(benchSlots.map((s: any) => s.playerId));
    for (const p of team.players) {
      const slot = starterSlots.find((s: any) => s.playerId === p.id) || benchSlots.find((s: any) => s.playerId === p.id);
      rows.push({
        id: newId(),
        matchId,
        clubId: team.clubId,
        playerId: p.id,
        playerName: p.name,
        isStarter: starterIds.has(p.id) || (!starterIds.size && !benchIds.size),
        startSlotIndex: slot?.slotIndex ?? null,
        position: slot?.position || p.mainPosition,
        shirtNumber: null,
        ovr: p.ovr,
        pace: p.pace,
        shooting: p.shooting,
        passing: p.passing,
        dribbling: p.dribbling,
        defending: p.defending,
        physical: p.physical,
        goalkeeping: p.goalkeeping,
        playstyles: p.playstyles || '[]',
      });
    }
  };
  make(home, 'home');
  make(away, 'away');
  for (let i = 0; i < rows.length; i += 100) {
    try {
      await tx.matchSquadPlayer.createMany({ data: rows.slice(i, i + 100) } as any);
    } catch (e: any) {
      if (e?.code !== 'P2002') throw e;
    }
  }
}

async function persistNewEvents(tx: any, matchId: string, state: LiveState, lastSeq: number) {
  const newEvents = (state.events || []).filter((e: any) => (e.seq ?? 0) > lastSeq);
  if (newEvents.length === 0) return lastSeq;
  const rows = newEvents.map((e: any) => ({
    id: newId(),
    matchId,
    seq: e.seq ?? 0,
    minute: e.minute ?? 0,
    addedTime: e.addedTime ?? 0,
    type: e.type,
    clubSide: e.club || 'neutral',
    teamName: e.teamName ?? null,
    playerId: e.playerId ?? null,
    playerName: e.playerName ?? null,
    secondaryPlayerId: e.secondaryPlayerId ?? null,
    secondaryPlayerName: e.secondaryPlayerName ?? null,
    outcome: e.outcome ?? null,
    text: e.text ?? '',
    scoreHome: e.scoreAfter?.home ?? state.homeGoals ?? 0,
    scoreAway: e.scoreAfter?.away ?? state.awayGoals ?? 0,
    metaJson: e.meta ? JSON.stringify(e.meta) : (e.tag ? JSON.stringify({ tag: e.tag }) : null),
  }));
  for (let i = 0; i < rows.length; i += 100) {
    try {
      await tx.matchEvent.createMany({ data: rows.slice(i, i + 100) } as any);
    } catch (e: any) {
      // Idempotent safety for duplicate seq/event inserts.
      if (e?.code !== 'P2002') throw e;
    }
  }
  return newEvents.reduce((m: number, e: any) => Math.max(m, e.seq ?? 0), lastSeq);
}

async function persistPlayerStats(tx: any, matchId: string, state: LiveState) {
  const rows = Object.values(state.playerStats || {});
  for (const s of rows) {
    await tx.matchPlayerStat.upsert({
      where: { matchId_playerId: { matchId, playerId: s.playerId } },
      create: {
        id: newId(),
        matchId,
        clubId: s.clubId,
        playerId: s.playerId,
        playerName: s.playerName,
        position: s.position,
        minutes: s.minutes,
        goals: s.goals,
        assists: s.assists,
        shots: s.shots,
        shotsOnTarget: s.shotsOnTarget,
        passesCompleted: s.passesCompleted,
        passesAttempted: s.passesAttempted,
        tackles: s.tackles,
        interceptions: s.interceptions,
        saves: s.saves,
        yellowCards: s.yellowCards,
        redCards: s.redCards,
        rating: s.rating,
      },
      update: {
        minutes: s.minutes,
        goals: s.goals,
        assists: s.assists,
        shots: s.shots,
        shotsOnTarget: s.shotsOnTarget,
        passesCompleted: s.passesCompleted,
        passesAttempted: s.passesAttempted,
        tackles: s.tackles,
        interceptions: s.interceptions,
        saves: s.saves,
        yellowCards: s.yellowCards,
        redCards: s.redCards,
        rating: s.rating,
      },
    });
  }
}

async function applyPendingCommands(tx: any, matchId: string, state: LiveState, home: any, away: any) {
  const cmds = await tx.matchCommand.findMany({
    where: { matchId, status: 'PENDING' },
    orderBy: [{ createdAt: 'asc' }],
    take: 50,
  });

  for (const cmd of cmds) {
    try {
      const payload = JSON.parse(cmd.payloadJson || '{}');
      const isHome = cmd.clubId === home.clubId;
      const isAway = cmd.clubId === away.clubId;
      if (!isHome && !isAway) {
        await tx.matchCommand.update({ where: { id: cmd.id }, data: { status: 'REJECTED', resultJson: JSON.stringify({ error: 'Club not in match.' }), appliedAt: new Date() } });
        continue;
      }
      const side: 'home' | 'away' = isHome ? 'home' : 'away';

      if (cmd.type === 'SUBSTITUTION') {
        const outPlayerId = String(payload.outPlayerId || '');
        const inPlayerId = String(payload.inPlayerId || '');
        const res = queueSubstitution(state, side, outPlayerId, inPlayerId, state.minute);
        if (res.ok) {
          await tx.matchCommand.update({ where: { id: cmd.id }, data: { status: 'APPLIED', resultJson: JSON.stringify({ ok: true }), appliedAt: new Date(), requestedMinute: state.minute } });
        } else {
          await tx.matchCommand.update({ where: { id: cmd.id }, data: { status: 'REJECTED', resultJson: JSON.stringify({ error: res.error || 'Invalid substitution.' }), appliedAt: new Date() } });
        }
        continue;
      }

      if (cmd.type === 'TACTICS') {
        // Tactics are applied via lineup.tacticsJson read on each tick; mark as applied.
        await tx.matchCommand.update({ where: { id: cmd.id }, data: { status: 'APPLIED', resultJson: JSON.stringify({ ok: true, note: 'Tactics will be used on next simulation tick.' }), appliedAt: new Date(), requestedMinute: state.minute } });
        continue;
      }

      await tx.matchCommand.update({ where: { id: cmd.id }, data: { status: 'REJECTED', resultJson: JSON.stringify({ error: 'Unknown command type.' }), appliedAt: new Date() } });
    } catch (err: any) {
      await tx.matchCommand.update({ where: { id: cmd.id }, data: { status: 'REJECTED', resultJson: JSON.stringify({ error: 'Command failed.' }), appliedAt: new Date() } }).catch(() => {});
    }
  }
}

async function finalizePlayedMatch(tx: any, matchId: string, seasonId: string, report: MatchReport, state: LiveState, kickoffAt: Date | null, alreadyPersistedSeq?: number) {
  const fresh = await tx.leagueMatch.findUnique({ where: { id: matchId } });
  if (!fresh || fresh.status === 'PLAYED') return false;

  await tx.leagueMatch.update({
    where: { id: matchId },
    data: {
      status: 'PLAYED',
      phase: 'FULL_TIME',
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
      lastEventSeq: state.seq ?? (fresh as any).lastEventSeq ?? 0,
      resultProcessedAt: new Date(),
    } as any,
  });

  // Completion notifications (idempotent best effort)
  try {
    if (!(fresh as any).completedNotifiedAt) {
      const [homeOwner, awayOwner] = await Promise.all([
        tx.clubOwnership.findUnique({ where: { clubId: fresh.homeClubId }, select: { userId: true } }),
        tx.clubOwnership.findUnique({ where: { clubId: fresh.awayClubId }, select: { userId: true } }),
      ]);
      const [homeClub, awayClub] = await Promise.all([
        tx.club.findUnique({ where: { id: fresh.homeClubId }, select: { name: true } }),
        tx.club.findUnique({ where: { id: fresh.awayClubId }, select: { name: true } }),
      ]);
      const title = 'Match completed';
      const msg = `FT: ${homeClub?.name || 'Home'} ${report.homeGoals}-${report.awayGoals} ${awayClub?.name || 'Away'} (MW ${fresh.matchweek ?? '-'}).`;
      if (homeOwner?.userId) await tx.notification.create({ data: { id: newId(), userId: homeOwner.userId, type: 'MATCH_COMPLETED', title, message: msg, data: JSON.stringify({ matchId: fresh.id, matchweek: fresh.matchweek }), read: false } as any }).catch(() => {});
      if (awayOwner?.userId) await tx.notification.create({ data: { id: newId(), userId: awayOwner.userId, type: 'MATCH_COMPLETED', title, message: msg, data: JSON.stringify({ matchId: fresh.id, matchweek: fresh.matchweek }), read: false } as any }).catch(() => {});
      await tx.leagueMatch.update({ where: { id: fresh.id }, data: { completedNotifiedAt: new Date() } as any }).catch(() => {});
    }
  } catch {}

  const prevSeq = alreadyPersistedSeq ?? ((fresh as any).lastEventSeq ?? 0);
  await persistNewEvents(tx, matchId, state, prevSeq);
  await persistPlayerStats(tx, matchId, state);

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
    select: { id: true },
  });
  if (matches.length === 0) return { ok: true, started: 0, matchweek: next.matchweek };

  let started = 0;
  let firstError: string | undefined;
  for (const match of matches) {
    const r = await tryKickoffScheduledMatch(match.id, { force: true }).catch((e: any) => ({ ok: false, error: e?.message || 'Kickoff failed.' }));
    if ((r as any)?.started) started++;
    else if (!firstError && (r as any)?.error) firstError = (r as any).error;
  }

  if (started === 0 && firstError) {
    return { ok: false, started: 0, matchweek: next.matchweek, error: firstError };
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

    // Ensure squad snapshot exists (for matches started before this upgrade)
    await ensureSquadSnapshot(tx, fresh.id, home, away);

    // Apply queued manager commands (subs). Tactics are read from live lineup each tick.
    await applyPendingCommands(tx, fresh.id, state, home, away);

    // Apply latest manager tactics (mid-match changes take effect on next simulated minute)
    state.lastHomeTacticsHash = state.lastHomeTacticsHash ?? ((fresh as any).homeTacticsJson || '{}');
    state.lastAwayTacticsHash = state.lastAwayTacticsHash ?? ((fresh as any).awayTacticsJson || '{}');

    const nextMinute = opts?.forceToEnd ? 90 : clamp(targetMinute, state.minute + 1, 90);
    state = advanceLiveMatch(state, home as any, away as any, nextMinute, seedKey);
    const report = finalizeReport(home as any, away as any, state);

    const prevSeq = (fresh as any).lastEventSeq ?? 0;
    const lastEventSeq = await persistNewEvents(tx, fresh.id, state, prevSeq);
    await persistPlayerStats(tx, fresh.id, state);

    if (state.finished || nextMinute >= 90) {
      await finalizePlayedMatch(tx, fresh.id, fresh.seasonId, { ...report, status: 'PLAYED', currentMinute: 90 }, { ...state, finished: true, minute: 90 }, (fresh as any).kickoffAt ?? null, lastEventSeq);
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
        phase: state.phase,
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
        lastEventSeq,
        simulationSeed: (fresh as any).simulationSeed ?? state.seed,
        simulationVersion: 2,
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


function hasValidSavedLineup(team: any): boolean {
  const slots = team?.slots || [];
  const starters = slots.filter((s: any) => s.slotType === 'STARTER');
  if (starters.length !== 11) return false;
  const playerIds = new Set((team?.players || []).map((p: any) => p.id));
  // must have a GK and all starters belong to club
  const hasGk = starters.some((s: any) => String(s.position || '').toUpperCase() === 'GK');
  if (!hasGk) return false;
  return starters.every((s: any) => playerIds.has(s.playerId));
}

function buildLineupSnapshot(team: any) {
  const starters = (team.slots || []).filter((s: any) => s.slotType === 'STARTER').sort((a: any, b: any) => a.slotIndex - b.slotIndex);
  const bench = (team.slots || []).filter((s: any) => s.slotType === 'BENCH').sort((a: any, b: any) => a.slotIndex - b.slotIndex);
  const byId = new Map((team.players || []).map((p: any) => [p.id, p]));
  return {
    formation: team.formation || '4-3-3',
    tacticsJson: team.tacticsJson || '{}',
    managerId: team.managerId ?? null,
    starters: starters.map((s: any) => {
      const p: any = byId.get(s.playerId);
      return { playerId: s.playerId, slotIndex: s.slotIndex, position: s.position, name: p?.name ?? null, ovr: p?.ovr ?? null };
    }),
    bench: bench.map((s: any) => {
      const p: any = byId.get(s.playerId);
      return { playerId: s.playerId, slotIndex: s.slotIndex, position: s.position, name: p?.name ?? null, ovr: p?.ovr ?? null };
    }),
  };
}

async function ensureMatchNotifications(matchId: string) {
  const match = await db.leagueMatch.findUnique({
    where: { id: matchId },
    include: {
      homeClub: { include: { ownership: { select: { userId: true } } } },
      awayClub: { include: { ownership: { select: { userId: true } } } },
      season: { select: { name: true } },
    },
  }) as any;
  if (!match) return;
  const homeUserId = match.homeClub?.ownership?.userId;
  const awayUserId = match.awayClub?.ownership?.userId;
  const now = new Date();
  const kickoff = match.scheduledKickoffAt ? new Date(match.scheduledKickoffAt) : null;
  const titleBase = `Matchday ${match.matchweek ?? ''}`.trim();

  // Pre-match notification (once)
  if (!match.preMatchNotifiedAt && kickoff) {
    const msUntil = kickoff.getTime() - now.getTime();
    if (msUntil <= 24 * 60 * 60 * 1000 && msUntil > -60 * 60 * 1000) {
      const bodyHome = `${titleBase}: ${match.homeClub.name} vs ${match.awayClub.name} is scheduled for ${kickoff.toLocaleString()}. Prepare your lineup.`;
      const bodyAway = `${titleBase}: ${match.awayClub.name} @ ${match.homeClub.name} is scheduled for ${kickoff.toLocaleString()}. Prepare your lineup.`;
      if (homeUserId) await db.notification.create({ data: { id: newId(), userId: homeUserId, type: 'FIXTURE_UPCOMING', title: 'Upcoming fixture', message: bodyHome, data: JSON.stringify({ matchId: match.id, matchweek: match.matchweek }), read: false } as any }).catch(() => {});
      if (awayUserId) await db.notification.create({ data: { id: newId(), userId: awayUserId, type: 'FIXTURE_UPCOMING', title: 'Upcoming fixture', message: bodyAway, data: JSON.stringify({ matchId: match.id, matchweek: match.matchweek }), read: false } as any }).catch(() => {});
      await db.leagueMatch.update({ where: { id: match.id }, data: { preMatchNotifiedAt: now } as any }).catch(() => {});
    }
  }

  // Kickoff reminder (once, when within 15 min or started)
  if (!match.kickoffNotifiedAt && kickoff) {
    const msUntil = kickoff.getTime() - now.getTime();
    if (msUntil <= 15 * 60 * 1000 && msUntil > -60 * 60 * 1000) {
      const msg = `${titleBase}: ${match.homeClub.name} vs ${match.awayClub.name} kickoff is near. Confirm your lineup and be ready.`;
      if (homeUserId) await db.notification.create({ data: { id: newId(), userId: homeUserId, type: 'FIXTURE_KICKOFF_SOON', title: 'Kickoff reminder', message: msg, data: JSON.stringify({ matchId: match.id }), read: false } as any }).catch(() => {});
      if (awayUserId) await db.notification.create({ data: { id: newId(), userId: awayUserId, type: 'FIXTURE_KICKOFF_SOON', title: 'Kickoff reminder', message: msg, data: JSON.stringify({ matchId: match.id }), read: false } as any }).catch(() => {});
      await db.leagueMatch.update({ where: { id: match.id }, data: { kickoffNotifiedAt: now } as any }).catch(() => {});
    }
  }
}

export async function ensureFixtureNotificationsForServer(serverId: string) {
  const season = await db.leagueSeason.findFirst({ where: { serverId, isCurrent: true }, select: { id: true } });
  if (!season) return;
  const upcoming = await db.leagueMatch.findMany({
    where: { seasonId: season.id, status: 'SCHEDULED' as any },
    select: { id: true },
    orderBy: [{ matchweek: 'asc' }, { scheduledKickoffAt: 'asc' }],
    take: 20,
  }).catch(() => [] as any[]);
  for (const m of upcoming) {
    await ensureMatchNotifications(m.id).catch(() => {});
  }
}

export async function tryKickoffScheduledMatch(matchId: string, opts?: { force?: boolean }): Promise<{ ok: boolean; started?: boolean; reason?: string; error?: string }> {
  return await db.$transaction(async (tx) => {
    const match = await tx.leagueMatch.findUnique({ where: { id: matchId } }) as any;
    if (!match) return { ok: false, error: 'Match not found.' };
    if (match.status === 'PLAYED') return { ok: true, started: false, reason: 'already_played' };
    if (match.status === 'LIVE') return { ok: true, started: false, reason: 'already_live' };
    if (match.status !== 'SCHEDULED') return { ok: false, error: 'Match is not scheduled.' };

    const now = new Date();
    const scheduled = match.scheduledKickoffAt ? new Date(match.scheduledKickoffAt) : null;
    const bothReady = !!match.homeReady && !!match.awayReady;

    // Determine if kickoff should happen now.
    let shouldKick = !!opts?.force;
    if (!shouldKick && bothReady) {
      // Both managers ready => short synchronized countdown, then kick off automatically.
      if (!match.kickoffAt) {
        const target = new Date(now.getTime() + 30_000); // 30s synchronized countdown
        await tx.leagueMatch.update({ where: { id: match.id }, data: { kickoffAt: target } as any });
        return { ok: true, started: false, reason: 'countdown' };
      } else {
        const target = new Date(match.kickoffAt);
        if (target.getTime() <= now.getTime()) shouldKick = true;
        else return { ok: true, started: false, reason: 'countdown' };
      }
    }
    if (!shouldKick && scheduled && scheduled.getTime() <= now.getTime()) {
      shouldKick = true; // scheduled kickoff time passed - auto kickoff with saved lineups
    }
    if (!shouldKick) return { ok: true, started: false, reason: 'not_due' };

    const [home, away] = await Promise.all([getSimTeam(tx, match.homeClubId), getSimTeam(tx, match.awayClubId)]);
    if (!home || !away) return { ok: false, error: 'Teams not found.' };

    const homeValid = hasValidSavedLineup(home);
    const awayValid = hasValidSavedLineup(away);

    // If scheduled time passed but a lineup is missing, reschedule (never silently generate XI).
    if (!homeValid || !awayValid) {
      if (opts?.force) {
        return { ok: false, error: !homeValid && !awayValid ? 'Both clubs must save a valid lineup before kickoff.' : !homeValid ? 'Home club has no valid saved lineup.' : 'Away club has no valid saved lineup.' };
      }
      const next = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      next.setUTCMinutes(0, 0, 0);
      next.setUTCHours(18, 0, 0, 0);
      const reason = !homeValid && !awayValid ? 'Both clubs missing valid saved lineups at kickoff.' : !homeValid ? 'Home club missing valid saved lineup at kickoff.' : 'Away club missing valid saved lineup at kickoff.';
      await tx.leagueMatch.update({
        where: { id: match.id },
        data: {
          scheduledKickoffAt: next,
          kickoffAt: null,
          homeReady: false,
          awayReady: false,
          homeReadyAt: null,
          awayReadyAt: null,
          rescheduledReason: reason,
        } as any,
      });
      // Notify managers
      const [homeOwner, awayOwner] = await Promise.all([
        tx.clubOwnership.findUnique({ where: { clubId: match.homeClubId }, select: { userId: true } }),
        tx.clubOwnership.findUnique({ where: { clubId: match.awayClubId }, select: { userId: true } }),
      ]);
      const msg = `Matchday ${match.matchweek ?? ''} was rescheduled because a valid saved lineup was missing. New kickoff: ${next.toLocaleString()}.`;
      if (homeOwner?.userId) await tx.notification.create({ data: { id: newId(), userId: homeOwner.userId, type: 'FIXTURE_RESCHEDULED', title: 'Fixture rescheduled', message: msg, data: JSON.stringify({ matchId: match.id }), read: false } as any }).catch(() => {});
      if (awayOwner?.userId) await tx.notification.create({ data: { id: newId(), userId: awayOwner.userId, type: 'FIXTURE_RESCHEDULED', title: 'Fixture rescheduled', message: msg, data: JSON.stringify({ matchId: match.id }), read: false } as any }).catch(() => {});
      return { ok: true, started: false, reason: 'rescheduled_missing_lineup' };
    }

    // Lock + start
    await tx.leagueSeason.updateMany({ where: { id: match.seasonId, status: 'PRESEASON' as any }, data: { status: 'ACTIVE' } as any }).catch(() => {});
    const seedKey = `${match.seasonId}-${match.id}-${match.matchweek}`;
    let state = createLiveState(seedKey);
    (state as any).lastHomeTacticsHash = home.tacticsJson || '{}';
    (state as any).lastAwayTacticsHash = away.tacticsJson || '{}';
    state = advanceLiveMatch(state, home as any, away as any, 1, seedKey); // kickoff + first minute
    const report = finalizeReport(home as any, away as any, state);
    await ensureSquadSnapshot(tx, match.id, home, away);
    const lastEventSeq = await persistNewEvents(tx, match.id, state, 0);
    await persistPlayerStats(tx, match.id, state);

    const kickoffAt = new Date();
    await tx.leagueMatch.update({
      where: { id: match.id },
      data: {
        status: 'LIVE' as any,
        phase: 'FIRST_HALF',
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
        homeFormation: home.formation || '4-3-3',
        awayFormation: away.formation || '4-3-3',
        homeManagerId: (home as any).managerId ?? null,
        awayManagerId: (away as any).managerId ?? null,
        homeLineupSnapshot: JSON.stringify(buildLineupSnapshot(home)),
        awayLineupSnapshot: JSON.stringify(buildLineupSnapshot(away)),
        lockedAt: kickoffAt,
        liveState: serializeLiveState(state),
        report: JSON.stringify({ ...report, status: 'LIVE' }),
        simulationSeed: state.seed,
        simulationVersion: 2,
        lastEventSeq,
        rescheduledReason: null,
      } as any,
    });

    // Notify both managers
    const [homeOwner, awayOwner] = await Promise.all([
      tx.clubOwnership.findUnique({ where: { clubId: match.homeClubId }, select: { userId: true } }),
      tx.clubOwnership.findUnique({ where: { clubId: match.awayClubId }, select: { userId: true } }),
    ]);
    const msg = `Matchday ${match.matchweek ?? ''} is live: ${home.name} vs ${away.name}.`;
    if (homeOwner?.userId) await tx.notification.create({ data: { id: newId(), userId: homeOwner.userId, type: 'MATCH_LIVE', title: 'Match is live', message: msg, data: JSON.stringify({ matchId: match.id }), read: false } as any }).catch(() => {});
    if (awayOwner?.userId) await tx.notification.create({ data: { id: newId(), userId: awayOwner.userId, type: 'MATCH_LIVE', title: 'Match is live', message: msg, data: JSON.stringify({ matchId: match.id }), read: false } as any }).catch(() => {});

    return { ok: true, started: true, reason: 'started' };
  });
}

export async function ensureScheduledKickoffsForServer(serverId: string) {
  const season = await db.leagueSeason.findFirst({ where: { serverId, isCurrent: true }, select: { id: true } });
  if (!season) return { started: 0, checked: 0 };
  await ensureLeagueFixtures(season.id);

  const now = new Date();
  const due = await db.leagueMatch.findMany({
    where: {
      seasonId: season.id,
      status: 'SCHEDULED' as any,
      OR: [
        { scheduledKickoffAt: { lte: now } as any },
        { AND: [{ homeReady: true } as any, { awayReady: true } as any] },
      ],
    } as any,
    select: { id: true },
    orderBy: [{ matchweek: 'asc' }, { scheduledKickoffAt: 'asc' }],
    take: 20,
  }).catch(() => [] as any[]);

  let started = 0;
  for (const m of due) {
    const r = await tryKickoffScheduledMatch(m.id).catch(() => null);
    if (r?.started) started++;
  }
  return { started, checked: due.length };
}
