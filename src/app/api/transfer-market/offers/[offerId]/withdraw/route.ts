import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function POST(
  _request: Request,
  context: { params: Promise<{ offerId: string }> }
) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { offerId } = await context.params;
    const ownership = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true } });
    if (!ownership) return NextResponse.json({ error: "You do not manage a club." }, { status: 400 });

    const offer = await db.transferOffer.findUnique({
      where: { id: offerId },
      include: { player: true, sellerClub: { select: { name: true } } },
    });
    if (!offer) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
    if (offer.buyerManagerId !== user.id || offer.buyerClubId !== ownership.clubId) {
      return NextResponse.json({ error: "Only the buying manager can withdraw this offer." }, { status: 403 });
    }
    if (!["PENDING_SELLER", "ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT", "PLAYER_REJECTED_CONTRACT"].includes(offer.status)) {
      return NextResponse.json({ error: "This offer cannot be withdrawn." }, { status: 409 });
    }

    await db.$transaction(async (tx) => {
      await tx.transferOffer.update({ where: { id: offer.id }, data: { status: "WITHDRAWN" } });
      await tx.notification.create({
        data: {
          userId: offer.sellerManagerId,
          type: "OFFER_WITHDRAWN",
          title: "Offer withdrawn",
          message: `The buyer withdrew their offer for ${offer.player.firstName} ${offer.player.lastName}.`,
          data: JSON.stringify({ offerId: offer.id, playerId: offer.playerId }),
        },
      });
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error("api.transfer_market.offers.withdraw: failed", error);
    return NextResponse.json({ error: "Failed to withdraw offer." }, { status: 500 });
  }
}
