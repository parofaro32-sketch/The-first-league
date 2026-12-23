import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";
import {
  MIN_CONTRACT_LENGTH, MAX_CONTRACT_LENGTH,
  MIN_GUARANTEED_MATCHES, MAX_GUARANTEED_MATCHES,
  MIN_SIGNING_BONUS, MIN_WAGE,
  isSquadRole, formatEuro,
} from "@/lib/transfer-market";
import { evaluateFreeAgentContract, newId } from "@/lib/free-agents";
import { parseMoneyInput } from "@/lib/money";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json().catch(() => ({} as any));
    const freeAgentId = typeof body.freeAgentId === "string" ? body.freeAgentId : "";
    const weeklyWage = parseMoneyInput(body.weeklyWage);
    const signingBonus = parseMoneyInput(body.signingBonus);
    const guaranteedMatches = Number(body.guaranteedMatches);
    const contractLength = Number(body.contractLength);
    const squadRole = typeof body.squadRole === "string" ? body.squadRole : "";
    const restoreMode = body?.restoreMode === true;

    if (!freeAgentId) return NextResponse.json({ error: "Missing freeAgentId." }, { status: 400 });
    if (weeklyWage === null || !Number.isInteger(weeklyWage) || weeklyWage < MIN_WAGE) return NextResponse.json({ error: `Weekly wage must be at least ${formatEuro(MIN_WAGE)}. Use formats like 50k or 50000.` }, { status: 400 });
    if (signingBonus === null || !Number.isInteger(signingBonus) || signingBonus < MIN_SIGNING_BONUS) return NextResponse.json({ error: "Signing bonus must be a valid amount (0 or more). Use formats like 100k, 1m, or 0." }, { status: 400 });
    if (!Number.isInteger(guaranteedMatches) || guaranteedMatches < MIN_GUARANTEED_MATCHES || guaranteedMatches > MAX_GUARANTEED_MATCHES) {
      return NextResponse.json({ error: `Guaranteed matches must be between ${MIN_GUARANTEED_MATCHES} and ${MAX_GUARANTEED_MATCHES}.` }, { status: 400 });
    }
    if (!Number.isInteger(contractLength) || contractLength < MIN_CONTRACT_LENGTH || contractLength > MAX_CONTRACT_LENGTH) {
      return NextResponse.json({ error: `Contract length must be between ${MIN_CONTRACT_LENGTH} and ${MAX_CONTRACT_LENGTH} seasons.` }, { status: 400 });
    }
    if (!isSquadRole(squadRole)) return NextResponse.json({ error: "Invalid squad role." }, { status: 400 });

    // Load ownership + club players for evaluation.
    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { players: { select: { id: true, firstName: true, lastName: true, age: true, ovr: true, mainPosition: true, secondaryPosition: true } } } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const agent = await db.freeAgent.findUnique({ where: { id: freeAgentId } });
    if (!agent || agent.serverId !== ownership.club.serverId) {
      return NextResponse.json({ error: "Free agent not found in your server." }, { status: 404 });
    }

    const playerName = `${agent.firstName} ${agent.lastName}`;

    // Idempotent restore: if already signed, check whether our club already has this player.
    if (agent.status !== "AVAILABLE") {
      if (restoreMode) {
        const alreadyOnClub = (ownership.club.players as any[]).some((p: any) =>
          p.firstName === agent.firstName && p.lastName === agent.lastName && p.age === agent.age && p.ovr === agent.ovr && p.mainPosition === agent.mainPosition
        );
        if (alreadyOnClub || agent.signedByClubId === ownership.club.id) {
          return NextResponse.json({
            ok: true,
            accepted: true,
            decision: "ACCEPTED",
            restored: true,
            evaluation: { score: 100, reasons: ["Restored from local backup."], positives: [], expectedWage: weeklyWage, summary: "Restored from local backup after temporary data reset.", counterOffer: null },
            player: { id: (ownership.club.players as any[]).find((p: any) => p.firstName === agent.firstName && p.lastName === agent.lastName && p.age === agent.age && p.ovr === agent.ovr)?.id ?? agent.id, name: playerName },
            club: { budget: ownership.club.budget },
          });
        }
      }
      return NextResponse.json({ error: "This player is no longer available." }, { status: 409 });
    }

    // Idempotent guard: if this player already exists on roster, don't duplicate.
    {
      const alreadyOnClub = (ownership.club.players as any[]).some((p: any) =>
        p.firstName === agent.firstName && p.lastName === agent.lastName && p.age === agent.age && p.ovr === agent.ovr && p.mainPosition === agent.mainPosition
      );
      if (alreadyOnClub) {
        return NextResponse.json({
          ok: true,
          accepted: true,
          decision: "ACCEPTED",
          restored: true,
          evaluation: { score: 100, reasons: ["Already on roster."], positives: [], expectedWage: weeklyWage, summary: "This player is already in your squad.", counterOffer: null },
          player: { id: (ownership.club.players as any[]).find((p: any) => p.firstName === agent.firstName && p.lastName === agent.lastName && p.age === agent.age && p.ovr === agent.ovr)?.id ?? agent.id, name: playerName },
          club: { budget: ownership.club.budget },
        });
      }
    }

    if (ownership.club.budget < signingBonus) {
      return NextResponse.json({ error: "Your club cannot afford this signing bonus." }, { status: 400 });
    }

    // Negotiation context (skip expensive/random evaluation during local-backup restore)
    let evaluation: any;
    if (restoreMode) {
      evaluation = {
        decision: "ACCEPTED" as const,
        score: 100,
        reasons: ["Restored from local backup."],
        positives: ["Restored from local backup."],
        expectedWage: weeklyWage,
        summary: "Restored from local backup after temporary data reset.",
        counterOffer: null,
      };
    } else {
      const previous = await db.contractNegotiation.findMany({
        where: { managerId: user.id, freeAgentId: agent.id, context: "FREE_AGENT" },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: { score: true },
      });
      const previousOffersCount = previous.length;
      const previousBestScore = previous.length > 0 ? Math.max(...previous.map(p => p.score)) : undefined;

      evaluation = evaluateFreeAgentContract({
        agent: {
          id: agent.id,
          ovr: agent.ovr,
          age: agent.age,
          potential: agent.potential,
          mainPosition: agent.mainPosition,
          secondaryPosition: agent.secondaryPosition,
          ambition: (agent as any).ambition,
          loyalty: (agent as any).loyalty,
          professionalism: (agent as any).professionalism,
          wageDemand: (agent as any).wageDemand,
          playingTimeDemand: (agent as any).playingTimeDemand,
          developmentFocus: (agent as any).developmentFocus,
          competitiveDrive: (agent as any).competitiveDrive,
          roleAmbition: (agent as any).roleAmbition,
          contractSecurity: (agent as any).contractSecurity,
          riskTolerance: (agent as any).riskTolerance,
          signingBonusValue: (agent as any).signingBonusValue,
          negotiationPatience: (agent as any).negotiationPatience,
        },
        clubPlayers: ownership.club.players,
        clubBudget: ownership.club.budget,
        weeklyWage,
        signingBonus,
        guaranteedMatches,
        contractLength,
        squadRole,
        previousOffersCount,
        previousBestScore,
      });
    }

    // Store negotiation record (real history)
    if (!restoreMode) {
      await db.contractNegotiation.create({
        data: {
          serverId: ownership.club.serverId,
          clubId: ownership.club.id,
          managerId: user.id,
          freeAgentId: agent.id,
          context: "FREE_AGENT",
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
    }

    if (evaluation.decision === "COUNTER") {
      await db.notification.create({
        data: {
          id: newId(),
          userId: user.id,
          type: "CONTRACT_COUNTER",
          title: "Free agent wants improved terms",
          message: `${playerName} is interested but asked for improved terms. ${evaluation.summary}`,
          data: JSON.stringify({
            freeAgentId: agent.id,
            playerName,
            decision: evaluation.decision,
            reason: evaluation.summary,
            counterOffer: evaluation.counterOffer,
            score: evaluation.score,
            href: "/dashboard/free-agents",
          }),
          read: false,
        },
      });
      return NextResponse.json({
        ok: true,
        accepted: false,
        decision: evaluation.decision,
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
      await db.notification.create({
        data: {
          id: newId(),
          userId: user.id,
          type: "FREE_AGENT_CONTRACT_REJECTED",
          title: "Free agent rejected contract",
          message: `${playerName} rejected your contract offer. ${evaluation.summary}`,
          data: JSON.stringify({
            freeAgentId: agent.id,
            playerName,
            decision: evaluation.decision,
            reasons: evaluation.reasons,
            summary: evaluation.summary,
            score: evaluation.score,
            href: "/dashboard/free-agents",
          }),
          read: false,
        },
      });

      return NextResponse.json({
        ok: true,
        accepted: false,
        decision: evaluation.decision,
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

    // Accepted: complete atomically.
    const result = await db.$transaction(async (tx) => {
      const freshAgent = await tx.freeAgent.findUnique({ where: { id: agent.id } });
      if (!freshAgent || freshAgent.status !== "AVAILABLE" || freshAgent.serverId !== ownership.club.serverId) {
        throw new Error("AGENT_UNAVAILABLE");
      }

      const freshClub = await tx.club.findUnique({
        where: { id: ownership.club.id },
        select: { id: true, name: true, budget: true, serverId: true },
      });
      if (!freshClub) throw new Error("CLUB_NOT_FOUND");
      if (freshClub.budget < signingBonus) throw new Error("INSUFFICIENT_BUDGET");

      // Mark agent signed first to prevent race duplicates.
      const claimed = await tx.freeAgent.updateMany({
        where: { id: freshAgent.id, status: "AVAILABLE" },
        data: { status: "SIGNED", signedByClubId: freshClub.id, signedAt: new Date() },
      });
      if (claimed.count !== 1) throw new Error("AGENT_UNAVAILABLE");

      const nextBudget = freshClub.budget - signingBonus;

      // Determine next sortOrder for squad.
      const maxSort = await tx.player.aggregate({
        where: { clubId: freshClub.id },
        _max: { sortOrder: true },
      });
      const sortOrder = (maxSort._max.sortOrder ?? 0) + 1;

      // Deterministic ID so repeated no-DB resets/replays don't create duplicate players and lineup backups stay valid.
      const playerIdToUse = `fa-${freshAgent.id}`;

      const player = await tx.player.create({
        data: {
          id: playerIdToUse,
          clubId: freshClub.id,
          firstName: freshAgent.firstName,
          lastName: freshAgent.lastName,
          age: freshAgent.age,
          nationality: freshAgent.nationality,
          ovr: freshAgent.ovr,
          mainPosition: freshAgent.mainPosition,
          secondaryPosition: freshAgent.secondaryPosition,
          pace: freshAgent.pace,
          shooting: freshAgent.shooting,
          passing: freshAgent.passing,
          dribbling: freshAgent.dribbling,
          defending: freshAgent.defending,
          physical: freshAgent.physical,
          goalkeeping: freshAgent.goalkeeping,
          ambition: (freshAgent as any).ambition ?? 50,
          loyalty: (freshAgent as any).loyalty ?? 50,
          professionalism: (freshAgent as any).professionalism ?? 50,
          wageDemand: (freshAgent as any).wageDemand ?? 50,
          playingTimeDemand: (freshAgent as any).playingTimeDemand ?? 50,
          developmentFocus: (freshAgent as any).developmentFocus ?? 50,
          competitiveDrive: (freshAgent as any).competitiveDrive ?? 50,
          roleAmbition: (freshAgent as any).roleAmbition ?? 50,
          contractSecurity: (freshAgent as any).contractSecurity ?? 50,
          riskTolerance: (freshAgent as any).riskTolerance ?? 50,
          signingBonusValue: (freshAgent as any).signingBonusValue ?? 50,
          negotiationPatience: (freshAgent as any).negotiationPatience ?? 50,
          playstyles: (freshAgent as any).playstyles ?? "[]",
          sortOrder,
        },
      });

      await tx.club.update({
        where: { id: freshClub.id },
        data: { budget: nextBudget },
      });

      await tx.financialTransaction.create({
        data: {
          id: newId(),
          clubId: freshClub.id,
          amount: -signingBonus,
          balanceAfter: nextBudget,
          type: "FREE_AGENT_SIGNING_BONUS",
          description: `Signing bonus for free agent ${playerName}`,
        },
      });

      await tx.playerContract.create({
        data: {
          id: newId(),
          playerId: player.id,
          clubId: freshClub.id,
          weeklyWage,
          signingBonus,
          guaranteedMatches,
          contractLength,
          squadRole,
        },
      });

      if (!restoreMode) {
        await tx.notification.create({
          data: {
            id: newId(),
            userId: user.id,
            type: "FREE_AGENT_SIGNED",
            title: "Free agent signed",
            message: `${playerName} accepted your contract offer and joined ${freshClub.name}. ${evaluation.summary}`,
            data: JSON.stringify({
              freeAgentId: freshAgent.id,
              playerId: player.id,
              playerName,
              signingBonus,
              weeklyWage,
              contractLength,
              squadRole,
              href: "/dashboard/lineup",
            }),
            read: false,
          },
        });
      }

      return { playerId: player.id, nextBudget, clubName: freshClub.name };
    });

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
      player: { id: result.playerId, name: playerName },
      club: { budget: result.nextBudget },
    });
  } catch (error: any) {
    if (error instanceof Error) {
      if (error.message === "AGENT_UNAVAILABLE") {
        return NextResponse.json({ error: "This player has already been signed by another club." }, { status: 409 });
      }
      if (error.message === "INSUFFICIENT_BUDGET") {
        return NextResponse.json({ error: "Your club cannot afford this signing bonus." }, { status: 400 });
      }
    }
    logger.error("api.free-agents.sign: failed", error);
    return NextResponse.json({ error: "Failed to complete free-agent signing." }, { status: 500 });
  }
}
