import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const playerId = typeof body?.playerId === "string" ? body.playerId : "";
    if (!playerId) return NextResponse.json({ error: "Missing playerId." }, { status: 400 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: true },
    });
    if (!ownership) return NextResponse.json({ error: "You do not manage a club." }, { status: 400 });

    const result = await db.$transaction(async (tx) => {
      const player = await tx.player.findUnique({
        where: { id: playerId },
        select: { id: true, clubId: true, firstName: true, lastName: true },
      });
      if (!player) return { ok: false as const, status: 404, error: "Player not found." };
      if (player.clubId !== ownership.clubId) {
        return { ok: false as const, status: 403, error: "You can only list players from your own club." };
      }

      const existing = await tx.transferListing.findFirst({
        where: { playerId: player.id, status: "LISTED" },
        select: { id: true },
      });
      if (existing) {
        return { ok: false as const, status: 409, error: "This player is already listed on the transfer market." };
      }

      // Also block if there is an active accepted/awaiting-contract offer for this player (shouldn't happen without listing, but be safe)
      const blockingOffer = await tx.transferOffer.findFirst({
        where: {
          playerId: player.id,
          status: { in: ["ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT"] },
        },
        select: { id: true },
      });
      if (blockingOffer) {
        return { ok: false as const, status: 409, error: "This player is currently in an active transfer negotiation." };
      }

      const listing = await tx.transferListing.create({
        data: {
          playerId: player.id,
          sellerClubId: ownership.clubId,
          serverId: ownership.club.serverId,
          status: "LISTED",
        },
      });

      return { ok: true as const, listingId: listing.id, playerName: `${player.firstName} ${player.lastName}` };
    });

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    // Notify the seller (confirmation) - helpful audit trail
    await db.notification.create({
      data: {
        userId: user.id,
        type: "LISTED",
        title: "Player listed",
        message: `${result.playerName} has been listed on the transfer market.`,
        data: JSON.stringify({ listingId: result.listingId, playerId }),
      },
    }).catch(() => {});

    return NextResponse.json({ ok: true, listingId: result.listingId });
  } catch (error) {
    logger.error("api.transfer_market.list: failed", error);
    return NextResponse.json({ error: "Failed to list player." }, { status: 500 });
  }
}
