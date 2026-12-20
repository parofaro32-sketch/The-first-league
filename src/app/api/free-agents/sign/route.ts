import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";
import {
  MIN_CONTRACT_LENGTH, MAX_CONTRACT_LENGTH,
  MIN_GUARANTEED_MATCHES, MAX_GUARANTEED_MATCHES,
  MIN_SIGNING_BONUS, MIN_WAGE,
  isSquadRole,
} from "@/lib/transfer-market";
import { evaluateFreeAgentContract, newId } from "@/lib/free-agents";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json().catch(() => ({} as any));
    const freeAgentId = typeof body.freeAgentId === "string" ? body.freeAgentId : "";
    const weeklyWage = Number(body.weeklyWage);
    const signingBonus = Number(body.signingBonus);
    const guaranteedMatches = Number(body.guaranteedMatches);
    const contractLength = Number(body.contractLength);
    const squadRole = typeof body.squadRole === "string" ? body.squadRole : "";

    if (!freeAgentId) return NextResponse.json({ error: "Missing freeAgentId." }, { status: 400 });
    if (!Number.isInteger(weeklyWage) || weeklyWage < MIN_WAGE) return NextResponse.json({ error: `Weekly wage must be a whole number of at least €${MIN_WAGE}.` }, { status: 400 });
    if (!Number.isInteger(signingBonus) || signingBonus < MIN_SIGNING_BONUS) return NextResponse.json({ error: "Signing bonus must be a whole number (0 or more)." }, { status: 400 });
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
      include: { club: { include: { players: { select: { ovr: true, mainPosition: true, secondaryPosition: true } } } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const agent = await db.freeAgent.findUnique({ where: { id: freeAgentId } });
    if (!agent || agent.serverId !== ownership.club.serverId) {
      return NextResponse.json({ error: "Free agent not found in your server." }, { status: 404 });
    }
    if (agent.status !== "AVAILABLE") {
      return NextResponse.json({ error: "This player is no longer available." }, { status: 409 });
    }

    if (ownership.club.budget < signingBonus) {
      return NextResponse.json({ error: "Your club cannot afford this signing bonus." }, { status: 400 });
    }

    const evaluation = evaluateFreeAgentContract({
      agent: {
        ovr: agent.ovr,
        age: agent.age,
        potential: agent.potential,
        mainPosition: agent.mainPosition,
        secondaryPosition: agent.secondaryPosition,
      },
      clubPlayers: ownership.club.players,
      clubBudget: ownership.club.budget,
      weeklyWage,
      signingBonus,
      guaranteedMatches,
      contractLength,
      squadRole,
    });

    const playerName = `${agent.firstName} ${agent.lastName}`;

    if (!evaluation.accepted) {
      await db.notification.create({
        data: {
          id: newId(),
          userId: user.id,
          type: "FREE_AGENT_CONTRACT_REJECTED",
          title: "Free agent rejected contract",
          message: `${playerName} rejected your contract offer. ${evaluation.reasons.join(" ")}`,
          data: JSON.stringify({
            freeAgentId: agent.id,
            playerName,
            reasons: evaluation.reasons,
            score: evaluation.score,
            href: "/dashboard/free-agents",
          }),
          read: false,
        },
      });

      return NextResponse.json({
        ok: true,
        accepted: false,
        evaluation: {
          score: evaluation.score,
          reasons: evaluation.reasons,
          positives: evaluation.positives,
          expectedWage: evaluation.expectedWage,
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

      const player = await tx.player.create({
        data: {
          id: newId(),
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

      await tx.notification.create({
        data: {
          id: newId(),
          userId: user.id,
          type: "FREE_AGENT_SIGNED",
          title: "Free agent signed",
          message: `${playerName} accepted your contract offer and joined ${freshClub.name}. Signing bonus: €${signingBonus.toLocaleString("en-US")}.`,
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

      return { playerId: player.id, nextBudget, clubName: freshClub.name };
    });

    return NextResponse.json({
      ok: true,
      accepted: true,
      evaluation: {
        score: evaluation.score,
        reasons: evaluation.reasons,
        positives: evaluation.positives,
        expectedWage: evaluation.expectedWage,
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
