import crypto from 'crypto';

export type PersonalityProfile = {
  ambition: number;
  loyalty: number;
  professionalism: number;
  wageDemand: number;
  playingTimeDemand: number;
  developmentFocus: number;
  competitiveDrive: number;
  roleAmbition: number;
  contractSecurity: number;
  riskTolerance: number;
  signingBonusValue: number;
  negotiationPatience: number;
};

function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }
function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) { h ^= input.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rint(rng: () => number, min: number, max: number) { return Math.floor(rng() * (max - min + 1)) + min; }

export function generatePersonality(seedKey: string, ctx: { ovr: number; age: number; potential: number; position: string }): PersonalityProfile {
  const rng = mulberry32(hashSeed(seedKey));
  const age = ctx.age;
  const ovr = ctx.ovr;
  const potentialGap = Math.max(0, ctx.potential - ctx.ovr);

  // Base distributions with contextual bias (not deterministic outcomes, but coherent personalities)
  const ambition = clamp(rint(rng, 25, 95) + (ovr >= 78 ? rint(rng, 0, 8) : 0), 1, 99);
  const loyalty = clamp(rint(rng, 20, 95) - (ambition > 80 ? rint(rng, 0, 10) : 0), 1, 99);
  const professionalism = clamp(rint(rng, 30, 95) + (age >= 28 ? rint(rng, 0, 6) : 0), 1, 99);
  const wageDemand = clamp(rint(rng, 20, 90) + (ovr >= 80 ? rint(rng, 2, 12) : 0) + (ambition > 75 ? rint(rng, 0, 6) : 0), 1, 99);
  const playingTimeDemand = clamp(rint(rng, 25, 95) + (ovr >= 78 ? rint(rng, 0, 10) : 0) - (age >= 33 ? rint(rng, 0, 8) : 0), 1, 99);
  const developmentFocus = clamp(rint(rng, 15, 95) + (age <= 23 ? rint(rng, 10, 25) : 0) + (potentialGap >= 6 ? rint(rng, 5, 15) : 0) - (age >= 30 ? rint(rng, 5, 20) : 0), 1, 99);
  const competitiveDrive = clamp(rint(rng, 20, 95) + (ambition > 70 ? rint(rng, 0, 10) : 0), 1, 99);
  const roleAmbition = clamp(rint(rng, 20, 95) + (ovr >= 80 ? rint(rng, 0, 10) : 0), 1, 99);
  const contractSecurity = clamp(rint(rng, 20, 95) + (age >= 30 ? rint(rng, 5, 18) : 0) - (age <= 21 ? rint(rng, 0, 10) : 0), 1, 99);
  const riskTolerance = clamp(rint(rng, 15, 90) + (age <= 24 ? rint(rng, 0, 12) : 0) - (age >= 31 ? rint(rng, 0, 10) : 0), 1, 99);
  const signingBonusValue = clamp(rint(rng, 15, 90) + (wageDemand < 40 ? rint(rng, 0, 10) : 0), 1, 99);
  const negotiationPatience = clamp(rint(rng, 20, 95) + (professionalism > 65 ? rint(rng, 0, 8) : 0), 1, 99);

  return {
    ambition, loyalty, professionalism, wageDemand, playingTimeDemand,
    developmentFocus, competitiveDrive, roleAmbition, contractSecurity, riskTolerance,
    signingBonusValue, negotiationPatience,
  };
}

export function personalityFromRow(row: Partial<PersonalityProfile> | null | undefined, fallbackSeed: string, ctx: { ovr: number; age: number; potential: number; position: string }): PersonalityProfile {
  const has = row && typeof row.ambition === 'number' && row.ambition > 0;
  if (has) {
    return {
      ambition: row!.ambition!,
      loyalty: row!.loyalty ?? 50,
      professionalism: row!.professionalism ?? 50,
      wageDemand: row!.wageDemand ?? 50,
      playingTimeDemand: row!.playingTimeDemand ?? 50,
      developmentFocus: row!.developmentFocus ?? 50,
      competitiveDrive: row!.competitiveDrive ?? 50,
      roleAmbition: row!.roleAmbition ?? 50,
      contractSecurity: row!.contractSecurity ?? 50,
      riskTolerance: row!.riskTolerance ?? 50,
      signingBonusValue: row!.signingBonusValue ?? 50,
      negotiationPatience: row!.negotiationPatience ?? 50,
    };
  }
  return generatePersonality(fallbackSeed, ctx);
}
