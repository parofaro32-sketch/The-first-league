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

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}
function randInt(min: number, max: number): number {
  return Math.floor(rand(min, max + 1));
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
function chance(p: number): boolean {
  return Math.random() < p;
}
function jitter(value: number, pct: number): number {
  const delta = value * pct;
  return value + rand(-delta, delta);
}

type Factor = { score: number; weight: number; reason?: string; positive?: string; hardBlock?: boolean; dealBreaker?: boolean; tag: string };

export function evaluateContractOffer(input: ContractEvaluationInput): ContractEvaluationResult {
  const { player, buyerClub, currentClub, weeklyWage, signingBonus, guaranteedMatches, contractLength, squadRole } = input;
  const potential = player.potential ?? derivePotential(player);
  const personality = personalityFromRow(player.personality, player.id || `${player.ovr}-${player.age}-${player.mainPosition}`, {
    ovr: player.ovr, age: player.age, potential, position: player.mainPosition,
  });

  const expectedWage = expectedWeeklyWage({ ovr: player.ovr, age: player.age });
  const wageExpectationFactor = lerp(0.82, 1.26, (personality.wageDemand - 1) / 98);
  const personalExpectedWage = roundMoney(expectedWage * wageExpectationFactor);

  // --- market leverage / context (this makes the agent feel alive) ---
  const agePrime = player.age >= 24 && player.age <= 29;
  const youngUpside = player.age <= 23 && potential >= player.ovr + 4;
  const veteran = player.age >= 32;
  const elite = player.ovr >= 82;
  const strong = player.ovr >= 76;
  const depth = Math.max(0, buyerClub.positionDepth);
  const scarceAtClub = depth <= 1;
  const crowdedAtClub = depth >= 5;
  const isFreeAgent = !!input.isFreeAgent;

  let leverage = 0.45;
  if (elite) leverage += 0.16;
  else if (strong) leverage += 0.08;
  if (youngUpside) leverage += 0.10;
  if (agePrime) leverage += 0.05;
  if (scarceAtClub) leverage += 0.10;
  if (crowdedAtClub) leverage -= 0.08;
  if (isFreeAgent) leverage += 0.05; // can choose
  if (veteran && player.ovr < 76) leverage -= 0.10;
  leverage = clamp(leverage + rand(-0.06, 0.06), 0.12, 0.92); // non-deterministic mood/market read

  let desperation = 0.25;
  if (isFreeAgent) desperation += 0.12;
  if (veteran && player.ovr < 74) desperation += 0.18;
  if (!elite && !strong && depth >= 4) desperation += 0.08;
  if (elite || youngUpside) desperation -= 0.10;
  desperation = clamp(desperation + rand(-0.07, 0.07), 0.03, 0.85);

  // negotiation stance (how tough the player is in this conversation)
  const pride = clamp((personality.ambition * 0.25 + personality.roleAmbition * 0.2 + personality.wageDemand * 0.25 + personality.competitiveDrive * 0.15 + personality.professionalism * 0.15) / 100 + rand(-0.08, 0.08), 0.1, 0.98);
  const patience = clamp(personality.negotiationPatience / 100 + rand(-0.1, 0.1), 0.05, 1);

  const reasons: string[] = [];
  const positives: string[] = [];
  const factors: Factor[] = [];

  // --- 1) FINANCIAL RESPECT (critical) ---
  const wageRatio = weeklyWage / Math.max(1, personalExpectedWage);
  const totalPackageWeeklyEquiv = weeklyWage + (signingBonus / Math.max(1, contractLength * 52));
  const packageRatio = totalPackageWeeklyEquiv / Math.max(1, personalExpectedWage);

  let wageScore = 0;
  if (wageRatio >= 1.30) { wageScore = 1.0; positives.push(pick(["The wage is excellent for my level.", "That salary shows real ambition and respect for my value.", "The weekly wage is very strong and hard to ignore."])); }
  else if (wageRatio >= 1.12) { wageScore = 0.92; positives.push(pick(["The wage is very competitive.", "The salary offer is strong for where I am in my career.", "Financially, this is a serious offer."])); }
  else if (wageRatio >= 1.00) { wageScore = 0.82; positives.push(pick(["The wage meets my expectations.", "The salary is fair for my current level.", "I’m comfortable with the wage on offer."])); }
  else if (wageRatio >= 0.92) { wageScore = 0.58; reasons.push(pick(["The wage is a bit under what I expected.", "The salary is close, but slightly below my value.", "Financially it’s almost there, but not quite."])); }
  else if (wageRatio >= 0.82) { wageScore = 0.38; reasons.push(pick(["The wage is below my market value.", "I expected a stronger base salary than this.", "The weekly wage doesn’t reflect my level."])); }
  else if (wageRatio >= 0.70) { wageScore = 0.20; reasons.push(pick(["The wage offer is well below what I’d accept.", "This salary undervalues me significantly.", "The money on the table is too low for a player of my profile."])); }
  else { wageScore = 0.06; reasons.push(pick(["The wage is disrespectful for my level.", "That salary is nowhere near my market value.", "Financially this offer is not serious."])); }

  // signing bonus can help, but cannot fully compensate for bad wage
  const bonusRef = Math.max(10000, personalExpectedWage * 14);
  const bonusRatio = signingBonus / bonusRef;
  let bonusScore = 0.35;
  if (bonusRatio >= 0.8) { bonusScore = 1.0; positives.push("The signing bonus is a real statement of intent."); }
  else if (bonusRatio >= 0.35) { bonusScore = 0.72; }
  else if (bonusRatio >= 0.10) { bonusScore = 0.48; }
  else { bonusScore = 0.22; if (personality.signingBonusValue > 60 && strong) reasons.push("The signing bonus is too small to sweeten the deal."); }

  // total package slightly influences, but wage remains dominant
  const packageLift = clamp((packageRatio - wageRatio) * 0.35, 0, 0.12);
  const financialScore = clamp(wageScore * 0.82 + bonusScore * 0.18 + packageLift, 0, 1);

  // HARD financial deal-breaker: good minutes cannot save a bad wage.
  const wageFloor = (() => {
    // how low the player can go depends on leverage/desperation/personality
    const baseFloor = elite ? 0.90 : strong ? 0.84 : 0.76;
    const flex = (desperation * 0.14) - (leverage * 0.12) - ((personality.wageDemand - 50) / 500) - (pride * 0.05);
    return clamp(baseFloor + flex, 0.58, 0.97);
  })();
  const wageHardReject = wageRatio < wageFloor && packageRatio < (wageFloor + 0.04);
  const wageInsulting = wageRatio < Math.min(wageFloor - 0.12, 0.72);

  const financialWeight = lerp(28, 44, (personality.wageDemand - 1) / 98) + (elite ? 4 : 0) + (strong ? 2 : 0);
  factors.push({
    tag: 'financial',
    score: financialScore,
    weight: financialWeight,
    hardBlock: wageHardReject,
    dealBreaker: wageInsulting,
  });

  // --- 2) PLAYING TIME / ROLE CREDIBILITY ---
  const roleExpectedMatches = expectedMatchesForRole(squadRole, player.ovr);
  const depthPenalty = depth >= 6 ? 0.55 : depth >= 4 ? 0.75 : depth >= 3 ? 0.9 : 1.0;
  const realisticMinutes = Math.round(roleExpectedMatches * depthPenalty);
  const matchesGap = guaranteedMatches - (roleExpectedMatches - 4);

  let minutesScore = 0;
  if (matchesGap >= 4 && guaranteedMatches <= 38) { minutesScore = 1.0; positives.push(pick(["The guaranteed minutes are convincing.", "I like the clarity around my playing time.", "The playing-time guarantees give me confidence."])); }
  else if (matchesGap >= 0) { minutesScore = 0.82; positives.push("The playing-time promise is fair."); }
  else if (matchesGap >= -5) { minutesScore = 0.52; reasons.push(pick(["I need stronger guarantees on playing time.", "The minutes promise feels a bit light.", "I’d want more certainty about my role on matchday."])); }
  else if (matchesGap >= -10) { minutesScore = 0.28; reasons.push("The guaranteed minutes are too low for what I’m looking for."); }
  else { minutesScore = 0.10; reasons.push("There’s not enough guaranteed playing time in this offer."); }

  // role fit
  const ideal = bestRoleFor({ ovr: player.ovr, age: player.age, potential }, depth);
  const roleDiff = roleRank(squadRole) - roleRank(ideal);
  let roleScore = 0.65;
  if (roleDiff === 0) { roleScore = 1.0; positives.push(`The ${squadRoleLabel(squadRole).toLowerCase()} role fits my ambitions.`); }
  else if (roleDiff === -1) { roleScore = 0.66; reasons.push(`I see myself slightly above a ${squadRoleLabel(squadRole).toLowerCase()} role right now.`); }
  else if (roleDiff === 1) { roleScore = 0.72; }
  else if (roleDiff <= -2) {
    roleScore = (player.age <= 22 && (squadRole === 'prospect' || squadRole === 'rotation') && personality.developmentFocus > 60) ? 0.55 : 0.18;
    if (roleScore <= 0.25) reasons.push(pick(["The proposed squad role is below my level.", "I’m not looking to accept such a small role.", "That role undersells where I am in my career."]));
  } else {
    roleScore = 0.5;
  }

  // credibility / trust penalty
  let credibility = 1.0;
  if ((squadRole === 'key_player' || squadRole === 'starter') && crowdedAtClub) {
    credibility -= lerp(0.10, 0.30, (personality.professionalism - 1) / 98);
    reasons.push(pick(["The squad is crowded in my position, so that role promise feels risky.", "I’m not fully convinced I’d get that role with so much competition here."]));
  }
  if (guaranteedMatches > roleExpectedMatches + 6 && crowdedAtClub) {
    credibility -= 0.18;
    reasons.push("The minutes guarantee sounds optimistic compared to the squad situation.");
  }
  if (guaranteedMatches > 38) credibility -= 0.3;
  credibility = clamp(credibility, 0.35, 1);

  // young development pathway
  if (player.age <= 22 && (squadRole === 'prospect' || squadRole === 'rotation') && personality.developmentFocus > 62 && guaranteedMatches >= 8) {
    roleScore = Math.max(roleScore, 0.72);
    positives.push("I can see a real development pathway here.");
  }
  if (player.ovr >= 80 && squadRole === 'backup') {
    roleScore = Math.min(roleScore, 0.10);
    reasons.push("A backup role is not acceptable at my level.");
  } else if (player.ovr >= 74 && squadRole === 'backup' && (personality.roleAmbition > 55 || personality.playingTimeDemand > 60)) {
    roleScore = Math.min(roleScore, 0.16);
    reasons.push("I’m not willing to sign up as a backup at this stage of my career.");
  }

  // very low guaranteed minutes is a real problem for players who want to play
  if (guaranteedMatches <= 3 && personality.playingTimeDemand > 55 && player.ovr >= 72) {
    minutesScore = Math.min(minutesScore, 0.12);
    reasons.push("Two or three guaranteed matches is not a real opportunity for me.");
  } else if (guaranteedMatches <= 8 && personality.playingTimeDemand > 70 && player.ovr >= 75) {
    minutesScore = Math.min(minutesScore, 0.28);
    reasons.push("I need a much clearer path to regular minutes.");
  }

  const roleMinutesScore = clamp(minutesScore * 0.55 + roleScore * 0.45, 0, 1) * credibility;
  const playingWeight = lerp(14, 30, (personality.playingTimeDemand - 1) / 98) + lerp(2, 8, (personality.roleAmbition - 1) / 98);
  const roleHardReject = (
    (player.ovr >= 80 && squadRole === 'backup' && personality.roleAmbition > 45) ||
    (player.ovr >= 74 && squadRole === 'backup' && personality.roleAmbition > 60) ||
    (guaranteedMatches <= 3 && personality.playingTimeDemand > 65 && player.ovr >= 74)
  );
  factors.push({ tag: 'role', score: roleMinutesScore, weight: playingWeight, hardBlock: roleHardReject });

  // --- 3) SPORTING PROJECT / CLUB FIT ---
  const ovrDiff = buyerClub.avgOvr - currentClub.avgOvr;
  let clubScore = 0.55;
  if (ovrDiff >= 4) { clubScore = 0.95; positives.push("The club looks like a real step up competitively."); }
  else if (ovrDiff >= 1) { clubScore = 0.78; positives.push("The sporting project is attractive."); }
  else if (ovrDiff >= -2) { clubScore = 0.55; if (personality.competitiveDrive > 65) reasons.push("The sporting level is acceptable, but not especially exciting."); }
  else if (ovrDiff >= -5) { clubScore = 0.36; if (personality.competitiveDrive > 55) reasons.push("This feels like a sideways or downward sporting move."); }
  else { clubScore = 0.20; if (personality.competitiveDrive > 50) reasons.push("The club’s current level is a tough sell for me."); }

  if (scarceAtClub && (squadRole === 'starter' || squadRole === 'key_player')) { clubScore = clamp(clubScore + 0.08, 0, 1); positives.push("I can see a clear place for me in this squad."); }
  if (isFreeAgent && clubScore < 0.55) clubScore += 0.07;
  if (personality.loyalty > 78 && !isFreeAgent && ovrDiff < 2) clubScore -= 0.05;
  clubScore = clamp(clubScore, 0, 1);

  const clubWeight = lerp(8, 18, ((personality.competitiveDrive + personality.ambition) / 2 - 1) / 98);
  factors.push({ tag: 'club', score: clubScore, weight: clubWeight });

  // --- 4) SECURITY / CONTRACT SHAPE ---
  let secScore = 0.65;
  if (player.age >= 31) {
    if (contractLength >= 3) { secScore = 1.0; positives.push("The contract length gives me real security at this stage."); }
    else if (contractLength === 2) { secScore = 0.72; }
    else { secScore = 0.18; reasons.push("At my age, a one-year deal feels too risky."); }
  } else if (player.age <= 22) {
    if (contractLength <= 3) secScore = 0.88;
    else if (contractLength === 4) secScore = 0.66;
    else { secScore = 0.45; if (personality.riskTolerance < 55) reasons.push("A five-year deal feels restrictive this early in my career."); }
  } else {
    if (contractLength >= 2 && contractLength <= 4) secScore = 0.9;
    else if (contractLength === 1) secScore = 0.42;
    else secScore = 0.72;
  }
  const secWeight = lerp(5, 14, (personality.contractSecurity - 1) / 98);
  factors.push({ tag: 'security', score: secScore, weight: secWeight });

  // --- 5) DEVELOPMENT (young players) ---
  let devScore = 0.55;
  if (player.age <= 24) {
    const pathway = (squadRole === 'starter' || squadRole === 'rotation' || squadRole === 'prospect') ? 1 : 0.2;
    const minutesFit = guaranteedMatches >= 18 ? 1 : guaranteedMatches >= 10 ? 0.65 : guaranteedMatches >= 5 ? 0.35 : 0.15;
    devScore = pathway * 0.55 + minutesFit * 0.45;
    if (devScore >= 0.75 && potential >= player.ovr + 4) positives.push("This move gives me a platform to grow.");
    if (devScore < 0.35 && personality.developmentFocus > 65) reasons.push("I need a clearer development pathway with real minutes.");
  }
  const devWeight = player.age <= 24 ? lerp(4, 16, (personality.developmentFocus - 1) / 98) : lerp(0, 4, (personality.developmentFocus - 1) / 98);
  factors.push({ tag: 'development', score: devScore, weight: devWeight });

  // --- aggregate ---
  const totalWeight = factors.reduce((s, f) => s + f.weight, 0);
  let raw = (factors.reduce((s, f) => s + f.score * f.weight, 0) / Math.max(1, totalWeight)) * 100;

  // small human/context modifiers
  if (personality.professionalism > 70 && financialScore > 0.7 && roleMinutesScore > 0.7) raw += 2;
  if (personality.loyalty > 75 && !isFreeAgent && ovrDiff < 1) raw -= 2;
  if (isFreeAgent && desperation > 0.55 && raw > 45) raw += 3;
  raw += rand(-2.5, 2.5); // agent mood / negotiation feel (non-deterministic)

  // Financial disrespect penalty is explicit (fixes "accepts any salary if minutes are good")
  if (wageRatio < 0.85) raw -= lerp(4, 16, clamp((0.85 - wageRatio) / 0.35, 0, 1));
  if (wageRatio < 0.75) raw -= lerp(4, 10, clamp((0.75 - wageRatio) / 0.25, 0, 1));
  if (wageHardReject) raw = Math.min(raw, 58);

  const score = clamp(Math.round(raw), 0, 100);

  // thresholds depend on personality + leverage/desperation
  let acceptThreshold = Math.round(lerp(64, 52, (personality.riskTolerance - 1) / 98));
  acceptThreshold += Math.round(lerp(-4, 5, leverage));       // high leverage => tougher
  acceptThreshold -= Math.round(lerp(0, 5, desperation));     // desperate => easier
  acceptThreshold += wageHardReject ? 10 : 0;                 // bad wage => much tougher
  acceptThreshold += roleHardReject ? 8 : 0;                  // bad role/minutes => tougher
  acceptThreshold = clamp(acceptThreshold, 47, 74);

  let counterThreshold = acceptThreshold - Math.round(lerp(10, 18, patience));
  counterThreshold = clamp(counterThreshold, 28, acceptThreshold - 4);

  // decision
  let decision: ContractDecision;
  const hasHardBlock = factors.some((f) => f.hardBlock);
  const hasDealBreaker = factors.some((f) => f.dealBreaker);

  if (hasDealBreaker && !desperationIsExtreme(desperation, wageRatio, roleMinutesScore)) {
    decision = (patience > 0.28 && score >= counterThreshold - 6) ? 'COUNTER' : 'REJECTED';
  } else if (hasHardBlock) {
    if (score >= acceptThreshold + 6 && !wageHardReject) decision = 'ACCEPTED';
    else if (patience > 0.25 && score >= counterThreshold - 4) decision = 'COUNTER';
    else decision = 'REJECTED';
  } else if (score >= acceptThreshold) {
    decision = 'ACCEPTED';
  } else if (score >= counterThreshold && patience > 0.2) {
    decision = 'COUNTER';
  } else {
    decision = 'REJECTED';
  }

  // negotiation history / fatigue
  const prevCount = input.previousOffersCount ?? 0;
  const prevBest = input.previousBestScore ?? -1;
  const improved = prevBest >= 0 ? score > prevBest + 2 : true;
  if (decision === 'COUNTER') {
    if (prevCount >= 3 && !improved) {
      decision = score >= acceptThreshold - 2 ? 'ACCEPTED' : 'REJECTED';
      if (decision === 'REJECTED') reasons.push("We’ve gone back and forth without a real improvement, so I’m stepping away from this deal.");
    } else if (prevCount >= 2 && !improved && patience < 0.45) {
      decision = score >= acceptThreshold - 3 ? 'ACCEPTED' : 'REJECTED';
      if (decision === 'REJECTED') reasons.push("I don’t see enough movement in the negotiations to continue.");
    } else if (prevCount >= 4) {
      decision = score >= acceptThreshold - 1 ? 'ACCEPTED' : 'REJECTED';
    }
  }

  // never accept a clearly insulting wage just because everything else is good
  if (decision === 'ACCEPTED' && wageHardReject) {
    if (patience > 0.2) decision = 'COUNTER';
    else decision = 'REJECTED';
  }

  // Build smart counter-offer
  let counterOffer: ContractCounterOffer | null = null;
  if (decision === 'COUNTER') {
    const wantedWage = (() => {
      if (wageRatio >= 0.98) return weeklyWage;
      const anchor = personalExpectedWage * (elite ? 1.06 : strong ? 1.02 : 0.98);
      const floorAsk = personalExpectedWage * (leverage > 0.65 ? 0.98 : 0.93);
      const ask = Math.max(weeklyWage * 1.06, anchor * lerp(0.96, 1.04, leverage), floorAsk);
      // if very low offer, ask closer to expectation but still negotiable
      if (wageRatio < 0.75) return roundMoney(Math.max(ask, personalExpectedWage * 0.92));
      return roundMoney(ask);
    })();

    const wantedBonus = (() => {
      if (bonusNormOk(bonusRatio) || personality.signingBonusValue < 40) return signingBonus;
      const target = personalExpectedWage * lerp(4, 14, (personality.signingBonusValue - 1) / 98);
      return roundMoney(Math.max(signingBonus, target));
    })();

    const wantedRole = (() => {
      if (roleScore >= 0.62) return squadRole;
      if (roleRank(ideal) > roleRank(squadRole)) return ideal;
      return squadRole;
    })();

    const wantedMatches = (() => {
      const roleForMinutes = wantedRole;
      const expectedForWantedRole = expectedMatchesForRole(roleForMinutes, player.ovr);
      if (minutesScore >= 0.72 && roleRank(wantedRole) <= roleRank(squadRole)) return guaranteedMatches;
      const target = clamp(expectedForWantedRole - (crowdedAtClub ? 3 : 1), 0, 38);
      // if they asked for very low minutes, push toward realistic promise for the requested role
      const floor = roleForMinutes === 'key_player' || roleForMinutes === 'starter' ? 18 : roleForMinutes === 'rotation' ? 10 : 5;
      return clamp(Math.max(guaranteedMatches, target, floor), 0, 38);
    })();

    const wantedLength = (() => {
      if (player.age >= 31 && contractLength < 2) return 2;
      if (player.age <= 21 && contractLength > 4 && personality.riskTolerance < 55) return 4;
      return contractLength;
    })();

    counterOffer = {
      weeklyWage: clamp(roundMoney(wantedWage), MIN_WAGE, 2_000_000_000),
      signingBonus: clamp(roundMoney(wantedBonus), 0, 2_000_000_000),
      guaranteedMatches: clamp(Math.round(wantedMatches), 0, 38),
      contractLength: clamp(Math.round(wantedLength), MIN_CONTRACT_LENGTH, MAX_CONTRACT_LENGTH),
      squadRole: wantedRole,
    };

    // make sure it's actually different and meaningful
    let same = counterOffer.weeklyWage === weeklyWage && counterOffer.signingBonus === signingBonus && counterOffer.guaranteedMatches === guaranteedMatches && counterOffer.contractLength === contractLength && counterOffer.squadRole === squadRole;
    if (same) {
      // pick the most painful issue and move it
      if (wageRatio < 0.98) counterOffer.weeklyWage = roundMoney(Math.max(weeklyWage + 1000, personalExpectedWage * 0.95));
      else if (minutesScore < 0.75) counterOffer.guaranteedMatches = clamp(guaranteedMatches + 3, 0, 38);
      else if (bonusRatio < 0.2) counterOffer.signingBonus = roundMoney(Math.max(signingBonus + 5000, personalExpectedWage * 6));
      else counterOffer.weeklyWage = roundMoney(weeklyWage + Math.max(1000, weeklyWage * 0.05));
      same = counterOffer.weeklyWage === weeklyWage && counterOffer.signingBonus === signingBonus && counterOffer.guaranteedMatches === guaranteedMatches && counterOffer.contractLength === contractLength && counterOffer.squadRole === squadRole;
      if (same) counterOffer.weeklyWage = weeklyWage + 1000;
    }

    // don't counter above absurd club budget logic? (budget checked elsewhere) but keep realistic
    if (counterOffer.weeklyWage > personalExpectedWage * 1.8) counterOffer.weeklyWage = roundMoney(personalExpectedWage * lerp(1.05, 1.35, leverage));
  }

  const uniqueReasons = [...new Set(reasons)].slice(0, 4);
  const uniquePositives = [...new Set(positives)].slice(0, 4);

  let summary = '';
  if (decision === 'ACCEPTED') {
    const open = pick([
      "This works for me.",
      "I’m ready to commit to this deal.",
      "I’m happy with this proposal.",
      "This is a good move for me.",
    ]);
    summary = uniquePositives.length > 0
      ? `${open} ${uniquePositives.slice(0, 2).join(' ')}`
      : `${open} The overall package makes sense for my career right now.`;
  } else if (decision === 'COUNTER') {
    const ask = counterOffer ? buildCounterAsk(counterOffer, { weeklyWage, signingBonus, guaranteedMatches, contractLength, squadRole }) : '';
    const lead = uniqueReasons[0] || "I’m interested, but the terms need work.";
    const extra = uniqueReasons[1] && !lead.includes(uniqueReasons[1]) ? ` ${uniqueReasons[1]}` : '';
    summary = `${lead}${extra} ${ask}`.trim();
  } else {
    const lead = uniqueReasons[0] || "This offer doesn’t work for me right now.";
    const extra = uniqueReasons[1] ? ` ${uniqueReasons[1]}` : '';
    const close = pick([
      "I’ll have to pass.",
      "I can’t accept this as it stands.",
      "We’re too far apart on this one.",
      "I’m going to decline.",
    ]);
    summary = `${lead}${extra} ${close}`.trim();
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

function desperationIsExtreme(desperation: number, wageRatio: number, roleMinutesScore: number): boolean {
  return desperation > 0.78 && wageRatio > 0.62 && roleMinutesScore > 0.55;
}

function bonusNormOk(bonusRatio: number): boolean {
  return bonusRatio >= 0.2;
}

function buildCounterAsk(counter: ContractCounterOffer, original: { weeklyWage: number; signingBonus: number; guaranteedMatches: number; contractLength: number; squadRole: SquadRole }): string {
  const parts: string[] = [];
  if (counter.weeklyWage !== original.weeklyWage) parts.push(`${formatEuro(counter.weeklyWage)}/week`);
  if (counter.signingBonus !== original.signingBonus) parts.push(`a ${formatEuro(counter.signingBonus)} signing bonus`);
  if (counter.guaranteedMatches !== original.guaranteedMatches) parts.push(`${counter.guaranteedMatches} guaranteed matches`);
  if (counter.contractLength !== original.contractLength) parts.push(`a ${counter.contractLength}-season contract`);
  if (counter.squadRole !== original.squadRole) parts.push(`a ${squadRoleLabel(counter.squadRole).toLowerCase()} role`);
  if (parts.length === 0) return "If you improve the package slightly, I’d reconsider.";
  if (parts.length === 1) return `I’d reconsider at around ${parts[0]}.`;
  const last = parts.pop();
  return `I’d reconsider at around ${parts.join(', ')} and ${last}.`;
}
