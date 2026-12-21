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
import { parseMoneyInput } from "@/lib/money";
import { personalityFromRow } from "@/lib/player-personality";

export async function POST(
  request: Request,
  context: { params: Promise<{ offerId: string }> }
) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { offerId } = await context.params;
    const body = await request.json().catch(() => ({} as any));

    const weeklyWage = parseMoneyInput(body?.weeklyWage);
    const signingBonus = parseMoneyInput(body?.signingBonus);
    const guaranteedMatches = Number(body?.guaranteedMatches);
    const contractLength = Number(body?.contractLength);
    const squadRole = typeof body?.squadRole === "string" ? body.squadRole : "";

    if (weeklyWage === null || !Number.isInteger(weeklyWage) || weeklyWage < MIN_WAGE) {
      return NextResponse.json({ error: `Weekly wage must be at least ${formatEuro(MIN_WAGE)}. Use formats like 50k or 50000.` }, { status: 400 });
    }
    if (signingBonus === null || !Number.isInteger(signingBonus) || signingBonus < MIN_SIGNING_BONUS) {
      return NextResponse.json({ error: "Signing bonus must be a valid amount (0 or more). Use formats like 100k, 1m, or 0." }, { status: 400 });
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
        buyerClub: { include: { players: { select: { id: true, ovr: true, mainPosition: true, secondaryPosition: true } } } },
        sellerClub: { include: { players: { select: { id: true, ovr: true, mainPosition: true, secondaryPosition: true } } } },
      },
    });
    if (!pre) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
    if (pre.buyerManagerId !== user.id || pre.buyerClubId !== ownership.clubId) {
      return NextResponse.json({ error: "Only the buying manager can submit a contract offer." }, { status: 403 });
    }
    if (pre.status === "COMPLETED") {
      return NextResponse.json({ ok: true, accepted: true, decision: "ACCEPTED", alreadyCompleted: true, evaluation: { summary: "Transfer already completed.", score: 100, reasons: [], positives: [], expectedWage: 0, counterOffer: null }, transfer: { playerName: `${pre.player.firstName} ${pre.player.lastName}`, fee: pre.fee } });
    }
    if (pre.status !== "AWAITING_PLAYER_CONTRACT" && pre.status !== "PLAYER_REJECTED_CONTRACT" && pre.status !== "COUNTER_OFFERED") {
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
    const positionDepth = pre.buyerClub.players.filter((p) => {
      const g = (pos: string) => { const x = pos.toUpperCase(); if (x==="GK") return "GK"; if (["LB","RB","CB","LWB","RWB"].includes(x)) return "DEF"; if (["CDM","CM","CAM","LM","RM"].includes(x)) return "MID"; return "ATT"; };
      return g(p.mainPosition) === g(pre.player.mainPosition) || g(p.secondaryPosition) === g(pre.player.mainPosition);
    }).length;

    // Negotiation history context
    const previous = await db.contractNegotiation.findMany({
      where: { managerId: user.id, transferOfferId: pre.id, context: "TRANSFER" },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { score: true },
    });
    const previousOffersCount = previous.length;
    const previousBestScore = previous.length > 0 ? Math.max(...previous.map(p => p.score)) : undefined;

    const personality = personalityFromRow(pre.player as any, pre.player.id, {
      ovr: pre.player.ovr, age: pre.player.age, potential: (pre.player.ovr + Math.max(0, 27 - pre.player.age)), position: pre.player.mainPosition,
    });

    const evaluation = evaluateContractOffer({
      player: {
        id: pre.player.id,
        ovr: pre.player.ovr,
        age: pre.player.age,
        mainPosition: pre.player.mainPosition,
        secondaryPosition: pre.player.secondaryPosition,
        personality,
      },
      currentClub: { id: pre.sellerClub.id, name: pre.sellerClub.name, budget: pre.sellerClub.budget, avgOvr: sellerAvgOvr },
      buyerClub: { id: pre.buyerClub.id, name: pre.buyerClub.name, budget: pre.buyerClub.budget, avgOvr: buyerAvgOvr, positionDepth },
      weeklyWage,
      signingBonus,
      guaranteedMatches,
      contractLength,
      squadRole,
      previousOffersCount,
      previousBestScore,
      isFreeAgent: false,
    });

    const playerName = `${pre.player.firstName} ${pre.player.lastName}`;

    // Persist negotiation record (always)
    await db.contractNegotiation.create({
      data: {
        serverId: pre.serverId,
        clubId: pre.buyerClubId,
        managerId: user.id,
        playerId: pre.playerId,
        transferOfferId: pre.id,
        context: "TRANSFER",
        weeklyWage,
        signingBonus,
        guaranteedMatches,
        contractLength,
        squadRole,
        decision: evaluation.decision,
        score: evaluation.score,
        reason: evaluation.summary,
        counterWeeklyWage: evaluation.counterOffer?.weeklyWage ?? null,
        counterSigningBonus: evaluation.counterOffer?.signingBonus ?? null,
        counterGuaranteedMatches: evaluation.counterOffer?.guaranteedMatches ?? null,
        counterContractLength: evaluation.counterOffer?.contractLength ?? null,
        counterSquadRole: evaluation.counterOffer?.squadRole ?? null,
      },
    });

    if (evaluation.decision === "COUNTER") {
      const result = await db.$transaction(async (tx) => {
        const fresh = await tx.transferOffer.findUnique({ where: { id: offerId }, include: { listing: true, player: true } });
        if (!fresh) return { ok: false as const, status: 404, error: "Offer not found." };
        if (fresh.buyerManagerId !== user.id) return { ok: false as const, status: 403, error: "Forbidden." };
        if (fresh.status !== "AWAITING_PLAYER_CONTRACT" && fresh.status !== "PLAYER_REJECTED_CONTRACT" && fresh.status !== "COUNTER_OFFERED") {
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
            status: "COUNTERED",
            evaluationScore: evaluation.score,
            evaluationReason: evaluation.summary,
          },
        });
        await tx.transferOffer.update({ where: { id: fresh.id }, data: { status: "COUNTER_OFFERED" } });
        await tx.notification.create({
          data: {
            userId: fresh.buyerManagerId,
            type: "CONTRACT_COUNTER",
            title: "Player wants improved terms",
            message: `${playerName} is interested but asked for improved terms. ${evaluation.summary}`,
            data: JSON.stringify({
              offerId: fresh.id,
              listingId: fresh.listingId,
              playerId: fresh.playerId,
              playerName,
              decision: evaluation.decision,
              summary: evaluation.summary,
              counterOffer: evaluation.counterOffer,
              score: evaluation.score,
              href: "/dashboard/transfers",
            }),
          },
        });
        return { ok: true as const };
      });
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({
        ok: true,
        accepted: false,
        decision: "COUNTER",
        evaluation: {
          score: evaluation.score,
          reasons: evaluation.reasons,
          positives: evaluation.positives,
          expectedWage: evaluation.expectedWage,
          summary: evaluation.summary,
          counterOffer: evaluation.counterOffer,
        },
      });
    }

    if (evaluation.decision !== "ACCEPTED") {
      // Record the rejected contract offer and notify buyer.
      const result = await db.$transaction(async (tx) => {
        const fresh = await tx.transferOffer.findUnique({
          where: { id: offerId },
          include: { listing: true, player: true },
        });
        if (!fresh) return { ok: false as const, status: 404, error: "Offer not found." };
        if (fresh.buyerManagerId !== user.id) return { ok: false as const, status: 403, error: "Forbidden." };
        if (fresh.status !== "AWAITING_PLAYER_CONTRACT" && fresh.status !== "PLAYER_REJECTED_CONTRACT" && fresh.status !== "COUNTER_OFFERED") {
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
            evaluationReason: evaluation.summary,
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
            message: `${playerName} rejected your contract offer. ${evaluation.summary} You can submit an improved contract offer.`,
            data: JSON.stringify({
              offerId: fresh.id,
              listingId: fresh.listingId,
              playerId: fresh.playerId,
              playerName,
              reasons: evaluation.reasons,
              summary: evaluation.summary,
              score: evaluation.score,
              expectedWage: evaluation.expectedWage,
              href: "/dashboard/transfers",
            }),
          },
        });
        return { ok: true as const };
      });

      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

      return NextResponse.json({
        ok: true,
        accepted: false,
        decision: "REJECTED",
        evaluation: {
          score: evaluation.score,
          reasons: evaluation.reasons,
          positives: evaluation.positives,
          expectedWage: evaluation.expectedWage,
          summary: evaluation.summary,
          counterOffer: null,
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

      if (offer.status !== "AWAITING_PLAYER_CONTRACT" && offer.status !== "PLAYER_REJECTED_CONTRACT" && offer.status !== "COUNTER_OFFERED") {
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
      await tx.contractOffer.create({
        data: {
          transferOfferId: offer.id,
          weeklyWage,
          signingBonus,
          guaranteedMatches,
          contractLength,
          squadRole,
          status: "ACCEPTED",
          evaluationScore: evaluation.score,
          evaluationReason: evaluation.summary,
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
          status: { in: ["PENDING_SELLER", "ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT", "PLAYER_REJECTED_CONTRACT", "COUNTER_OFFERED"] },
        },
        select: { id: true, buyerManagerId: true, fee: true },
      });
      for (const other of otherOffers) {
        await tx.transferOffer.update({ where: { id: other.id }, data: { status: "CANCELLED" } });
        await tx.notification.create({
          data: {
            userId: other.buyerManagerId,
            type: "OFFER_CANCELLED",
            title: "Transfer completed elsewhere",
            message: `${playerName} completed a transfer to another club. Your ${formatEuro(other.fee)} offer was cancelled.`,
            data: JSON.stringify({ offerId: other.id, playerId: offer.playerId, playerName, href: "/dashboard/transfers" }),
          },
        });
      }

      // 6) History
      await tx.transferHistory.create({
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
          message: `${playerName} joined ${buyerClub.name} for ${formatEuro(offer.fee)}. ${evaluation.summary}`,
          data: JSON.stringify({ offerId: offer.id, playerId: offer.playerId, playerName, fee: offer.fee, toClubName: buyerClub.name, href: "/dashboard/lineup" }),
        },
      });
      await tx.notification.create({
        data: {
          userId: offer.sellerManagerId,
          type: "TRANSFER_COMPLETED",
          title: "Transfer completed",
          message: `${playerName} was sold to ${buyerClub.name} for ${formatEuro(offer.fee)}.`,
          data: JSON.stringify({ offerId: offer.id, playerId: offer.playerId, playerName, fee: offer.fee, fromClubName: sellerClub.name, href: "/dashboard/transfers" }),
        },
      });

      return { ok: true as const, alreadyCompleted: false, transferId: offer.id, playerName, fee: offer.fee };
    });

    if (!completed.ok) return NextResponse.json({ error: completed.error }, { status: (completed as any).status || 400 });

    return NextResponse.json({
      ok: true,
      accepted: true,
      decision: "ACCEPTED",
      evaluation: {
        score: evaluation.score,
        reasons: evaluation.reasons,
        positives: evaluation.positives,
        expectedWage: evaluation.expectedWage,
        summary: evaluation.summary,
        counterOffer: null,
      },
      transfer: { playerName: completed.playerName, fee: completed.fee },
    });
  } catch (error) {
    logger.error("api.transfer_market.offers.contract: failed", error);
    return NextResponse.json({ error: "Failed to submit contract offer." }, { status: 500 });
  }
}
