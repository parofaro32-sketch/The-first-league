import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { advanceMatchById, finishLiveMatchNow } from "@/lib/league";
import { parseTacticsJson } from "@/lib/tactics";

export async function GET(_request: Request, ctx: { params: Promise<{ matchId: string }> }) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { matchId } = await ctx.params;
    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { select: { id: true, serverId: true, name: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    // Advance on read so live matches progress when viewed/polled.
    await advanceMatchById(matchId).catch(() => {});

    const match = await db.leagueMatch.findUnique({
      where: { id: matchId },
      include: {
        homeClub: { select: { id: true, name: true, abbreviation: true, primaryColor: true, secondaryColor: true, accentColor: true, badgeShape: true } },
        awayClub: { select: { id: true, name: true, abbreviation: true, primaryColor: true, secondaryColor: true, accentColor: true, badgeShape: true } },
        season: { select: { id: true, name: true, status: true, serverId: true } },
      },
    });
    if (!match) return NextResponse.json({ error: "Match not found." }, { status: 404 });
    if (match.serverId !== ownership.club.serverId) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const [homeLineup, awayLineup] = await Promise.all([
      db.lineup.findUnique({ where: { clubId: match.homeClubId }, select: { formation: true, tacticsJson: true } as any }),
      db.lineup.findUnique({ where: { clubId: match.awayClubId }, select: { formation: true, tacticsJson: true } as any }),
    ]);

    let report: any = null;
    try { report = (match as any).report ? JSON.parse((match as any).report) : null; } catch { report = null; }

    const role = ownership.clubId === match.homeClubId ? "home" : ownership.clubId === match.awayClubId ? "away" : "spectator";

    return NextResponse.json({
      match: {
        id: match.id,
        matchweek: match.matchweek,
        status: match.status,
        kickoffAt: (match as any).kickoffAt,
        currentMinute: (match as any).currentMinute ?? 0,
        homeGoals: match.homeGoals ?? 0,
        awayGoals: match.awayGoals ?? 0,
        homeShots: (match as any).homeShots ?? 0,
        awayShots: (match as any).awayShots ?? 0,
        homeOnTarget: (match as any).homeOnTarget ?? 0,
        awayOnTarget: (match as any).awayOnTarget ?? 0,
        homePossession: (match as any).homePossession ?? 50,
        awayPossession: (match as any).awayPossession ?? 50,
        playedAt: match.playedAt,
      },
      season: match.season,
      homeClub: { ...match.homeClub, formation: homeLineup?.formation || "4-3-3", tactics: role === "home" ? parseTacticsJson((homeLineup as any)?.tacticsJson) : undefined },
      awayClub: { ...match.awayClub, formation: awayLineup?.formation || "4-3-3", tactics: role === "away" ? parseTacticsJson((awayLineup as any)?.tacticsJson) : undefined },
      role,
      myClubId: ownership.clubId,
      report,
    });
  } catch (error) {
    logger.error("api.league.match.get: failed", error);
    return NextResponse.json({ error: "Failed to load match." }, { status: 500 });
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ matchId: string }> }) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { matchId } = await ctx.params;
    const body = await request.json().catch(() => ({} as any));
    const action = typeof body?.action === "string" ? body.action : "";

    const ownership = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true } });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const match = await db.leagueMatch.findUnique({ where: { id: matchId }, select: { id: true, homeClubId: true, awayClubId: true, status: true } });
    if (!match) return NextResponse.json({ error: "Match not found." }, { status: 404 });
    const isParticipant = ownership.clubId === match.homeClubId || ownership.clubId === match.awayClubId;
    if (!isParticipant) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    if (action === "finish") {
      // Allow participants to force-complete a stuck/live match (useful fallback).
      const r = await finishLiveMatchNow(matchId);
      return NextResponse.json(r);
    }

    if (action === "advance") {
      const r = await advanceMatchById(matchId);
      return NextResponse.json(r);
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    logger.error("api.league.match.post: failed", error);
    return NextResponse.json({ error: "Failed to update match." }, { status: 500 });
  }
}
