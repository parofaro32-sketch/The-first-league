import crypto from 'crypto';
import { db } from './db';
import { ensureLeagueFixtures } from './league';

function newId() { return crypto.randomUUID(); }

export type FixtureRow = {
  id: string;
  matchweek: number | null;
  status: string;
  scheduledKickoffAt: string | null;
  kickoffAt: string | null;
  playedAt: string | null;
  homeGoals: number | null;
  awayGoals: number | null;
  homeReady: boolean;
  awayReady: boolean;
  isMine: boolean;
  isHome: boolean;
  homeClub: { id: string; name: string; abbreviation: string; primaryColor: string; secondaryColor: string; accentColor: string; badgeShape: string; managerName: string | null; isOnline: boolean };
  awayClub: { id: string; name: string; abbreviation: string; primaryColor: string; secondaryColor: string; accentColor: string; badgeShape: string; managerName: string | null; isOnline: boolean };
};

function isOnline(lastSeen: Date | null | undefined) {
  if (!lastSeen) return false;
  return Date.now() - new Date(lastSeen).getTime() < 90_000;
}

function nameOfUser(u: any) {
  return u?.managerName || u?.username || u?.email?.split('@')[0] || null;
}

export async function getFixturesForServer(serverId: string, myClubId: string) {
  const season = await db.leagueSeason.findFirst({ where: { serverId, isCurrent: true } });
  if (!season) return { season: null, fixtures: [] as FixtureRow[], nextFixture: null as FixtureRow | null };
  await ensureLeagueFixtures(season.id);

  const matches = await db.leagueMatch.findMany({
    where: { seasonId: season.id },
    include: {
      homeClub: { select: { id: true, name: true, abbreviation: true, primaryColor: true, secondaryColor: true, accentColor: true, badgeShape: true, ownership: { select: { user: { select: { managerName: true, username: true, email: true } } } } } },
      awayClub: { select: { id: true, name: true, abbreviation: true, primaryColor: true, secondaryColor: true, accentColor: true, badgeShape: true, ownership: { select: { user: { select: { managerName: true, username: true, email: true } } } } } },
    },
    orderBy: [{ matchweek: 'asc' }, { scheduledKickoffAt: 'asc' }, { id: 'asc' }],
  });

  const fixtures: FixtureRow[] = matches.map((m: any) => ({
    id: m.id,
    matchweek: m.matchweek ?? null,
    status: m.status,
    scheduledKickoffAt: m.scheduledKickoffAt ? new Date(m.scheduledKickoffAt).toISOString() : null,
    kickoffAt: m.kickoffAt ? new Date(m.kickoffAt).toISOString() : null,
    playedAt: m.playedAt ? new Date(m.playedAt).toISOString() : null,
    homeGoals: m.homeGoals ?? null,
    awayGoals: m.awayGoals ?? null,
    homeReady: !!m.homeReady,
    awayReady: !!m.awayReady,
    isMine: m.homeClubId === myClubId || m.awayClubId === myClubId,
    isHome: m.homeClubId === myClubId,
    homeClub: {
      id: m.homeClub.id,
      name: m.homeClub.name,
      abbreviation: m.homeClub.abbreviation,
      primaryColor: m.homeClub.primaryColor,
      secondaryColor: m.homeClub.secondaryColor,
      accentColor: m.homeClub.accentColor,
      badgeShape: m.homeClub.badgeShape,
      managerName: nameOfUser(m.homeClub.ownership?.user),
      isOnline: isOnline(m.homeLastSeenAt),
    },
    awayClub: {
      id: m.awayClub.id,
      name: m.awayClub.name,
      abbreviation: m.awayClub.abbreviation,
      primaryColor: m.awayClub.primaryColor,
      secondaryColor: m.awayClub.secondaryColor,
      accentColor: m.awayClub.accentColor,
      badgeShape: m.awayClub.badgeShape,
      managerName: nameOfUser(m.awayClub.ownership?.user),
      isOnline: isOnline(m.awayLastSeenAt),
    },
  }));

  const now = Date.now();
  const myFixtures = fixtures.filter((f) => f.isMine);
  const nextFixture = myFixtures.find((f) => f.status === 'LIVE')
    || myFixtures.find((f) => f.status === 'SCHEDULED' && (!f.scheduledKickoffAt || new Date(f.scheduledKickoffAt).getTime() >= now - 6 * 60 * 60 * 1000))
    || myFixtures.find((f) => f.status === 'SCHEDULED')
    || [...myFixtures].reverse().find((f) => f.status === 'PLAYED')
    || null;

  return {
    season: { id: season.id, name: season.name, status: season.status, startsAt: (season as any).startsAt ? new Date((season as any).startsAt).toISOString() : null },
    fixtures,
    nextFixture,
  };
}

export async function getMyNextFixture(serverId: string, myClubId: string) {
  const data = await getFixturesForServer(serverId, myClubId);
  return { season: data.season, nextFixture: data.nextFixture };
}

export async function markMatchPresence(matchId: string, clubId: string) {
  const match = await db.leagueMatch.findUnique({ where: { id: matchId }, select: { id: true, homeClubId: true, awayClubId: true } });
  if (!match) return;
  const now = new Date();
  if (match.homeClubId === clubId) {
    await db.leagueMatch.update({ where: { id: matchId }, data: { homeLastSeenAt: now } as any }).catch(() => {});
  } else if (match.awayClubId === clubId) {
    await db.leagueMatch.update({ where: { id: matchId }, data: { awayLastSeenAt: now } as any }).catch(() => {});
  }
}

export async function setMatchReady(matchId: string, clubId: string, ready: boolean) {
  const match = await db.leagueMatch.findUnique({ where: { id: matchId }, select: { id: true, homeClubId: true, awayClubId: true, status: true } });
  if (!match) return { ok: false as const, error: 'Match not found.' };
  if (match.status !== 'SCHEDULED') return { ok: false as const, error: 'Match is not in pre-match state.' };
  const now = new Date();
  if (match.homeClubId === clubId) {
    await db.leagueMatch.update({ where: { id: matchId }, data: { homeReady: ready, homeReadyAt: ready ? now : null, homeLastSeenAt: now } as any });
  } else if (match.awayClubId === clubId) {
    await db.leagueMatch.update({ where: { id: matchId }, data: { awayReady: ready, awayReadyAt: ready ? now : null, awayLastSeenAt: now } as any });
  } else {
    return { ok: false as const, error: 'Not your match.' };
  }
  return { ok: true as const };
}

export async function getFixtureLobby(matchId: string, myClubId: string) {
  const match = await db.leagueMatch.findUnique({
    where: { id: matchId },
    include: {
      homeClub: { include: { ownership: { include: { user: { select: { id: true, managerName: true, username: true, email: true } } } }, lineup: { include: { slots: true } }, players: { select: { id: true, firstName: true, lastName: true, mainPosition: true, ovr: true } } } },
      awayClub: { include: { ownership: { include: { user: { select: { id: true, managerName: true, username: true, email: true } } } }, lineup: { include: { slots: true } }, players: { select: { id: true, firstName: true, lastName: true, mainPosition: true, ovr: true } } } },
      season: { select: { id: true, name: true, status: true } },
    },
  });
  if (!match) return null;

  const role = match.homeClubId === myClubId ? 'home' : match.awayClubId === myClubId ? 'away' : 'spectator';
  const mapTeam = (club: any, ready: boolean, readyAt: Date | null, lastSeenAt: Date | null, captainPlayerId: string | null, snapshotRaw: string | null) => {
    const lineup = club.lineup;
    const starters = (lineup?.slots || []).filter((s: any) => s.slotType === 'STARTER').sort((a: any, b: any) => a.slotIndex - b.slotIndex);
    const bench = (lineup?.slots || []).filter((s: any) => s.slotType === 'BENCH').sort((a: any, b: any) => a.slotIndex - b.slotIndex);
    const byId = new Map(club.players.map((p: any) => [p.id, p]));
    const hasValidLineup = starters.length === 11 && bench.length >= 0 && starters.every((s: any) => byId.has(s.playerId));
    const managerName = nameOfUser(club.ownership?.user);
    return {
      clubId: club.id,
      name: club.name,
      abbreviation: club.abbreviation,
      primaryColor: club.primaryColor,
      secondaryColor: club.secondaryColor,
      accentColor: club.accentColor,
      badgeShape: club.badgeShape,
      managerName,
      managerUserId: club.ownership?.user?.id ?? null,
      isOnline: isOnline(lastSeenAt),
      ready,
      readyAt: readyAt ? new Date(readyAt).toISOString() : null,
      formation: lineup?.formation || '4-3-3',
      captainPlayerId: captainPlayerId || (lineup as any)?.captainPlayerId || null,
      hasValidLineup,
      starters: starters.map((s: any) => {
        const p: any = byId.get(s.playerId);
        return p ? { playerId: p.id, name: `${p.firstName} ${p.lastName}`, position: s.position || p.mainPosition, ovr: p.ovr, slotIndex: s.slotIndex } : null;
      }).filter(Boolean),
      bench: bench.map((s: any) => {
        const p: any = byId.get(s.playerId);
        return p ? { playerId: p.id, name: `${p.firstName} ${p.lastName}`, position: p.mainPosition, ovr: p.ovr, slotIndex: s.slotIndex } : null;
      }).filter(Boolean),
      lockedSnapshot: snapshotRaw ? (() => { try { return JSON.parse(snapshotRaw); } catch { return null; } })() : null,
    };
  };

  return {
    match: {
      id: match.id,
      seasonId: match.seasonId,
      matchweek: match.matchweek,
      status: match.status,
      phase: (match as any).phase,
      scheduledKickoffAt: (match as any).scheduledKickoffAt ? new Date((match as any).scheduledKickoffAt).toISOString() : null,
      kickoffAt: (match as any).kickoffAt ? new Date((match as any).kickoffAt).toISOString() : null,
      playedAt: match.playedAt ? new Date(match.playedAt).toISOString() : null,
      lockedAt: (match as any).lockedAt ? new Date((match as any).lockedAt).toISOString() : null,
      homeGoals: match.homeGoals,
      awayGoals: match.awayGoals,
      rescheduledReason: (match as any).rescheduledReason ?? null,
    },
    season: match.season,
    role,
    home: mapTeam(match.homeClub, !!(match as any).homeReady, (match as any).homeReadyAt, (match as any).homeLastSeenAt, (match as any).homeCaptainPlayerId, (match as any).homeLineupSnapshot),
    away: mapTeam(match.awayClub, !!(match as any).awayReady, (match as any).awayReadyAt, (match as any).awayLastSeenAt, (match as any).awayCaptainPlayerId, (match as any).awayLineupSnapshot),
  };
}
