import { type PersonalityProfile, personalityFromRow } from './player-personality';

export const STARTING_BUDGET = 100_000_000;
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
  return `€${Math.round(amount).toLocaleString("en-US")}`;
}
export function derivePotential(player: { ovr: number; age: number }): number {
  const ageBonus = Math.max(0, 27 - player.age) * 1.2;
  const qualityBonus = player.ovr >= 85 ? 3 : player.ovr >= 78 ? 2 : player.ovr >= 72 ? 1 : 0;
  const raw = Math.round(player.ovr + ageBonus + qualityBonus);
  return Math.max(player.ovr, Math.min(99, raw));
}

export function expectedWeeklyWage(player: { ovr: number; age: number }): number {
  const base = 2000;
  const ovrFactor = Math.pow(Math.max(50, player.ovr), 2) * 12;
  const ageFactor = player.age <= 23 ? 0.9 : player.age <= 29 ? 1.0 : player.age <= 32 ? 0.92 : 0.82;
  return Math.round(((base + ovrFactor) * ageFactor) / 100) * 100;
}

function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }
function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }

export type ContractDecision = 'ACCEPTED' | 'REJECTED' | 'COUNTER';

export type ContractEvaluationInput = {
  player: {
    id?: string;
    ovr: number;
    age: number;
    potential?: number;
    mainPosition: string;
    secondaryPosition?: string;
    personality?: Partial<PersonalityProfile> | null;
  };
  currentClub: { id: string; name: string; budget: number; avgOvr: number };
  buyerClub: { id: string; name: string; budget: number; avgOvr: number; positionDepth: number };
  weeklyWage: number;
  signingBonus: number;
  guaranteedMatches: number;
  contractLength: number;
  squadRole: SquadRole;
  // negotiation context
  previousOffersCount?: number;
  previousBestScore?: number;
  isFreeAgent?: boolean;
};

export type ContractCounterOffer = {
  weeklyWage: number;
  signingBonus: number;
  guaranteedMatches: number;
  contractLength: number;
  squadRole: SquadRole;
};

export type ContractEvaluationResult = {
  accepted: boolean; // backward compat
  decision: ContractDecision;
  score: number; // 0-100
  reasons: string[];
  positives: string[];
  expectedWage: number;
  counterOffer: ContractCounterOffer | null;
  summary: string;
};

function roleRank(role: SquadRole): number {
  switch (role) {
    case 'key_player': return 5;
    case 'starter': return 4;
    case 'rotation': return 3;
    case 'prospect': return 2;
    case 'backup': return 1;
  }
}

function bestRoleFor(player: { ovr: number; age: number; potential: number }, depth: number): SquadRole {
  if (player.age <= 22 && player.potential >= player.ovr + 5) return depth <= 2 ? 'rotation' : 'prospect';
  if (player.ovr >= 82) return depth <= 2 ? 'key_player' : 'starter';
  if (player.ovr >= 75) return depth <= 2 ? 'starter' : 'rotation';
  if (player.age <= 23) return 'prospect';
  return depth <= 3 ? 'rotation' : 'backup';
}

function expectedMatchesForRole(role: SquadRole, ovr: number): number {
  const base: Record<SquadRole, number> = { key_player: 32, starter: 26, rotation: 15, prospect: 10, backup: 5 };
  const adj = ovr >= 82 ? 2 : ovr >= 75 ? 1 : 0;
  return clamp(base[role] + adj, 0, 38);
}

function roundMoney(n: number): number {
  if (n >= 100000) return Math.round(n / 5000) * 5000;
  if (n >= 10000) return Math.round(n / 1000) * 1000;
  return Math.round(n / 100) * 100;
}

export function evaluateContractOffer(input: ContractEvaluationInput): ContractEvaluationResult {
  const { player, buyerClub, currentClub, weeklyWage, signingBonus, guaranteedMatches, contractLength, squadRole } = input;
  const potential = player.potential ?? derivePotential(player);
  const personality = personalityFromRow(player.personality, player.id || `${player.ovr}-${player.age}-${player.mainPosition}`, {
    ovr: player.ovr, age: player.age, potential, position: player.mainPosition,
  });

  const expectedWage = expectedWeeklyWage({ ovr: player.ovr, age: player.age });
  // Personality adjusts wage expectation: high wageDemand expects more, low expects less.
  const wageExpectationFactor = lerp(0.82, 1.22, (personality.wageDemand - 1) / 98);
  const personalExpectedWage = roundMoney(expectedWage * wageExpectationFactor);

  const reasons: string[] = [];
  const positives: string[] = [];

  // --- 1. Wage evaluation (weight influenced by wageDemand) ---
  const wageWeight = lerp(18, 38, (personality.wageDemand - 1) / 98);
  const wageRatio = weeklyWage / Math.max(1, personalExpectedWage);
  let wageScoreNorm = 0; // 0..1
  if (wageRatio >= 1.25) { wageScoreNorm = 1; positives.push("The wage package is excellent for my level."); }
  else if (wageRatio >= 1.10) { wageScoreNorm = 0.92; positives.push("The wage offer is very competitive."); }
  else if (wageRatio >= 1.00) { wageScoreNorm = 0.82; positives.push("The wage meets my expectations."); }
  else if (wageRatio >= 0.92) { wageScoreNorm = 0.65; if (personality.wageDemand > 60) reasons.push("The wage is slightly below what I was hoping for."); }
  else if (wageRatio >= 0.82) { wageScoreNorm = 0.45; reasons.push("The wage is below what I expected for my level."); }
  else if (wageRatio >= 0.72) { wageScoreNorm = 0.25; reasons.push("The wage is well below my expectations."); }
  else { wageScoreNorm = 0.08; reasons.push("The wage offer is far below my market value."); }
  const wagePoints = wageScoreNorm * wageWeight;

  // --- 2. Playing time / guaranteed minutes (weight influenced by playingTimeDemand) ---
  const playingWeight = lerp(12, 30, (personality.playingTimeDemand - 1) / 98);
  const roleExpectedMatches = expectedMatchesForRole(squadRole, player.ovr);
  // actual playing opportunity estimate based on squad depth
  const depth = Math.max(0, buyerClub.positionDepth);
  const depthPenalty = depth >= 6 ? 0.55 : depth >= 4 ? 0.75 : depth >= 3 ? 0.9 : 1.0;
  const opportunityEstimate = Math.round(roleExpectedMatches * depthPenalty);
  const promised = guaranteedMatches;
  // player cares about the realistic promise
  const playingGap = promised - (roleExpectedMatches - 4);
  let playingNorm = 0;
  if (playingGap >= 4 && promised <= 38) { playingNorm = 1; positives.push("The guaranteed playing time is convincing."); }
  else if (playingGap >= 0) { playingNorm = 0.82; positives.push("The playing-time promise is fair for this role."); }
  else if (playingGap >= -5) { playingNorm = 0.5; reasons.push("I need stronger guarantees on playing time."); }
  else if (playingGap >= -10) { playingNorm = 0.25; reasons.push("The guaranteed minutes are too low for what I'm looking for."); }
  else { playingNorm = 0.08; reasons.push("There is not enough guaranteed playing time in this offer."); }

  // Depth/reality check: promising key role in crowded squad hurts trust
  let realismPenalty = 0;
  if ((squadRole === 'key_player' || squadRole === 'starter') && depth >= 5) {
    realismPenalty = lerp(2, 8, (personality.professionalism - 1) / 98);
    reasons.push("The squad looks crowded in my position, so the promised role may not be realistic.");
  } else if (squadRole === 'starter' && depth >= 4 && player.ovr < buyerClub.avgOvr - 2) {
    realismPenalty = 3;
  }
  const playingPoints = Math.max(0, playingNorm * playingWeight - realismPenalty);

  // --- 3. Role fit (weight influenced by roleAmbition) ---
  const roleWeight = lerp(8, 18, (personality.roleAmbition - 1) / 98);
  const ideal = bestRoleFor({ ovr: player.ovr, age: player.age, potential }, depth);
  const roleDiff = roleRank(squadRole) - roleRank(ideal);
  let roleNorm = 0;
  if (roleDiff === 0) { roleNorm = 1; positives.push(`The ${squadRoleLabel(squadRole).toLowerCase()} role fits my current ambitions.`); }
  else if (roleDiff === -1) { roleNorm = 0.7; }
  else if (roleDiff === 1) { roleNorm = 0.75; /* slightly above is okay but not always trusted */ }
  else if (roleDiff <= -2) {
    roleNorm = player.age <= 22 && (squadRole === 'prospect' || squadRole === 'rotation') && personality.developmentFocus > 60 ? 0.55 : 0.2;
    if (roleNorm <= 0.25) reasons.push("The proposed squad role is below what I expect at this stage.");
  } else {
    roleNorm = 0.5;
  }
  // Young players can accept development roles if developmentFocus is high
  if (player.age <= 22 && (squadRole === 'prospect' || squadRole === 'rotation') && personality.developmentFocus > 65) {
    roleNorm = Math.max(roleNorm, 0.72);
    if (!positives.some(p => p.includes('development'))) positives.push("The role gives me a platform to develop.");
  }
  // High-level player hates backup
  if (player.ovr >= 80 && squadRole === 'backup') {
    roleNorm = Math.min(roleNorm, 0.12);
    reasons.push("A player of my level expects a bigger role.");
  }
  const rolePoints = roleNorm * roleWeight;

  // --- 4. Club attractiveness / project (influenced by competitiveDrive + ambition) ---
  const clubWeight = lerp(8, 18, ((personality.competitiveDrive + personality.ambition) / 2 - 1) / 98);
  const ovrDiff = buyerClub.avgOvr - currentClub.avgOvr;
  let clubNorm = 0;
  if (ovrDiff >= 3) { clubNorm = 1; positives.push("The club is a strong sporting step up."); }
  else if (ovrDiff >= 0) { clubNorm = 0.72; }
  else if (ovrDiff >= -3) { clubNorm = 0.48; if (personality.competitiveDrive > 65) reasons.push("The sporting project is not a clear step forward."); }
  else { clubNorm = 0.25; if (personality.competitiveDrive > 55) reasons.push("The club's current level is not attractive enough for this move."); }
  // Free agents are more open to clubs slightly below level if other terms are good
  if (input.isFreeAgent && clubNorm < 0.6) clubNorm += 0.08;
  // Ambitious players value project more
  if (personality.competitiveDrive < 40 && ovrDiff < 0) clubNorm += 0.1;
  const clubPoints = clamp(clubNorm, 0, 1) * clubWeight;

  // --- 5. Contract length / security (influenced by contractSecurity, age) ---
  const secWeight = lerp(5, 14, (personality.contractSecurity - 1) / 98);
  let secNorm = 0.6;
  if (player.age >= 31) {
    if (contractLength >= 2) { secNorm = 1; positives.push("The contract length gives me security at this stage of my career."); }
    else { secNorm = 0.2; reasons.push("The contract is too short for my situation."); }
  } else if (player.age <= 22) {
    if (contractLength <= 3) { secNorm = 0.9; }
    else if (contractLength === 4) { secNorm = 0.7; }
    else { secNorm = 0.5; if (personality.riskTolerance > 55) reasons.push("A five-year deal feels a bit restrictive at my age."); }
  } else {
    if (contractLength >= 2 && contractLength <= 4) secNorm = 0.9;
    else if (contractLength === 1) secNorm = 0.45;
    else secNorm = 0.7;
  }
  const secPoints = secNorm * secWeight;

  // --- 6. Signing bonus (influenced by signingBonusValue) ---
  const bonusWeight = lerp(3, 10, (personality.signingBonusValue - 1) / 98);
  const bonusRef = Math.max(10000, personalExpectedWage * 12);
  const bonusRatio = signingBonus / bonusRef;
  let bonusNorm = 0;
  if (bonusRatio >= 0.6) { bonusNorm = 1; positives.push("The signing bonus is a strong incentive."); }
  else if (bonusRatio >= 0.25) { bonusNorm = 0.7; }
  else if (bonusRatio >= 0.05) { bonusNorm = 0.45; }
  else { bonusNorm = 0.2; if (personality.signingBonusValue > 70 && player.ovr >= 75) reasons.push("The signing bonus is lower than I hoped."); }
  const bonusPoints = bonusNorm * bonusWeight;

  // --- 7. Development opportunity (young players) ---
  const devWeight = player.age <= 24 ? lerp(4, 16, (personality.developmentFocus - 1) / 98) : lerp(0, 4, (personality.developmentFocus - 1) / 98);
  let devNorm = 0.5;
  if (player.age <= 24) {
    const pathway = (squadRole === 'starter' || squadRole === 'rotation' || squadRole === 'prospect') ? 1 : 0.2;
    const minutesFit = promised >= 12 ? 1 : promised >= 6 ? 0.6 : 0.2;
    devNorm = pathway * 0.6 + minutesFit * 0.4;
    if (devNorm >= 0.75 && potential >= player.ovr + 4) positives.push("This move offers a good development pathway.");
    if (devNorm < 0.35 && personality.developmentFocus > 65) reasons.push("I want a move that helps my development with real minutes.");
  } else {
    devNorm = 0.6;
  }
  const devPoints = devNorm * devWeight;

  // --- 8. Professionalism / loyalty / risk context (small modifiers) ---
  let contextMod = 0;
  // Loyal players are slightly harder to pull (transfer) but fine for free agents
  if (!input.isFreeAgent && personality.loyalty > 75) contextMod -= 2;
  // Risk tolerant players more open to uncertain projects
  if (personality.riskTolerance > 70 && ovrDiff < 0 && wageRatio >= 0.95) contextMod += 2;
  // Professional players respond to clear project
  if (personality.professionalism > 70 && playingNorm >= 0.7 && wageScoreNorm >= 0.65) contextMod += 2;
  // Current satisfaction (approximate): if wage already low vs expected and role bad, harder
  if (wageRatio < 0.75 && playingNorm < 0.4) contextMod -= 4;

  // Normalize to 0-100 based on actual max of weights used
  const totalWeight = wageWeight + playingWeight + roleWeight + clubWeight + secWeight + bonusWeight + devWeight;
  let raw = ((wagePoints + playingPoints + rolePoints + clubPoints + secPoints + bonusPoints + devPoints) / Math.max(1, totalWeight)) * 100;
  raw += contextMod;
  const score = clamp(Math.round(raw), 0, 100);

  // Decision thresholds are personality-sensitive (no single fixed global threshold)
  const acceptThreshold = clamp(Math.round(lerp(62, 52, (personality.riskTolerance - 1) / 98) - (personality.negotiationPatience < 35 ? 2 : 0)), 48, 66);
  const counterThreshold = clamp(acceptThreshold - lerp(10, 18, (personality.negotiationPatience - 1) / 98), 28, acceptThreshold - 3);

  // Hard floor only for truly abusive offers (not "below fixed %")
  const abusive = weeklyWage < 500 || (wageRatio < 0.45 && bonusRatio < 0.02 && playingNorm < 0.25);
  // Very strong offers should usually be attractive
  const excellent = wageRatio >= 1.15 && playingNorm >= 0.8 && roleNorm >= 0.7 && score >= acceptThreshold - 2;

  let decision: ContractDecision;
  if (abusive) {
    decision = 'REJECTED';
  } else if (score >= acceptThreshold || excellent) {
    decision = 'ACCEPTED';
  } else if (score >= counterThreshold && personality.negotiationPatience >= 25) {
    // Can negotiate if there is a plausible improvement path
    decision = 'COUNTER';
  } else {
    decision = 'REJECTED';
  }

  // Prevent infinite/pointless counters
  const prevCount = input.previousOffersCount ?? 0;
  const prevBest = input.previousBestScore ?? -1;
  if (decision === 'COUNTER') {
    if (prevCount >= 3 || (prevBest >= 0 && score <= prevBest + 1 && prevCount >= 1)) {
      // player loses patience / no real progress
      decision = score >= acceptThreshold - 3 ? 'ACCEPTED' : 'REJECTED';
      if (decision === 'REJECTED') reasons.push("We've gone back and forth without a meaningful improvement, so I'll pass for now.");
    }
  }

  // Build counter-offer if needed
  let counterOffer: ContractCounterOffer | null = null;
  if (decision === 'COUNTER') {
    const wantedWage = wageRatio < 0.98 ? roundMoney(Math.max(weeklyWage, personalExpectedWage * (wageRatio < 0.85 ? 0.98 : 1.02))) : weeklyWage;
    const wantedBonus = bonusNorm < 0.5 && personality.signingBonusValue > 45 ? roundMoney(Math.max(signingBonus, personalExpectedWage * 8)) : signingBonus;
    const wantedMatches = playingNorm < 0.7 ? clamp(Math.max(guaranteedMatches, roleExpectedMatches - 2), 0, 38) : guaranteedMatches;
    const wantedLength = (player.age >= 31 && contractLength < 2) ? 2 : contractLength;
    const wantedRole = (roleNorm < 0.5 && roleRank(ideal) > roleRank(squadRole)) ? ideal : squadRole;

    counterOffer = {
      weeklyWage: clamp(wantedWage, MIN_WAGE, 2_000_000_000),
      signingBonus: clamp(wantedBonus, 0, 2_000_000_000),
      guaranteedMatches: clamp(wantedMatches, 0, 38),
      contractLength: clamp(wantedLength, MIN_CONTRACT_LENGTH, MAX_CONTRACT_LENGTH),
      squadRole: wantedRole,
    };

    // Ensure counter is actually an improvement / different
    const same = counterOffer.weeklyWage === weeklyWage && counterOffer.signingBonus === signingBonus && counterOffer.guaranteedMatches === guaranteedMatches && counterOffer.contractLength === contractLength && counterOffer.squadRole === squadRole;
    if (same) {
      // nudge wage slightly up
      counterOffer.weeklyWage = roundMoney(Math.max(weeklyWage + 1000, personalExpectedWage * 0.96));
    }
  }

  // Compose reason summary
  const uniqueReasons = [...new Set(reasons)].slice(0, 3);
  const uniquePositives = [...new Set(positives)].slice(0, 3);

  let summary = '';
  if (decision === 'ACCEPTED') {
    summary = uniquePositives[0]
      ? `I'm happy with the proposed contract. ${uniquePositives.slice(0, 2).join(' ')}`
      : "I'm happy with the proposed contract. The overall package makes this a good move for my career.";
  } else if (decision === 'COUNTER') {
    const ask = counterOffer ? ` I'd consider it at around ${formatEuro(counterOffer.weeklyWage)}/week${counterOffer.signingBonus !== signingBonus ? ` with a ${formatEuro(counterOffer.signingBonus)} signing bonus` : ''}${counterOffer.guaranteedMatches !== guaranteedMatches ? ` and ${counterOffer.guaranteedMatches} guaranteed matches` : ''}${counterOffer.squadRole !== squadRole ? ` as a ${squadRoleLabel(counterOffer.squadRole).toLowerCase()}` : ''}.` : '';
    summary = (uniqueReasons[0] || "I'm interested, but the terms need improvement.") + ask;
  } else {
    summary = uniqueReasons.length > 0 ? uniqueReasons.join(' ') : "The overall package does not meet my expectations right now.";
  }

  return {
    accepted: decision === 'ACCEPTED',
    decision,
    score,
    reasons: decision === 'ACCEPTED' ? uniquePositives : uniqueReasons,
    positives: uniquePositives,
    expectedWage: personalExpectedWage,
    counterOffer,
    summary,
  };
}
