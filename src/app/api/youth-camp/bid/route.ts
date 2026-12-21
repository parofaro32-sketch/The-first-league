import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { ensureGameFeatures } from "@/lib/game-bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    await ensureGameFeatures().catch(() => {});
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true } });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const body = await request.json().catch(() => ({} as any));
    const playerId = typeof body.playerId === "string" ? body.playerId : "";
    const amount = Number(body.amount);
    if (!playerId) return NextResponse.json({ error: "Missing playerId." }, { status: 400 });
    if (!Number.isInteger(amount) || amount <= 0) return NextResponse.json({ error: "Bid amount must be a positive whole number of points." }, { status: 400 });

    const season = await db.youthCampSeason.findFirst({
      where: { status: { in: ["UPCOMING", "OPEN", "CLOSED"] } },
      orderBy: { createdAt: "desc" },
    });
    if (!season) return NextResponse.json({ error: "No youth camp season found." }, { status: 404 });

    // Hard gate: bidding is not active until officially opened.
    if (season.status !== "OPEN") {
      return NextResponse.json({
        error: "Bidding is closed. Youth Camp is opening soon.",
        code: "BIDDING_CLOSED",
      }, { status: 409 });
    }

    // Future/open architecture: validate and place/update bid atomically.
    const result = await db.$transaction(async (tx) => {
      const player = await tx.youthCampPlayer.findUnique({ where: { id: playerId }, select: { id: true, seasonId: true } });
      if (!player || player.seasonId !== season.id) return { ok: false as const, status: 404, error: "Youth player not found." };

      const budget = await tx.youthCampBudget.findUnique({
        where: { seasonId_clubId: { seasonId: season.id, clubId: ownership.clubId } },
      });
      if (!budget) return { ok: false as const, status: 400, error: "Bidding budget not found." };
      if (amount > budget.points) return { ok: false as const, status: 400, error: `Insufficient bidding points. You have ${budget.points}.` };

      const existing = await tx.youthCampBid.findFirst({
        where: { seasonId: season.id, playerId, clubId: ownership.clubId, status: "ACTIVE" },
      });
      if (existing) {
        await tx.youthCampBid.update({ where: { id: existing.id }, data: { amount } });
        return { ok: true as const, bidId: existing.id, updated: true };
      }

      const bid = await tx.youthCampBid.create({
        data: {
          seasonId: season.id,
          playerId,
          clubId: ownership.clubId,
          amount,
          status: "ACTIVE",
        },
      });
      return { ok: true as const, bidId: bid.id, updated: false };
    });

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, bidId: result.bidId, updated: result.updated });
  } catch (error) {
    logger.error("api.youth-camp.bid: failed", error);
    return NextResponse.json({ error: "Failed to submit bid." }, { status: 500 });
  }
}
