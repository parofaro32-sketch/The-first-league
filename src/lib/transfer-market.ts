import type { Player, Club } from "@prisma/client";

export const STARTING_BUDGET = 100_000_000; // whole euros
export const MIN_WAGE = 1_000;
export const MIN_SIGNING_BONUS = 0;
export const MIN_GUARANTEED_MATCHES = 0;
export const MAX_GUARANTEED_MATCHES = 38;
export const MIN_CONTRACT_LENGTH = 1;
export const MAX_CONTRACT_LENGTH = 5;

export const SQUAD_ROLES = ["key_player", "starter", "rotation", "prospect", "backup"] as const;
export type SquadRole = (typeof SQUAD_ROLES)[number];

export function isSquadRole(value: string): value is SquadRole {
  return (SQUAD_ROLES as readonly string[]).includes(value);
}

export function squadRoleLabel(role: string): string {
  switch (role) {
    case "key_player": return "Key Player";
    case "starter": return "Starter";
    case "rotation": return "Rotation";
    case "prospect": return "Prospect";
    case "backup": return "Backup";
    default: return role;
  }
}

export function formatEuro(amount: number): string {
  return `€${amount.toLocaleString("en-US")}`;
}

export function derivePotential(player: { ovr: number; age: number }): number {
  // Deterministic: younger players have room to grow; peak-age players near OVR.
  const ageBonus = Math.max(0, 27 - player.age) * 1.2;
  const qualityBonus = player.ovr >= 85 ? 3 : player.ovr >= 78 ? 2 : player.ovr >= 72 ? 1 : 0;
  const raw = Math.round(player.ovr + ageBonus + qualityBonus);
  return Math.max(player.ovr, Math.min(99, raw));
}

export function expectedWeeklyWage(player: { ovr: number; age: number }): number {
  // Simple deterministic wage curve (whole euros/week).
  const base = 2000;
  const ovrFactor = Math.pow(Math.max(50, player.ovr), 2) * 12;
  const ageFactor = player.age <= 23 ? 0.9 : player.age <= 29 ? 1.0 : player.age <= 32 ? 0.92 : 0.82;
  return Math.round(((base + ovrFactor) * ageFactor) / 100) * 100;
}

export type ContractEvaluationInput = {
  player: Pick<Player, "ovr" | "age" | "mainPosition" | "secondaryPosition">;
  currentClub: Pick<Club, "id" | "name" | "budget"> & { avgOvr: number };
  buyerClub: Pick<Club, "id" | "name" | "budget"> & { avgOvr: number; positionDepth: number };
  weeklyWage: number;
  signingBonus: number;
  guaranteedMatches: number;
  contractLength: number;
  squadRole: SquadRole;
};

export type ContractEvaluationResult = {
  accepted: boolean;
  score: number; // 0-100
  reasons: string[];
  positives: string[];
  expectedWage: number;
};

export function evaluateContractOffer(input: ContractEvaluationInput): ContractEvaluationResult {
  const { player, buyerClub, weeklyWage, signingBonus, guaranteedMatches, contractLength, squadRole } = input;
  const expectedWage = expectedWeeklyWage(player);
  const potential = derivePotential(player);
  const reasons: string[] = [];
  const positives: string[] = [];

  // 1) Wage (0-40)
  const wageRatio = weeklyWage / Math.max(1, expectedWage);
  let wageScore = 0;
  if (wageRatio >= 1.15) { wageScore = 40; positives.push("The wage offer meets or exceeds expectations."); }
  else if (wageRatio >= 1.0) { wageScore = 34; positives.push("The wage offer is competitive."); }
  else if (wageRatio >= 0.9) { wageScore = 26; }
  else if (wageRatio >= 0.8) { wageScore = 18; reasons.push("The wage is below what I expected for my level."); }
  else if (wageRatio >= 0.7) { wageScore = 10; reasons.push("The wage is well below my expectations."); }
  else { wageScore = 3; reasons.push("The wage offer is far below my expectations."); }

  // 2) Playing time / guaranteed matches (0-25)
  const roleExpectation: Record<SquadRole, number> = {
    key_player: 30,
    starter: 24,
    rotation: 14,
    prospect: 8,
    backup: 5,
  };
  const expectedMatches = roleExpectation[squadRole];
  let playingScore = 0;
  if (guaranteedMatches >= expectedMatches + 4) { playingScore = 25; positives.push("The guaranteed playing time is attractive."); }
  else if (guaranteedMatches >= expectedMatches) { playingScore = 20; positives.push("The playing-time promise is reasonable."); }
  else if (guaranteedMatches >= expectedMatches - 6) { playingScore = 12; reasons.push("I need stronger guarantees on playing time."); }
  else { playingScore = 4; reasons.push("The guaranteed playing time is too low for this move."); }

  // 3) Squad role / depth fit (0-15)
  let roleScore = 0;
  const depth = Math.max(0, buyerClub.positionDepth); // number of players already in same position group
  if (squadRole === "key_player" && depth <= 2) { roleScore = 15; positives.push("I would have an important role at the club."); }
  else if (squadRole === "starter" && depth <= 3) { roleScore = 13; positives.push("There is a clear path into the starting team."); }
  else if (squadRole === "rotation") { roleScore = 9; }
  else if (squadRole === "prospect" && player.age <= 23) { roleScore = 12; positives.push("The development pathway suits my age."); }
  else if (squadRole === "prospect") { roleScore = 5; reasons.push("The prospect role does not fit my career stage."); }
  else if (squadRole === "backup") { roleScore = 4; reasons.push("The squad role offered is too limited."); }
  else if (depth >= 5) { roleScore = 5; reasons.push("The squad is crowded in my position."); }
  else { roleScore = 8; }

  // 4) Club attractiveness (0-10)
  let clubScore = 0;
  const ovrDiff = buyerClub.avgOvr - input.currentClub.avgOvr;
  if (ovrDiff >= 2) { clubScore = 10; positives.push("The club is a strong sporting step up."); }
  else if (ovrDiff >= -1) { clubScore = 7; }
  else if (ovrDiff >= -4) { clubScore = 4; reasons.push("The sporting project is not a clear step forward."); }
  else { clubScore = 2; reasons.push("The club's current level is not attractive enough for this move."); }

  // 5) Contract length / security (0-5)
  let lengthScore = 0;
  if (player.age >= 30 && contractLength >= 2) { lengthScore = 5; positives.push("The contract length gives me security."); }
  else if (player.age >= 30 && contractLength === 1) { lengthScore = 2; reasons.push("The contract is too short for my situation."); }
  else if (contractLength >= 2 && contractLength <= 4) { lengthScore = 5; }
  else if (contractLength === 5) { lengthScore = 4; }
  else { lengthScore = 2; }

  // 6) Signing bonus (0-5) - small nudge
  const bonusRatio = signingBonus / Math.max(1, expectedWage * 10);
  let bonusScore = 0;
  if (bonusRatio >= 1) { bonusScore = 5; positives.push("The signing bonus is a nice incentive."); }
  else if (bonusRatio >= 0.4) { bonusScore = 3; }
  else { bonusScore = 1; }

  // Age/potential ambition modifier (-5 to +3)
  let ambition = 0;
  if (player.age <= 23 && potential >= player.ovr + 5 && squadRole === "backup") {
    ambition -= 4;
    if (!reasons.includes("The squad role offered is too limited.")) {
      reasons.push("I want a role that helps my development.");
    }
  } else if (player.age <= 23 && (squadRole === "starter" || squadRole === "prospect" || squadRole === "rotation")) {
    ambition += 2;
  } else if (player.ovr >= 82 && squadRole === "backup") {
    ambition -= 5;
    reasons.push("A player of my level expects a bigger role.");
  } else if (player.ovr >= 82 && guaranteedMatches < 20) {
    ambition -= 2;
  }

  let score = wageScore + playingScore + roleScore + clubScore + lengthScore + bonusScore + ambition;
  score = Math.max(0, Math.min(100, score));

  // Acceptance threshold: deterministic.
  // Also hard fails for clearly bad offers.
  const hardReject =
    wageRatio < 0.65 ||
    (player.ovr >= 78 && guaranteedMatches < 8 && squadRole === "backup") ||
    (player.ovr >= 82 && wageRatio < 0.8);

  const accepted = !hardReject && score >= 55;

  // Keep reasons meaningful and limited.
  const finalReasons = accepted
    ? positives.slice(0, 2)
    : (reasons.length > 0 ? reasons.slice(0, 3) : ["The overall package does not meet my expectations."]);

  return {
    accepted,
    score,
    reasons: finalReasons,
    positives,
    expectedWage,
  };
}
