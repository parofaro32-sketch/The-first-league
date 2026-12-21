import crypto from "crypto";
import { db } from "./db";
import { evaluateContractOffer, type SquadRole } from "./transfer-market";
import { personalityFromRow } from "./player-personality";
import { parsePlaystyles, playstyleDisplayName } from './playstyles';

export function newId(): string {
  return crypto.randomUUID();
}

export function scoutingDelayMs(): number {
  // 1-2 hours, deterministic-enough but varied.
  const min = 60 * 60 * 1000;
  const max = 2 * 60 * 60 * 1000;
  return min + Math.floor(Math.random() * (max - min));
}

export function buildScoutingReport(agent: {
  id: string;
  firstName: string;
  lastName: string;
  age: number;
  nationality: string;
  ovr: number;
  potential: number;
  mainPosition: string;
  secondaryPosition: string;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  goalkeeping: number;
  playstyles?: string | null;
}) {
  const attrs = agent.mainPosition === "GK"
    ? [
        { label: "Goalkeeping", value: agent.goalkeeping },
        { label: "Reflex positioning", value: Math.max(40, Math.min(99, Math.round(agent.goalkeeping * 0.6 + agent.physical * 0.2 + agent.passing * 0.2))) },
        { label: "Handling", value: Math.max(40, Math.min(99, Math.round(agent.goalkeeping * 0.7 + agent.defending * 0.3))) },
        { label: "Distribution", value: agent.passing },
        { label: "Physical", value: agent.physical },
      ]
    : [
        { label: "Pace", value: agent.pace },
        { label: "Shooting", value: agent.shooting },
        { label: "Passing", value: agent.passing },
        { label: "Dribbling", value: agent.dribbling },
        { label: "Defending", value: agent.defending },
        { label: "Physical", value: agent.physical },
      ];

  const strengths = [...attrs].sort((a, b) => b.value - a.value).slice(0, 2).map((a) => a.label);
  const risks = agent.age >= 32 ? ["Age profile limits long-term resale value."] : agent.age <= 20 ? ["Still raw and needs development time."] : [];
  if (agent.potential > agent.ovr + 6) risks.push("Development upside is significant if given minutes.");

  const playstyleIds = parsePlaystyles(agent.playstyles);
  const playstyleNames = playstyleIds.map(playstyleDisplayName);

  const summary = agent.ovr >= 78
    ? `${agent.firstName} ${agent.lastName} looks ready to contribute now as a ${agent.mainPosition}. ${strengths.join(" and ")} stand out.`
    : agent.potential >= agent.ovr + 7
      ? `${agent.firstName} ${agent.lastName} is a development option with upside. ${strengths.join(" and ")} are the main selling points.`
      : `${agent.firstName} ${agent.lastName} profiles as a reliable squad option. ${strengths.join(" and ")} are the strongest areas.`;

  return {
    playerId: agent.id,
    name: `${agent.firstName} ${agent.lastName}`,
    age: agent.age,
    nationality: agent.nationality,
    position: agent.mainPosition,
    secondaryPosition: agent.secondaryPosition,
    ovr: agent.ovr,
    potential: agent.potential,
    attributes: attrs,
    summary,
    strengths,
    risks,
    playstyles: playstyleNames,
    playstyleIds,
  };
}

export async function processDueScoutingJobs(limit = 20): Promise<number> {
  const now = new Date();
  const due = await db.scoutingJob.findMany({
    where: { status: "PENDING", readyAt: { lte: now } },
    include: {
      freeAgent: true,
      manager: { select: { id: true } },
    },
    orderBy: { readyAt: "asc" },
    take: limit,
  });

  let completed = 0;
  for (const job of due) {
    try {
      await db.$transaction(async (tx) => {
        const fresh = await tx.scoutingJob.findUnique({
          where: { id: job.id },
          include: { freeAgent: true },
        });
        if (!fresh || fresh.status !== "PENDING") return;

        const report = buildScoutingReport(fresh.freeAgent as any);
        const reportJson = JSON.stringify(report);

        await tx.scoutingJob.update({
          where: { id: job.id },
          data: {
            status: "COMPLETED",
            completedAt: new Date(),
            report: reportJson,
          },
        });

        await tx.notification.create({
          data: {
            id: newId(),
            userId: fresh.managerId,
            type: "SCOUTING_COMPLETE",
            title: "Scouting report ready",
            message: `Your scouting report for ${report.name} (${report.position}, OVR ${report.ovr}) is ready.`,
            data: JSON.stringify({
              scoutingJobId: fresh.id,
              freeAgentId: fresh.freeAgentId,
              playerName: report.name,
              position: report.position,
              ovr: report.ovr,
              href: `/dashboard/scouting?report=${fresh.id}`,
            }),
            read: false,
          },
        });

        await tx.scoutingJob.update({
          where: { id: job.id },
          data: { notifiedAt: new Date() },
        });
      });
      completed++;
    } catch {
      // leave for next pass
    }
  }

  return completed;
}

export function clubAverageOvr(players: Array<{ ovr: number }>): number {
  if (players.length === 0) return 65;
  return players.reduce((s, p) => s + p.ovr, 0) / players.length;
}

export function positionDepth(players: Array<{ mainPosition: string; secondaryPosition: string }>, mainPosition: string): number {
  const group = positionGroup(mainPosition);
  return players.filter((p) => positionGroup(p.mainPosition) === group || positionGroup(p.secondaryPosition) === group).length;
}

function positionGroup(pos: string): string {
  const p = pos.toUpperCase();
  if (p === "GK") return "GK";
  if (["LB", "RB", "CB", "LWB", "RWB"].includes(p)) return "DEF";
  if (["CDM", "CM", "CAM", "LM", "RM"].includes(p)) return "MID";
  return "ATT";
}

export function evaluateFreeAgentContract(input: {
  agent: {
    id?: string;
    ovr: number; age: number; potential: number; mainPosition: string; secondaryPosition: string;
    ambition?: number; loyalty?: number; professionalism?: number; wageDemand?: number; playingTimeDemand?: number; developmentFocus?: number; competitiveDrive?: number; roleAmbition?: number; contractSecurity?: number; riskTolerance?: number; signingBonusValue?: number; negotiationPatience?: number;
  };
  clubPlayers: Array<{ ovr: number; mainPosition: string; secondaryPosition: string }>;
  clubBudget: number;
  weeklyWage: number;
  signingBonus: number;
  guaranteedMatches: number;
  contractLength: number;
  squadRole: SquadRole;
  previousOffersCount?: number;
  previousBestScore?: number;
}) {
  const avg = clubAverageOvr(input.clubPlayers);
  const depth = positionDepth(input.clubPlayers, input.agent.mainPosition);
  const personality = personalityFromRow(input.agent as any, input.agent.id || `${input.agent.ovr}-${input.agent.age}-${input.agent.mainPosition}`, {
    ovr: input.agent.ovr, age: input.agent.age, potential: input.agent.potential, position: input.agent.mainPosition,
  });

  return evaluateContractOffer({
    player: {
      id: input.agent.id,
      ovr: input.agent.ovr,
      age: input.agent.age,
      potential: input.agent.potential,
      mainPosition: input.agent.mainPosition,
      secondaryPosition: input.agent.secondaryPosition,
      personality,
    },
    currentClub: { id: "free-agent", name: "Free Agency", budget: 0, avgOvr: avg - 1 },
    buyerClub: { id: "club", name: "Club", budget: input.clubBudget, avgOvr: avg, positionDepth: depth },
    weeklyWage: input.weeklyWage,
    signingBonus: input.signingBonus,
    guaranteedMatches: input.guaranteedMatches,
    contractLength: input.contractLength,
    squadRole: input.squadRole,
    previousOffersCount: input.previousOffersCount,
    previousBestScore: input.previousBestScore,
    isFreeAgent: true,
  });
}
