import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";
import { formatEuro, derivePotential } from "@/lib/transfer-market";
import { parseMoneyInput } from "@/lib/money";

export async function GET(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: true },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const url = new URL(request.url);
    const role = url.searchParams.get("role"); // "buyer" | "seller" | null

    const where = role === "buyer"
      ? { buyerClubId: ownership.clubId }
      : role === "seller"
        ? { sellerClubId: ownership.clubId }
        : { OR: [{ buyerClubId: ownership.clubId }, { sellerClubId: ownership.clubId }] };

    const offers = await db.transferOffer.findMany({
      where,
      include: {
        player: true,
        buyerClub: { select: { id: true, name: true, abbreviation: true } },
        sellerClub: { select: { id: true, name: true, abbreviation: true } },
        buyerManager: { select: { id: true, managerName: true, username: true, email: true } },
        sellerManager: { select: { id: true, managerName: true, username: true, email: true } },
        contractOffers: { orderBy: { createdAt: "desc" }, take: 1 },
        listing: { select: { id: true, status: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });

    const negotiations = await db.contractNegotiation.findMany({
      where: { transferOfferId: { in: offers.map((o) => o.id) }, context: "TRANSFER" },
      orderBy: { createdAt: "desc" },
    });
    const latestNegByOffer = new Map<string, any>();
    for (const n of negotiations) {
      if (n.transferOfferId && !latestNegByOffer.has(n.transferOfferId)) latestNegByOffer.set(n.transferOfferId, n);
    }

    return NextResponse.json({
      offers: offers.map((o) => {
        const latestNeg = latestNegByOffer.get(o.id);
        return ({
        id: o.id,
        listingId: o.listingId,
        listingStatus: o.listing.status,
        status: o.status,
        fee: o.fee,
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        player: {
          id: o.player.id,
          name: `${o.player.firstName} ${o.player.lastName}`,
          age: o.player.age,
          ovr: o.player.ovr,
          potential: derivePotential(o.player),
          mainPosition: o.player.mainPosition,
          secondaryPosition: o.player.secondaryPosition,
          nationality: o.player.nationality,
        },
        buyerClub: o.buyerClub,
        sellerClub: o.sellerClub,
        buyerManagerName: displayName(o.buyerManager),
        sellerManagerName: displayName(o.sellerManager),
        isBuyer: o.buyerClubId === ownership.clubId,
        isSeller: o.sellerClubId === ownership.clubId,
        latestContractOffer: o.contractOffers[0] ? {
          id: o.contractOffers[0].id,
          weeklyWage: o.contractOffers[0].weeklyWage,
          signingBonus: o.contractOffers[0].signingBonus,
          guaranteedMatches: o.contractOffers[0].guaranteedMatches,
          contractLength: o.contractOffers[0].contractLength,
          squadRole: o.contractOffers[0].squadRole,
          status: o.contractOffers[0].status,
          evaluationReason: o.contractOffers[0].evaluationReason,
          evaluationScore: o.contractOffers[0].evaluationScore,
          createdAt: o.contractOffers[0].createdAt,
        } : null,
        latestNegotiation: latestNeg ? {
          decision: latestNeg.decision,
          reason: latestNeg.reason,
          score: latestNeg.score,
          counterOffer: latestNeg.counterWeeklyWage != null ? {
            weeklyWage: latestNeg.counterWeeklyWage,
            signingBonus: latestNeg.counterSigningBonus ?? 0,
            guaranteedMatches: latestNeg.counterGuaranteedMatches ?? 0,
            contractLength: latestNeg.counterContractLength ?? 1,
            squadRole: latestNeg.counterSquadRole ?? "rotation",
          } : null,
          createdAt: latestNeg.createdAt,
        } : null,
      });
      }),
    });
  } catch (error) {
    logger.error("api.transfer_market.offers.get: failed", error);
    return NextResponse.json({ error: "Failed to load offers." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const listingId = typeof body?.listingId === "string" ? body.listingId : "";
    const fee = parseMoneyInput(body?.fee);

    if (!listingId) return NextResponse.json({ error: "Missing listingId." }, { status: 400 });
    if (fee === null || !Number.isInteger(fee) || fee <= 0) return NextResponse.json({ error: "Offer fee must be a valid positive amount (e.g. 500k, 1m, 2500000)." }, { status: 400 });
    if (fee > 2_000_000_000) return NextResponse.json({ error: "Offer fee is too large." }, { status: 400 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { server: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "You do not manage a club." }, { status: 400 });

    const result = await db.$transaction(async (tx) => {
      const listing = await tx.transferListing.findUnique({
        where: { id: listingId },
        include: {
          player: true,
          sellerClub: { include: { ownership: true } },
        },
      });
      if (!listing) return { ok: false as const, status: 404, error: "Listing not found." };
      if (listing.status !== "LISTED") return { ok: false as const, status: 409, error: "This player is no longer listed." };
      if (listing.serverId !== ownership.club.serverId) {
        return { ok: false as const, status: 403, error: "You can only make offers for players in your own server." };
      }
      if (listing.sellerClubId === ownership.clubId) {
        return { ok: false as const, status: 400, error: "You cannot make an offer for your own player." };
      }
      if (listing.player.clubId !== listing.sellerClubId) {
        return { ok: false as const, status: 409, error: "This player no longer belongs to the selling club." };
      }
      if (!listing.sellerClub.ownership) {
        return { ok: false as const, status: 409, error: "The selling club no longer has an active manager." };
      }
      if (listing.sellerClub.ownership.userId === user.id) {
        return { ok: false as const, status: 400, error: "You cannot make an offer for your own player." };
      }

      // Buyer must have enough funds (do not deduct now)
      const buyerClub = await tx.club.findUnique({ where: { id: ownership.clubId }, select: { id: true, budget: true, name: true, serverId: true } });
      if (!buyerClub) return { ok: false as const, status: 404, error: "Buyer club not found." };
      if (buyerClub.budget < fee) {
        return { ok: false as const, status: 400, error: `Insufficient budget. Your budget is ${formatEuro(buyerClub.budget)}.` };
      }

      // Block if player is already in an active/completed transfer flow
      const activeDeal = await tx.transferOffer.findFirst({
        where: {
          playerId: listing.playerId,
          status: { in: ["ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT", "COMPLETED"] },
        },
        select: { id: true, status: true },
      });
      if (activeDeal) {
        return { ok: false as const, status: 409, error: "This player is already involved in an active transfer deal." };
      }

      // Prevent duplicate pending offer from same buyer for same listing
      const existingPending = await tx.transferOffer.findFirst({
        where: {
          listingId: listing.id,
          buyerClubId: ownership.clubId,
          status: "PENDING_SELLER",
        },
        select: { id: true },
      });
      if (existingPending) {
        return { ok: false as const, status: 409, error: "You already have a pending offer for this player. Wait for a response or withdraw it." };
      }

      const offer = await tx.transferOffer.create({
        data: {
          listingId: listing.id,
          playerId: listing.playerId,
          serverId: listing.serverId,
          buyerClubId: ownership.clubId,
          sellerClubId: listing.sellerClubId,
          buyerManagerId: user.id,
          sellerManagerId: listing.sellerClub.ownership.userId,
          fee,
          status: "PENDING_SELLER",
        },
      });

      const playerName = `${listing.player.firstName} ${listing.player.lastName}`;
      const buyerName = displayName(user);

      await tx.notification.create({
        data: {
          userId: listing.sellerClub.ownership.userId,
          type: "OFFER_RECEIVED",
          title: "New transfer offer",
          message: `${ownership.club.name} (${buyerName}) offered ${formatEuro(fee)} for ${playerName}.`,
          data: JSON.stringify({
            offerId: offer.id,
            listingId: listing.id,
            playerId: listing.playerId,
            playerName,
            buyerClubId: ownership.clubId,
            buyerClubName: ownership.club.name,
            fee,
            href: "/dashboard/transfers",
          }),
        },
      });

      return { ok: true as const, offerId: offer.id };
    });

    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ok: true, offerId: result.offerId });
  } catch (error) {
    logger.error("api.transfer_market.offers.post: failed", error);
    return NextResponse.json({ error: "Failed to submit offer." }, { status: 500 });
  }
}
