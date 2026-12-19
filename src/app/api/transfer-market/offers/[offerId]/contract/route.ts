import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";
import {
  evaluateContractOffer,
  formatEuro,
  isSquadRole,
  MAX_CONTRACT_LENGTH,
  MAX_GUARANTEED_MATCHES,
  MIN_CONTRACT_LENGTH,
  MIN_GUARANTEED_MATCHES,
  MIN_SIGNING_BONUS,
  MIN_WAGE,
  squadRoleLabel,
} from "@/lib/transfer-market";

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

    const weeklyWage = Number(body?.weeklyWage);
    const signingBonus = Number(body?.signingBonus);
    const guaranteedMatches = Number(body?.guaranteedMatches);
    const contractLength = Number(body?.contractLength);
    const squadRole = typeof body?.squadRole === "string" ? body.squadRole : "";

    if (!Number.isInteger(weeklyWage) || weeklyWage < MIN_WAGE) {
      return NextResponse.json({ error: `Weekly wage must be a whole number of at least ${formatEuro(MIN_WAGE)}.` }, { status: 400 });
    }
    if (!Number.isInteger(signingBonus) || signingBonus < MIN_SIGNING_BONUS) {
      return NextResponse.json({ error: "Signing bonus must be a whole number (0 or more)." }, { status: 400 });
    }
    if (!Number.isInteger(guaranteedMatches) || guaranteedMatches < MIN_GUARANTEED_MATCHES || guaranteedMatches > MAX_GUARANTEED_MATCHES) {
      return NextResponse.json({ error: `Guaranteed matches must be between ${MIN_GUARANTEED_MATCHES} and ${MAX_GUARANTEED_MATCHES}.` }, { status: 400 });
    }
    if (!Number.isInteger(contractLength) || contractLength < MIN_CONTRACT_LENGTH || contractLength > MAX_CONTRACT_LENGTH) {
      return NextResponse.json({ error: `Contract length must be between ${MIN_CONTRACT_LENGTH} and ${MAX_CONTRACT_LENGTH} seasons.` }, { status: 400 });
    }
    if (!isSquadRole(squadRole)) {
      return NextResponse.json({ error: "Invalid squad role." }, { status: 400 });
    }

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: true },
    });
    if (!ownership) return NextResponse.json({ error: "You do not manage a club." }, { status: 400 });

    // Pre-read for evaluation (non-authoritative; re-checked in transaction)
    const pre = await db.transferOffer.findUnique({
      where: { id: offerId },
      include: {
        player: true,
        listing: true,
        buyerClub: { include: { players: { select: { id: true, ovr: true, mainPosition: true } } } },
        sellerClub: { include: { players: { select: { id: true, ovr: true, mainPosition: true } } } },
      },
    });
    if (!pre) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
    if (pre.buyerManagerId !== user.id || pre.buyerClubId !== ownership.clubId) {
      return NextResponse.json({ error: "Only the buying manager can submit a contract offer." }, { status: 403 });
    }
    if (pre.status !== "AWAITING_PLAYER_CONTRACT" && pre.status !== "PLAYER_REJECTED_CONTRACT") {
      return NextResponse.json({ error: "This offer is not awaiting a contract offer." }, { status: 409 });
    }
    if (pre.listing.status !== "LISTED") {
      return NextResponse.json({ error: "The listing is no longer active." }, { status: 409 });
    }
    if (pre.player.clubId !== pre.sellerClubId) {
      return NextResponse.json({ error: "The player no longer belongs to the selling club." }, { status: 409 });
    }

    const buyerAvgOvr = pre.buyerClub.players.length
      ? Math.round(pre.buyerClub.players.reduce((s, p) => s + p.ovr, 0) / pre.buyerClub.players.length)
      : 60;
    const sellerAvgOvr = pre.sellerClub.players.length
      ? Math.round(pre.sellerClub.players.reduce((s, p) => s + p.ovr, 0) / pre.sellerClub.players.length)
      : 60;
    const positionDepth = pre.buyerClub.players.filter((p) => p.mainPosition === pre.player.mainPosition).length;

    const evaluation = evaluateContractOffer({
      player: pre.player,
      currentClub: { id: pre.sellerClub.id, name: pre.sellerClub.name, budget: pre.sellerClub.budget, avgOvr: sellerAvgOvr },
      buyerClub: { id: pre.buyerClub.id, name: pre.buyerClub.name, budget: pre.buyerClub.budget, avgOvr: buyerAvgOvr, positionDepth },
      weeklyWage,
      signingBonus,
      guaranteedMatches,
      contractLength,
      squadRole,
    });

    const playerName = `${pre.player.firstName} ${pre.player.lastName}`;

    if (!evaluation.accepted) {
      // Record the rejected contract offer and notify buyer.
      const result = await db.$transaction(async (tx) => {
        const fresh = await tx.transferOffer.findUnique({
          where: { id: offerId },
          include: { listing: true, player: true },
        });
        if (!fresh) return { ok: false as const, status: 404, error: "Offer not found." };
        if (fresh.buyerManagerId !== user.id) return { ok: false as const, status: 403, error: "Forbidden." };
        if (fresh.status !== "AWAITING_PLAYER_CONTRACT" && fresh.status !== "PLAYER_REJECTED_CONTRACT") {
          return { ok: false as const, status: 409, error: "This offer is no longer awaiting a contract offer." };
        }

        await tx.contractOffer.create({
          data: {
            transferOfferId: fresh.id,
            weeklyWage,
            signingBonus,
            guaranteedMatches,
            contractLength,
            squadRole,
            status: "REJECTED",
            evaluationScore: evaluation.score,
            evaluationReason: evaluation.reasons.join(" "),
          },
        });
        await tx.transferOffer.update({
          where: { id: fresh.id },
          data: { status: "PLAYER_REJECTED_CONTRACT" },
        });
        await tx.notification.create({
          data: {
            userId: fresh.buyerManagerId,
            type: "CONTRACT_REJECTED",
            title: "Player rejected contract",
            message: `${playerName} rejected your contract offer. ${evaluation.reasons.join(" ")} You can submit an improved contract offer.`,
            data: JSON.stringify({
              offerId: fresh.id,
              listingId: fresh.listingId,
              playerId: fresh.playerId,
              playerName,
              reasons: evaluation.reasons,
              score: evaluation.score,
              expectedWage: evaluation.expectedWage,
            }),
          },
        });
        return { ok: true as const };
      });

      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

      return NextResponse.json({
        ok: true,
        accepted: false,
        evaluation: {
          score: evaluation.score,
          reasons: evaluation.reasons,
          expectedWage: evaluation.expectedWage,
        },
      });
    }

    // Accepted: complete transfer atomically.
    const completed = await db.$transaction(async (tx) => {
      const offer = await tx.transferOffer.findUnique({
        where: { id: offerId },
        include: {
          listing: true,
          player: true,
          buyerClub: { include: { ownership: true } },
          sellerClub: { include: { ownership: true } },
        },
      });
      if (!offer) return { ok: false as const, status: 404, error: "Offer not found." };
      if (offer.buyerManagerId !== user.id || offer.buyerClubId !== ownership.clubId) {
        return { ok: false as const, status: 403, error: "Only the buying manager can complete this transfer." };
      }

      // Idempotency: if already completed, return success.
      if (offer.status === "COMPLETED") {
        return { ok: true as const, alreadyCompleted: true, transferId: null as string | null, playerName: `${offer.player.firstName} ${offer.player.lastName}`, fee: offer.fee };
      }

      if (offer.status !== "AWAITING_PLAYER_CONTRACT" && offer.status !== "PLAYER_REJECTED_CONTRACT") {
        return { ok: false as const, status: 409, error: "This offer is not in a contract-negotiation state." };
      }
      if (offer.listing.status !== "LISTED") {
        return { ok: false as const, status: 409, error: "The listing is no longer active." };
      }
      if (offer.player.clubId !== offer.sellerClubId) {
        return { ok: false as const, status: 409, error: "The player no longer belongs to the selling club." };
      }
      if (offer.serverId !== offer.buyerClub.serverId || offer.serverId !== offer.sellerClub.serverId) {
        return { ok: false as const, status: 409, error: "Transfer clubs must be in the same server." };
      }
      if (!offer.buyerClub.ownership || offer.buyerClub.ownership.userId !== user.id) {
        return { ok: false as const, status: 403, error: "Buyer club ownership changed." };
      }
      if (!offer.sellerClub.ownership) {
        return { ok: false as const, status: 409, error: "Seller club no longer has an active manager." };
      }

      // Re-read balances for authoritative check
      const buyerClub = await tx.club.findUnique({ where: { id: offer.buyerClubId }, select: { id: true, budget: true, name: true } });
      const sellerClub = await tx.club.findUnique({ where: { id: offer.sellerClubId }, select: { id: true, budget: true, name: true } });
      if (!buyerClub || !sellerClub) return { ok: false as const, status: 404, error: "Club not found." };

      const totalBuyerCost = offer.fee + signingBonus;
      if (buyerClub.budget < totalBuyerCost) {
        return { ok: false as const, status: 400, error: `Insufficient budget. You need ${formatEuro(totalBuyerCost)} (fee + signing bonus) but have ${formatEuro(buyerClub.budget)}.` };
      }

      // Prevent double-purchase race: ensure no other completed transfer exists for this offer
      const existingTransfer = await tx.transferHistory.findUnique({ where: { offerId: offer.id }, select: { id: true } });
      if (existingTransfer) {
        return { ok: true as const, alreadyCompleted: true, transferId: existingTransfer.id, playerName, fee: offer.fee };
      }

      // 1) Record contract acceptance
      const contract = await tx.contractOffer.create({
        data: {
          transferOfferId: offer.id,
          weeklyWage,
          signingBonus,
          guaranteedMatches,
          contractLength,
          squadRole,
          status: "ACCEPTED",
          evaluationScore: evaluation.score,
          evaluationReason: evaluation.reasons.join(" "),
        },
      });

      // 2) Move money
      const newBuyerBudget = buyerClub.budget - totalBuyerCost;
      const newSellerBudget = sellerClub.budget + offer.fee;

      await tx.club.update({
        where: { id: buyerClub.id },
        data: { budget: newBuyerBudget },
      });
      await tx.club.update({
        where: { id: sellerClub.id },
        data: { budget: newSellerBudget },
      });

      await tx.financialTransaction.create({
        data: {
          clubId: buyerClub.id,
          amount: -offer.fee,
          balanceAfter: buyerClub.budget - offer.fee,
          type: "TRANSFER_OUT",
          description: `Transfer fee paid for ${playerName} to ${sellerClub.name}`,
          relatedTransferId: offer.id,
        },
      });
      if (signingBonus > 0) {
        await tx.financialTransaction.create({
          data: {
            clubId: buyerClub.id,
            amount: -signingBonus,
            balanceAfter: newBuyerBudget,
            type: "TRANSFER_OUT",
            description: `Signing bonus for ${playerName}`,
            relatedTransferId: offer.id,
          },
        });
      }
      await tx.financialTransaction.create({
        data: {
          clubId: sellerClub.id,
          amount: offer.fee,
          balanceAfter: newSellerBudget,
          type: "TRANSFER_IN",
          description: `Transfer fee received for ${playerName} from ${buyerClub.name}`,
          relatedTransferId: offer.id,
        },
      });

      // 3) Move player
      await tx.player.update({
        where: { id: offer.playerId },
        data: { clubId: buyerClub.id },
      });

      // 4) Remove player from seller lineup slots (and keep lineup valid)
      await tx.lineupSlot.deleteMany({
        where: {
          playerId: offer.playerId,
          lineup: { clubId: sellerClub.id },
        },
      });

      // 5) Update listing + offer
      await tx.transferListing.update({
        where: { id: offer.listingId },
        data: { status: "SOLD" },
      });
      await tx.transferOffer.update({
        where: { id: offer.id },
        data: { status: "COMPLETED" },
      });

      // Cancel other pending/awaiting offers for this player
      const otherOffers = await tx.transferOffer.findMany({
        where: {
          playerId: offer.playerId,
          id: { not: offer.id },
          status: { in: ["PENDING_SELLER", "ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT", "PLAYER_REJECTED_CONTRACT"] },
        },
        select: { id: true, buyerManagerId: true, fee: true },
      });
      for (const other of otherOffers) {
        await tx.transferOffer.update({ where: { id: other.id }, data: { status: "CANCELLED" } });
        await tx.notification.create({
          data: {
            userId: other.buyerManagerId,
            type: "OFFER_CANCELLED",
            title: "Offer cancelled",
            message: `${playerName} has completed a transfer to another club. Your offer was cancelled.`,
            data: JSON.stringify({ offerId: other.id, playerId: offer.playerId, playerName }),
          },
        });
      }

      // Also cancel any other active listings for this player (defensive)
      await tx.transferListing.updateMany({
        where: { playerId: offer.playerId, id: { not: offer.listingId }, status: "LISTED" },
        data: { status: "CANCELLED" },
      });

      // 6) Transfer history
      const transfer = await tx.transferHistory.create({
        data: {
          serverId: offer.serverId,
          playerId: offer.playerId,
          playerName,
          fromClubId: sellerClub.id,
          fromClubName: sellerClub.name,
          toClubId: buyerClub.id,
          toClubName: buyerClub.name,
          fee: offer.fee,
          buyerManagerId: offer.buyerManagerId,
          sellerManagerId: offer.sellerManagerId,
          offerId: offer.id,
        },
      });

      // 7) Notifications
      await tx.notification.create({
        data: {
          userId: offer.buyerManagerId,
          type: "TRANSFER_COMPLETED",
          title: "Transfer completed",
          message: `TRANSFER COMPLETED — ${playerName} has joined ${buyerClub.name}. Your transfer fee of ${formatEuro(offer.fee)} has been paid.${signingBonus > 0 ? ` Signing bonus: ${formatEuro(signingBonus)}.` : ""}`,
          data: JSON.stringify({
            transferId: transfer.id,
            offerId: offer.id,
            playerId: offer.playerId,
            playerName,
            fee: offer.fee,
            signingBonus,
            toClubName: buyerClub.name,
            fromClubName: sellerClub.name,
          }),
        },
      });
      await tx.notification.create({
        data: {
          userId: offer.sellerManagerId,
          type: "PLAYER_SOLD",
          title: "Player sold",
          message: `PLAYER SOLD — ${playerName} has joined ${buyerClub.name}. ${formatEuro(offer.fee)} has been added to your club budget.`,
          data: JSON.stringify({
            transferId: transfer.id,
            offerId: offer.id,
            playerId: offer.playerId,
            playerName,
            fee: offer.fee,
            toClubName: buyerClub.name,
            fromClubName: sellerClub.name,
          }),
        },
      });

      return { ok: true as const, alreadyCompleted: false, transferId: transfer.id, playerName, fee: offer.fee };
    });

    if (!completed.ok) return NextResponse.json({ error: completed.error }, { status: completed.status });

    return NextResponse.json({
      ok: true,
      accepted: true,
      completed: true,
      alreadyCompleted: completed.alreadyCompleted,
      transferId: completed.transferId,
      evaluation: {
        score: evaluation.score,
        reasons: evaluation.reasons,
        expectedWage: evaluation.expectedWage,
      },
    });
  } catch (error) {
    logger.error("api.transfer_market.contract: failed", error);
    return NextResponse.json({ error: "Failed to submit contract offer." }, { status: 500 });
  }
}
