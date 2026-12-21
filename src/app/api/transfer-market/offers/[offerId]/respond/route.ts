import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";
import { formatEuro } from "@/lib/transfer-market";

export async function POST(
  request: Request,
  context: { params: Promise<{ offerId: string }> }
) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { offerId } = await context.params;
    const body = await request.json().catch(() => ({}));
    const action = body?.action === "accept" ? "accept" : body?.action === "reject" ? "reject" : null;
    if (!action) return NextResponse.json({ error: "Invalid action." }, { status: 400 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: true },
    });
    if (!ownership) return NextResponse.json({ error: "You do not manage a club." }, { status: 400 });

    const result = await db.$transaction(async (tx) => {
      const offer = await tx.transferOffer.findUnique({
        where: { id: offerId },
        include: {
          listing: true,
          player: true,
          buyerClub: { select: { id: true, name: true } },
          sellerClub: { select: { id: true, name: true } },
          buyerManager: { select: { id: true, managerName: true, username: true, email: true } },
        },
      });
      if (!offer) return { ok: false as const, status: 404, error: "Offer not found." };
      if (offer.sellerManagerId !== user.id || offer.sellerClubId !== ownership.clubId) {
        return { ok: false as const, status: 403, error: "Only the selling manager can respond to this offer." };
      }
      if (offer.status !== "PENDING_SELLER") {
        return { ok: false as const, status: 409, error: "This offer is no longer awaiting a seller decision." };
      }
      if (offer.listing.status !== "LISTED") {
        return { ok: false as const, status: 409, error: "The listing is no longer active." };
      }
      if (offer.player.clubId !== offer.sellerClubId) {
        return { ok: false as const, status: 409, error: "The player is no longer owned by your club." };
      }

      const playerName = `${offer.player.firstName} ${offer.player.lastName}`;

      if (action === "reject") {
        await tx.transferOffer.update({
          where: { id: offer.id },
          data: { status: "REJECTED_BY_SELLER" },
        });

        await tx.notification.create({
          data: {
            userId: offer.buyerManagerId,
            type: "OFFER_REJECTED",
            title: "Offer rejected",
            message: `${offer.sellerClub.name} rejected your ${formatEuro(offer.fee)} offer for ${playerName}. You can submit an improved offer if the player is still listed.`,
            data: JSON.stringify({
              offerId: offer.id,
              listingId: offer.listingId,
              playerId: offer.playerId,
              playerName,
              fee: offer.fee,
              sellerClubName: offer.sellerClub.name,
              href: "/dashboard/transfers",
            }),
          },
        });

        return { ok: true as const, statusValue: "REJECTED_BY_SELLER" };
      }

      // Accept: move to contract negotiation stage. No money moves. No player moves.
      // Also reject/expire other pending offers? Better to keep them pending? No - multiple pending offers could exist.
      // We'll keep other pending offers but block completion if player is no longer owned.
      // But to avoid confusion, reject other pending offers for the same listing when one is accepted.
      await tx.transferOffer.update({
        where: { id: offer.id },
        data: { status: "AWAITING_PLAYER_CONTRACT" },
      });

      const otherPending = await tx.transferOffer.findMany({
        where: {
          listingId: offer.listingId,
          id: { not: offer.id },
          status: "PENDING_SELLER",
        },
        select: { id: true, buyerManagerId: true, buyerClub: { select: { name: true } }, fee: true },
      });

      for (const other of otherPending) {
        await tx.transferOffer.update({
          where: { id: other.id },
          data: { status: "REJECTED_BY_SELLER" },
        });
        await tx.notification.create({
          data: {
            userId: other.buyerManagerId,
            type: "OFFER_REJECTED",
            title: "Offer declined",
            message: `${offer.sellerClub.name} accepted another offer for ${playerName}. Your ${formatEuro(other.fee)} offer was not selected.`,
            data: JSON.stringify({
              offerId: other.id,
              listingId: offer.listingId,
              playerId: offer.playerId,
              playerName,
              fee: other.fee,
              href: "/dashboard/transfers",
            }),
          },
        });
      }

      await tx.notification.create({
        data: {
          userId: offer.buyerManagerId,
          type: "OFFER_ACCEPTED",
          title: "Offer accepted — contract needed",
          message: `${offer.sellerClub.name} accepted your ${formatEuro(offer.fee)} offer for ${playerName}. Submit a contract offer to the player to complete the transfer.`,
          data: JSON.stringify({
            offerId: offer.id,
            listingId: offer.listingId,
            playerId: offer.playerId,
            playerName,
            fee: offer.fee,
            sellerClubName: offer.sellerClub.name,
            href: "/dashboard/transfers",
          }),
        },
      });

      return { ok: true as const, statusValue: "AWAITING_PLAYER_CONTRACT" };
    });

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, status: result.statusValue });
  } catch (error) {
    logger.error("api.transfer_market.offers.respond: failed", error);
    return NextResponse.json({ error: "Failed to respond to offer." }, { status: 500 });
  }
}
