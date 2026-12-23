import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function POST(request: Request, ctx: { params: Promise<{ matchId: string }> }) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { matchId } = await ctx.params;
    const body = await request.json().catch(() => ({} as any));
    const type = String(body?.type || "").toUpperCase();

    const ownership = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true, userId: true } });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const match = await db.leagueMatch.findUnique({ where: { id: matchId }, select: { id: true, status: true, homeClubId: true, awayClubId: true, currentMinute: true } });
    if (!match) return NextResponse.json({ error: "Match not found." }, { status: 404 });
    const side = ownership.clubId === match.homeClubId ? "home" : ownership.clubId === match.awayClubId ? "away" : null;
    if (!side) return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    if (match.status !== "LIVE") return NextResponse.json({ error: "Match is not live." }, { status: 400 });

    if (type === "SUBSTITUTION") {
      const outPlayerId = String(body?.outPlayerId || "");
      const inPlayerId = String(body?.inPlayerId || "");
      if (!outPlayerId || !inPlayerId) return NextResponse.json({ error: "Missing substitution players." }, { status: 400 });

      // Validate players belong to this club
      const [outP, inP] = await Promise.all([
        db.player.findFirst({ where: { id: outPlayerId, clubId: ownership.clubId }, select: { id: true } }),
        db.player.findFirst({ where: { id: inPlayerId, clubId: ownership.clubId }, select: { id: true } }),
      ]);
      if (!outP || !inP) return NextResponse.json({ error: "Players must belong to your club." }, { status: 400 });

      // Prevent duplicate pending sub for same players
      const existing = await db.matchCommand.findFirst({
        where: { matchId, clubId: ownership.clubId, type: "SUBSTITUTION", status: "PENDING" },
        orderBy: { createdAt: "desc" },
      }).catch(() => null);
      if (existing) {
        try {
          const p = JSON.parse((existing as any).payloadJson || "{}");
          if (p.outPlayerId === outPlayerId || p.inPlayerId === inPlayerId) {
            return NextResponse.json({ error: "A pending substitution already involves this player." }, { status: 409 });
          }
        } catch {}
      }

      const cmd = await db.matchCommand.create({
        data: {
          matchId,
          clubId: ownership.clubId,
          managerId: user.id,
          type: "SUBSTITUTION",
          payloadJson: JSON.stringify({ outPlayerId, inPlayerId }),
          requestedMinute: (match as any).currentMinute ?? null,
          status: "PENDING",
        } as any,
      });

      return NextResponse.json({ ok: true, command: { id: cmd.id, type: cmd.type, status: cmd.status } });
    }

    if (type === "TACTICS") {
      // Tactics changes are applied via lineup save; record command for audit/history.
      const cmd = await db.matchCommand.create({
        data: {
          matchId,
          clubId: ownership.clubId,
          managerId: user.id,
          type: "TACTICS",
          payloadJson: JSON.stringify({ tactics: body?.tactics ?? null, formation: body?.formation ?? null }),
          requestedMinute: (match as any).currentMinute ?? null,
          status: "APPLIED",
          resultJson: JSON.stringify({ ok: true, note: "Latest saved lineup tactics are used on next simulation tick." }),
          appliedAt: new Date(),
        } as any,
      });
      return NextResponse.json({ ok: true, command: { id: cmd.id, type: cmd.type, status: cmd.status } });
    }

    return NextResponse.json({ error: "Unknown command type." }, { status: 400 });
  } catch (error) {
    logger.error("api.league.match.command.post: failed", error);
    return NextResponse.json({ error: "Failed to submit match command." }, { status: 500 });
  }
}
