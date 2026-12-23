import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { tryKickoffScheduledMatch, ensureScheduledKickoffsForServer } from "@/lib/league";
import { getFixtureLobby, markMatchPresence, setMatchReady } from "@/lib/league-fixtures";

export async function GET(_request: Request, ctx: { params: Promise<{ matchId: string }> }) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { matchId } = await ctx.params;

    const ownership = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true, club: { select: { serverId: true } } } });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const match = await db.leagueMatch.findUnique({ where: { id: matchId }, select: { id: true, serverId: true, homeClubId: true, awayClubId: true, status: true } });
    if (!match) return NextResponse.json({ error: "Match not found." }, { status: 404 });
    if (match.serverId !== ownership.club.serverId) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    // Presence heartbeat for participating manager
    if (ownership.clubId === match.homeClubId || ownership.clubId === match.awayClubId) {
      await markMatchPresence(matchId, ownership.clubId).catch(() => {});
    }

    // Server-authoritative kickoff check (idempotent)
    if (match.status === "SCHEDULED") {
      await tryKickoffScheduledMatch(matchId).catch(() => {});
    }

    const lobby = await getFixtureLobby(matchId, ownership.clubId);
    if (!lobby) return NextResponse.json({ error: "Match not found." }, { status: 404 });
    return NextResponse.json(lobby);
  } catch (error) {
    logger.error("api.league.match.lobby.get: failed", error);
    return NextResponse.json({ error: "Failed to load match lobby." }, { status: 500 });
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ matchId: string }> }) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { matchId } = await ctx.params;
    const body = await request.json().catch(() => ({} as any));
    const action = String(body?.action || "");

    const ownership = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true, club: { select: { serverId: true } } } });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const match = await db.leagueMatch.findUnique({ where: { id: matchId }, select: { id: true, serverId: true, homeClubId: true, awayClubId: true, status: true } });
    if (!match) return NextResponse.json({ error: "Match not found." }, { status: 404 });
    if (match.serverId !== ownership.club.serverId) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    const isParticipant = ownership.clubId === match.homeClubId || ownership.clubId === match.awayClubId;
    if (!isParticipant) return NextResponse.json({ error: "Forbidden." }, { status: 403 });

    if (action === "ready" || action === "unready") {
      const result = await setMatchReady(matchId, ownership.clubId, action === "ready");
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
      // If both ready, try kickoff (countdown / immediate depending on schedule)
      await tryKickoffScheduledMatch(matchId).catch(() => {});
      const lobby = await getFixtureLobby(matchId, ownership.clubId);
      return NextResponse.json({ ok: true, lobby });
    }

    if (action === "check_kickoff") {
      await tryKickoffScheduledMatch(matchId).catch(() => {});
      const lobby = await getFixtureLobby(matchId, ownership.clubId);
      return NextResponse.json({ ok: true, lobby });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    logger.error("api.league.match.lobby.post: failed", error);
    return NextResponse.json({ error: "Failed to update lobby." }, { status: 500 });
  }
}
