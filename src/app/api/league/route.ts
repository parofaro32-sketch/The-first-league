import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensurePlayerProfiles, ensureFreeAgentProfiles, ensureGameFeatures } from "@/lib/game-bootstrap";
import { advanceLiveMatchesForServer, ensureScheduledKickoffsForServer, ensureFixtureNotificationsForServer } from "@/lib/league";

export async function GET() {
  try {
    await ensureBootstrapped();
    await ensureGameFeatures().catch(() => {});
    void Promise.all([ensurePlayerProfiles().catch(() => {}), ensureFreeAgentProfiles().catch(() => {})]);
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { server: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    // Server-authoritative scheduled kickoff + live match advancement (idempotent).
    await ensureScheduledKickoffsForServer(ownership.club.serverId).catch(() => {});
    await advanceLiveMatchesForServer(ownership.club.serverId).catch(() => {});
    await ensureFixtureNotificationsForServer(ownership.club.serverId).catch(() => {});

    const season = await db.leagueSeason.findFirst({
      where: { serverId: ownership.club.serverId, isCurrent: true },
    });
    if (!season) {
      return NextResponse.json({
        server: { id: ownership.club.serverId, name: ownership.club.server.name },
        season: null,
        standings: [],
        recentMatches: [],
        nextMatches: [],
        liveMatches: [],
      });
    }

    const standings = await db.leagueStanding.findMany({
      where: { seasonId: season.id },
      include: {
        club: {
          select: {
            id: true, name: true, abbreviation: true, primaryColor: true, secondaryColor: true, accentColor: true, badgeShape: true,
            ownership: { select: { user: { select: { managerName: true, username: true } } } },
          },
        },
      },
    });

    const sorted = standings.sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.goalDifference !== a.goalDifference) return b.goalDifference - a.goalDifference;
      if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
      return a.club.name.localeCompare(b.club.name);
    }).map((row, idx) => ({
      position: idx + 1,
      clubId: row.clubId,
      clubName: row.club.name,
      abbreviation: row.club.abbreviation,
      primaryColor: row.club.primaryColor,
      secondaryColor: row.club.secondaryColor,
      accentColor: row.club.accentColor,
      badgeShape: row.club.badgeShape,
      managerName: row.club.ownership?.user?.managerName || row.club.ownership?.user?.username || "No manager",
      isMine: row.clubId === ownership.clubId,
      played: row.played,
      won: row.won,
      drawn: row.drawn,
      lost: row.lost,
      goalsFor: row.goalsFor,
      goalsAgainst: row.goalsAgainst,
      goalDifference: row.goalDifference,
      points: row.points,
    }));

    const matchInclude = {
      homeClub: { select: { id: true, name: true, abbreviation: true } },
      awayClub: { select: { id: true, name: true, abbreviation: true } },
    } as const;

    const liveMatches = await db.leagueMatch.findMany({
      where: { seasonId: season.id, status: "LIVE" as any },
      include: matchInclude,
      orderBy: [{ matchweek: "asc" }, { createdAt: "asc" }],
      take: 20,
    });

    const recentMatches = await db.leagueMatch.findMany({
      where: { seasonId: season.id, status: "PLAYED" },
      include: matchInclude,
      orderBy: [{ playedAt: "desc" }],
      take: 20,
    });

    const nextMatches = await db.leagueMatch.findMany({
      where: { seasonId: season.id, status: "SCHEDULED" },
      include: matchInclude,
      orderBy: [{ matchweek: "asc" }, { scheduledKickoffAt: "asc" }, { createdAt: "asc" }],
      take: 10,
    });

    return NextResponse.json({
      server: { id: ownership.club.serverId, name: ownership.club.server.name },
      season: { id: season.id, name: season.name, status: season.status },
      standings: sorted,
      liveMatches: liveMatches.map((m: any) => ({
        id: m.id,
        matchweek: m.matchweek,
        homeClub: m.homeClub,
        awayClub: m.awayClub,
        homeGoals: m.homeGoals ?? 0,
        awayGoals: m.awayGoals ?? 0,
        currentMinute: m.currentMinute ?? 0,
        status: m.status,
        scheduledKickoffAt: m.scheduledKickoffAt ?? null,
      })),
      recentMatches: recentMatches.map((m: any) => ({
        id: m.id,
        matchweek: m.matchweek,
        homeClub: m.homeClub,
        awayClub: m.awayClub,
        homeGoals: m.homeGoals,
        awayGoals: m.awayGoals,
        playedAt: m.playedAt,
        status: m.status,
      })),
      nextMatches: nextMatches.map((m: any) => ({
        id: m.id,
        matchweek: m.matchweek,
        homeClub: m.homeClub,
        awayClub: m.awayClub,
        status: m.status,
        scheduledKickoffAt: m.scheduledKickoffAt ?? null,
        homeReady: !!m.homeReady,
        awayReady: !!m.awayReady,
      })),
      myClubId: ownership.clubId,
    });
  } catch (error) {
    logger.error("api.league.get: failed", error);
    return NextResponse.json({ error: "Failed to load league table." }, { status: 500 });
  }
}
