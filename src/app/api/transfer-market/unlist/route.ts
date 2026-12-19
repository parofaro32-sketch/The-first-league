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
    const listingId = typeof body?.listingId === "string" ? body.listingId : "";
    if (!listingId) return NextResponse.json({ error: "Missing listingId." }, { status: 400 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      select: { clubId: true },
    });
    if (!ownership) return NextResponse.json({ error: "You do not manage a club." }, { status: 400 });

    const result = await db.$transaction(async (tx) => {
      const listing = await tx.transferListing.findUnique({
        where: { id: listingId },
        include: { player: { select: { firstName: true, lastName: true } } },
      });
      if (!listing) return { ok: false as const, status: 404, error: "Listing not found." };
      if (listing.sellerClubId !== ownership.clubId) {
        return { ok: false as const, status: 403, error: "You can only remove your own listings." };
      }
      if (listing.status !== "LISTED") {
        return { ok: false as const, status: 409, error: "This listing is no longer active." };
      }

      const blockingOffers = await tx.transferOffer.count({
        where: {
          listingId: listing.id,
          status: { in: ["PENDING_SELLER", "ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT"] },
        },
      });
      if (blockingOffers > 0) {
        return { ok: false as const, status: 409, error: "Cannot remove listing while there are active or accepted offers. Resolve those offers first." };
      }

      await tx.transferListing.update({
        where: { id: listing.id },
        data: { status: "CANCELLED" },
      });

      // Cancel any lingering pending offers defensively (should be none by count above)
      await tx.transferOffer.updateMany({
        where: { listingId: listing.id, status: "PENDING_SELLER" },
        data: { status: "CANCELLED" },
      });

      return { ok: true as const, playerName: `${listing.player.firstName} ${listing.player.lastName}` };
    });

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error("api.transfer_market.unlist: failed", error);
    return NextResponse.json({ error: "Failed to remove listing." }, { status: 500 });
  }
}
