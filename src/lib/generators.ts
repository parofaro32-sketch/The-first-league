/**
 * Deterministic-on-seed generation helpers.
 * These are used when seeding the database. Randomness is used at generation time,
 * but results are persisted and never regenerated.
 */

export type Position =
  | "GK"
  | "LB"
  | "RB"
  | "CB"
  | "CDM"
  | "CM"
  | "CAM"
  | "LW"
  | "RW"
  | "ST";

export interface GeneratedPersonality {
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
}

export interface GeneratedPlayer {
  firstName: string;
  lastName: string;
  age: number;
  nationality: string;
  ovr: number;
  mainPosition: Position;
  secondaryPosition: Position;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  goalkeeping: number;
  sortOrder: number;
  personality: GeneratedPersonality;
  playstyles: string[];
}

export interface GeneratedClub {
  name: string;
  shortName: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  badgeShape: string;
  city: string;
  foundedYear: number;
  sortOrder: number;
}

export interface GeneratedServer {
  name: string;
  slug: string;
  sortOrder: number;
}

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle<T>(rng: () => number, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function int(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

const SERVER_PREFIXES = [
  "ax", "br", "cv", "dn", "ek", "fj", "gr", "hv", "ix", "jq",
  "km", "lz", "mn", "nv", "oz", "px", "qr", "rv", "sy", "tz",
  "um", "vk", "wr", "xn", "yj", "zp", "kt", "bl", "sg", "hd",
  "cm", "pf", "dw", "rn", "jl", "vt", "qo", "xe", "by", "ag"
];

export function generateServers(): GeneratedServer[] {
  const rng = mulberry32(20260418);
  const names = new Set<string>();
  const servers: GeneratedServer[] = [];
  const prefixes = shuffle(rng, SERVER_PREFIXES);

  let i = 0;
  while (servers.length < 30) {
    const prefix = prefixes[i % prefixes.length];
    const num = int(rng, 1, 99);
    const name = `${prefix}${num}`;
    i++;
    if (names.has(name)) continue;
    names.add(name);
    servers.push({
      name,
      slug: name.toLowerCase(),
      sortOrder: servers.length + 1,
    });
  }
  return servers;
}

const CITY_PART_A = [
  "Ash", "Black", "Blue", "Bridge", "Brook", "Cedar", "Cliff", "Crown", "Dale", "Drake",
  "Eagle", "East", "Elm", "Falcon", "Frost", "Glen", "Gold", "Grey", "Harbor", "Haven",
  "High", "Iron", "Jade", "King", "Lake", "Lion", "Maple", "Mill", "Moon", "North",
  "Oak", "Pine", "Port", "Queen", "Raven", "Red", "River", "Rock", "Royal", "Sage",
  "Silver", "South", "Star", "Stone", "Storm", "Sun", "Thorn", "Vale", "West", "Wolf"
];

const CITY_PART_B = [
  "brook", "burn", "crest", "dale", "field", "ford", "gate", "haven", "hill", "holt",
  "mere", "mont", "moor", "port", "ridge", "shore", "stead", "stone", "ton", "vale",
  "view", "water", "wick", "wood", "worth"
];

const SUFFIXES = ["FC", "United", "Athletic", "Rovers", "City", "SC", "Albion", "Town", "Wanderers", "Club"];

const BADGE_SHAPES = ["shield", "circle", "diamond", "crest", "hexagon"];

const PALETTES: Array<{ primary: string; secondary: string; accent: string }> = [
  { primary: "#7A1E2C", secondary: "#F2E7D5", accent: "#D4A54A" },
  { primary: "#123B6D", secondary: "#F5F7FA", accent: "#E2B857" },
  { primary: "#0E5A3A", secondary: "#F4F1E8", accent: "#D9C06A" },
  { primary: "#1F1F1F", secondary: "#F0D35B", accent: "#F0D35B" },
  { primary: "#8B2E1A", secondary: "#F6EBDD", accent: "#F2C14E" },
  { primary: "#1D4E89", secondary: "#F7F7F2", accent: "#F28F3B" },
  { primary: "#2F6B3F", secondary: "#F8F5E9", accent: "#E7D37A" },
  { primary: "#4A1F6B", secondary: "#F4EEF8", accent: "#D6B25E" },
  { primary: "#0B6E69", secondary: "#F2FBFA", accent: "#F2C57C" },
  { primary: "#8A5A12", secondary: "#FFF9EF", accent: "#2D2A26" },
  { primary: "#2B3A67", secondary: "#F6F7FB", accent: "#E76F51" },
  { primary: "#6B1F3A", secondary: "#FAF1F4", accent: "#E8C872" },
  { primary: "#1B5E4B", secondary: "#F1F8F5", accent: "#E4B363" },
  { primary: "#8C3A2B", secondary: "#FBEFEA", accent: "#F3D38A" },
  { primary: "#274060", secondary: "#EFF3F8", accent: "#F4B860" },
  { primary: "#5A3A22", secondary: "#F8F2EA", accent: "#D9A441" },
  { primary: "#145C74", secondary: "#F0F8FA", accent: "#F0C987" },
  { primary: "#7A2E4A", secondary: "#F9F2F5", accent: "#E7C27A" },
  { primary: "#2E5C3A", secondary: "#F4F8F2", accent: "#D8C36A" },
  { primary: "#3A3F7A", secondary: "#F3F4FA", accent: "#F2B880" },
];

function makeAbbreviation(name: string): string {
  const words = name
    .replace(/[^A-Za-z ]/g, " ")
    .split(" ")
    .filter((w) => w.length > 0 && !["FC", "SC"].includes(w.toUpperCase()));
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  const letters = words.slice(0, 3).map((w) => w[0]).join("");
  return letters.toUpperCase().slice(0, 3);
}

export function generateClubsForServer(serverName: string, serverIndex: number): GeneratedClub[] {
  const rng = mulberry32(hashString(`clubs-${serverName}-${serverIndex}`));
  const usedNames = new Set<string>();
  const clubs: GeneratedClub[] = [];
  const palettePool = shuffle(rng, PALETTES);
  const suffixPool = shuffle(rng, SUFFIXES);

  let attempts = 0;
  while (clubs.length < 10 && attempts < 5000) {
    attempts++;
    const a = pick(rng, CITY_PART_A);
    const b = pick(rng, CITY_PART_B);
    const place = `${a}${b}`;
    const suffix = suffixPool[clubs.length % suffixPool.length];
    const useTwoWordPlace = rng() > 0.55;
    const placeName = useTwoWordPlace ? `${pick(rng, CITY_PART_A)} ${pick(rng, CITY_PART_B)}` : place;
    const name = `${placeName} ${suffix}`;
    if (usedNames.has(name.toLowerCase())) continue;
    usedNames.add(name.toLowerCase());

    const palette = palettePool[clubs.length % palettePool.length];
    clubs.push({
      name,
      shortName: placeName,
      abbreviation: makeAbbreviation(name),
      primaryColor: palette.primary,
      secondaryColor: palette.secondary,
      accentColor: palette.accent,
      badgeShape: pick(rng, BADGE_SHAPES),
      city: placeName,
      foundedYear: int(rng, 1892, 2012),
      sortOrder: clubs.length + 1,
    });
  }

  // Fallback (should never trigger)
  while (clubs.length < 10) {
    const n = clubs.length + 1;
    const name = `${serverName.toUpperCase()} ${n} FC`;
    clubs.push({
      name,
      shortName: `${serverName.toUpperCase()} ${n}`,
      abbreviation: `S${n}${serverName.slice(0, 1).toUpperCase()}`,
      primaryColor: PALETTES[n % PALETTES.length].primary,
      secondaryColor: PALETTES[n % PALETTES.length].secondary,
      accentColor: PALETTES[n % PALETTES.length].accent,
      badgeShape: BADGE_SHAPES[n % BADGE_SHAPES.length],
      city: `District ${n}`,
      foundedYear: 1900 + n,
      sortOrder: n,
    });
  }

  return clubs;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const FIRST_NAMES = [
  "Adrian", "Alek", "Amir", "Anders", "Anton", "Arman", "Axel", "Ben", "Bruno", "Caleb",
  "Carlos", "Cem", "Dario", "David", "Denis", "Diego", "Dylan", "Elias", "Emil", "Enzo",
  "Erik", "Fabian", "Felix", "Finn", "Gabriel", "Hugo", "Ibrahim", "Igor", "Isaac", "Ivan",
  "Jamal", "Jonas", "Julian", "Kai", "Karim", "Kasper", "Kenji", "Leo", "Liam", "Luca",
  "Lucas", "Malik", "Marco", "Marek", "Mario", "Mason", "Mateo", "Matias", "Milan", "Nico",
  "Nikolai", "Noah", "Omar", "Oscar", "Pablo", "Rafael", "Rami", "Remy", "Ruben", "Samuel",
  "Sandro", "Sebastian", "Stefan", "Tariq", "Theo", "Tomas", "Victor", "Yann", "Yusuf", "Zane"
];

const LAST_NAMES = [
  "Aalto", "Almeida", "Andersen", "Bauer", "Bennett", "Berg", "Blanco", "Brandt", "Costa", "Dahl",
  "Delgado", "Dubois", "Eriksen", "Fischer", "Garcia", "Gruber", "Haddad", "Hansen", "Ilic", "Jensen",
  "Keller", "Khan", "Kovac", "Larsen", "Lind", "Marin", "Moreau", "Muller", "Navarro", "Nielsen",
  "Novak", "Okafor", "Olsen", "Petrov", "Pereira", "Ramos", "Reyes", "Ricci", "Rossi", "Santos",
  "Silva", "Sokolov", "Sousa", "Stein", "Torres", "Varga", "Vidal", "Wagner", "Weber", "Zimmer"
];

const NATIONALITIES = [
  "England", "Spain", "France", "Germany", "Italy", "Portugal", "Netherlands", "Belgium", "Sweden", "Norway",
  "Denmark", "Croatia", "Serbia", "Poland", "Czechia", "Austria", "Switzerland", "Turkey", "Morocco", "Senegal",
  "Nigeria", "Ghana", "USA", "Mexico", "Brazil", "Argentina", "Uruguay", "Colombia", "Japan", "South Korea"
];

const POSITION_TEMPLATE: Position[] = [
  "GK", "GK", "GK",
  "CB", "CB", "CB", "CB",
  "LB", "LB",
  "RB", "RB",
  "CDM", "CDM",
  "CM", "CM", "CM",
  "CAM", "CAM",
  "LW", "LW",
  "RW", "RW",
  "ST", "ST", "ST",
];

const SECONDARY_BY_MAIN: Record<Position, Position[]> = {
  GK: ["GK", "GK", "CB"],
  LB: ["LM", "CB", "LW"] as unknown as Position[],
  RB: ["RM", "CB", "RW"] as unknown as Position[],
  CB: ["CDM", "RB", "LB"],
  CDM: ["CM", "CB", "CAM"],
  CM: ["CDM", "CAM", "LW"],
  CAM: ["CM", "ST", "RW"],
  LW: ["RW", "LM", "ST"] as unknown as Position[],
  RW: ["LW", "RM", "ST"] as unknown as Position[],
  ST: ["CAM", "LW", "RW"],
};

// Normalize secondary positions to allowed set
const ALLOWED: Position[] = ["GK", "LB", "RB", "CB", "CDM", "CM", "CAM", "LW", "RW", "ST"];
function normalizeSecondary(main: Position, rng: () => number): Position {
  const candidates = (SECONDARY_BY_MAIN[main] || [main]).filter((p) => ALLOWED.includes(p as Position)) as Position[];
  const filtered = candidates.filter((p) => p !== main);
  if (filtered.length === 0) {
    // fallback by position group
    const fallback: Record<Position, Position> = {
      GK: "CB", LB: "CB", RB: "CB", CB: "CDM", CDM: "CM", CM: "CAM", CAM: "CM", LW: "RW", RW: "LW", ST: "CAM",
    };
    return fallback[main];
  }
  return pick(rng, filtered);
}

type OvrTier = { min: number; max: number };

const OVR_TIERS: OvrTier[] = [
  { min: 83, max: 88 },
  { min: 79, max: 83 },
  { min: 79, max: 83 },
  { min: 75, max: 79 },
  { min: 75, max: 79 },
  { min: 75, max: 79 },
  { min: 75, max: 79 },
  { min: 71, max: 75 },
  { min: 71, max: 75 },
  { min: 71, max: 75 },
  { min: 71, max: 75 },
  { min: 71, max: 75 },
  { min: 71, max: 75 },
  { min: 66, max: 71 },
  { min: 66, max: 71 },
  { min: 66, max: 71 },
  { min: 66, max: 71 },
  { min: 66, max: 71 },
  { min: 66, max: 71 },
  { min: 61, max: 66 },
  { min: 61, max: 66 },
  { min: 61, max: 66 },
  { min: 61, max: 66 },
  { min: 56, max: 61 },
  { min: 56, max: 61 },
];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function attrFor(rng: () => number, ovr: number, bias: number): number {
  // attribute centered around ovr with some variance and a role bias
  const variance = int(rng, -8, 8);
  return clamp(ovr + bias + variance, 35, 99);
}

function buildAttributes(rng: () => number, main: Position, ovr: number) {
  if (main === "GK") {
    return {
      pace: attrFor(rng, ovr, -18),
      shooting: attrFor(rng, ovr, -28),
      passing: attrFor(rng, ovr, -8),
      dribbling: attrFor(rng, ovr, -16),
      defending: attrFor(rng, ovr, -10),
      physical: attrFor(rng, ovr, -2),
      goalkeeping: clamp(ovr + int(rng, -2, 4), 55, 95),
    };
  }

  const profiles: Record<Exclude<Position, "GK">, { pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number }> = {
    LB: { pace: 6, shooting: -2, passing: 2, dribbling: 2, defending: 4, physical: 1 },
    RB: { pace: 6, shooting: -2, passing: 2, dribbling: 2, defending: 4, physical: 1 },
    CB: { pace: -4, shooting: -10, passing: -1, dribbling: -6, defending: 8, physical: 7 },
    CDM: { pace: -1, shooting: -2, passing: 4, dribbling: 0, defending: 6, physical: 4 },
    CM: { pace: 0, shooting: 0, passing: 6, dribbling: 2, defending: 1, physical: 1 },
    CAM: { pace: 2, shooting: 4, passing: 7, dribbling: 6, defending: -8, physical: -2 },
    LW: { pace: 7, shooting: 4, passing: 2, dribbling: 7, defending: -10, physical: -2 },
    RW: { pace: 7, shooting: 4, passing: 2, dribbling: 7, defending: -10, physical: -2 },
    ST: { pace: 4, shooting: 8, passing: -1, dribbling: 3, defending: -12, physical: 3 },
  };

  const p = profiles[main];
  return {
    pace: attrFor(rng, ovr, p.pace),
    shooting: attrFor(rng, ovr, p.shooting),
    passing: attrFor(rng, ovr, p.passing),
    dribbling: attrFor(rng, ovr, p.dribbling),
    defending: attrFor(rng, ovr, p.defending),
    physical: attrFor(rng, ovr, p.physical),
    goalkeeping: clamp(int(rng, 5, 18), 5, 20),
  };
}



function generatePersonalityInline(rng: () => number, ctx: { ovr: number; age: number; potential: number }): GeneratedPersonality {
  const age = ctx.age;
  const ovr = ctx.ovr;
  const potentialGap = Math.max(0, ctx.potential - ctx.ovr);
  const r = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
  const clampN = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
  const ambition = clampN(r(25, 95) + (ovr >= 78 ? r(0, 8) : 0), 1, 99);
  const loyalty = clampN(r(20, 95) - (ambition > 80 ? r(0, 10) : 0), 1, 99);
  const professionalism = clampN(r(30, 95) + (age >= 28 ? r(0, 6) : 0), 1, 99);
  const wageDemand = clampN(r(20, 90) + (ovr >= 80 ? r(2, 12) : 0) + (ambition > 75 ? r(0, 6) : 0), 1, 99);
  const playingTimeDemand = clampN(r(25, 95) + (ovr >= 78 ? r(0, 10) : 0) - (age >= 33 ? r(0, 8) : 0), 1, 99);
  const developmentFocus = clampN(r(15, 95) + (age <= 23 ? r(10, 25) : 0) + (potentialGap >= 6 ? r(5, 15) : 0) - (age >= 30 ? r(5, 20) : 0), 1, 99);
  const competitiveDrive = clampN(r(20, 95) + (ambition > 70 ? r(0, 10) : 0), 1, 99);
  const roleAmbition = clampN(r(20, 95) + (ovr >= 80 ? r(0, 10) : 0), 1, 99);
  const contractSecurity = clampN(r(20, 95) + (age >= 30 ? r(5, 18) : 0) - (age <= 21 ? r(0, 10) : 0), 1, 99);
  const riskTolerance = clampN(r(15, 90) + (age <= 24 ? r(0, 12) : 0) - (age >= 31 ? r(0, 10) : 0), 1, 99);
  const signingBonusValue = clampN(r(15, 90) + (wageDemand < 40 ? r(0, 10) : 0), 1, 99);
  const negotiationPatience = clampN(r(20, 95) + (professionalism > 65 ? r(0, 8) : 0), 1, 99);
  return { ambition, loyalty, professionalism, wageDemand, playingTimeDemand, developmentFocus, competitiveDrive, roleAmbition, contractSecurity, riskTolerance, signingBonusValue, negotiationPatience };
}

type PlaystyleCandidate = { id: string; category: string; positions: 'OUTFIELD' | 'GK' | 'ANY' };
const PLAYSTYLE_CANDIDATES: PlaystyleCandidate[] = [
  { id: 'first_touch', category: 'Technical', positions: 'OUTFIELD' },
  { id: 'press_resistant', category: 'Technical', positions: 'OUTFIELD' },
  { id: 'tempo_controller', category: 'Passing', positions: 'OUTFIELD' },
  { id: 'incisive_passer', category: 'Passing', positions: 'OUTFIELD' },
  { id: 'switch_master', category: 'Passing', positions: 'OUTFIELD' },
  { id: 'dead_ball_specialist', category: 'Passing', positions: 'OUTFIELD' },
  { id: 'clinical_finisher', category: 'Shooting', positions: 'OUTFIELD' },
  { id: 'power_shot', category: 'Shooting', positions: 'OUTFIELD' },
  { id: 'finesse_shot', category: 'Shooting', positions: 'OUTFIELD' },
  { id: 'aerial_finisher', category: 'Shooting', positions: 'OUTFIELD' },
  { id: 'explosive_sprint', category: 'Pace', positions: 'OUTFIELD' },
  { id: 'channel_runner', category: 'Pace', positions: 'OUTFIELD' },
  { id: 'close_control', category: 'Dribbling', positions: 'OUTFIELD' },
  { id: 'flair_dribbler', category: 'Dribbling', positions: 'OUTFIELD' },
  { id: 'wing_progressor', category: 'Dribbling', positions: 'OUTFIELD' },
  { id: 'ball_winner', category: 'Defensive', positions: 'OUTFIELD' },
  { id: 'interceptor', category: 'Defensive', positions: 'OUTFIELD' },
  { id: 'aggressive_presser', category: 'Defensive', positions: 'OUTFIELD' },
  { id: 'last_line_defender', category: 'Defensive', positions: 'OUTFIELD' },
  { id: 'aerial_dominance', category: 'Defensive', positions: 'OUTFIELD' },
  { id: 'relentless_engine', category: 'Physical', positions: 'OUTFIELD' },
  { id: 'power_duelist', category: 'Physical', positions: 'OUTFIELD' },
  { id: 'injury_resistant', category: 'Physical', positions: 'ANY' },
  { id: 'shot_stopper', category: 'Goalkeeping', positions: 'GK' },
  { id: 'commanding_box', category: 'Goalkeeping', positions: 'GK' },
  { id: 'sweeper_keeper', category: 'Goalkeeping', positions: 'GK' },
  { id: 'distribution_keeper', category: 'Goalkeeping', positions: 'GK' },
  { id: 'penalty_specialist', category: 'Goalkeeping', positions: 'GK' },
];

function scorePlaystyleAffinity(p: PlaystyleCandidate, pl: { mainPosition: string; ovr: number; pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number; goalkeeping: number; age: number }): number {
  const isGk = pl.mainPosition === 'GK';
  if (p.positions === 'GK' && !isGk) return -999;
  if (p.positions === 'OUTFIELD' && isGk) return -999;
  let score = 0;
  const o = pl.ovr;
  switch (p.id) {
    case 'first_touch': score = pl.dribbling * 0.4 + pl.passing * 0.4 + pl.pace * 0.2; break;
    case 'press_resistant': score = pl.dribbling * 0.45 + pl.passing * 0.35 + pl.physical * 0.2; break;
    case 'tempo_controller': score = pl.passing * 0.7 + pl.dribbling * 0.2 + o * 0.1; break;
    case 'incisive_passer': score = pl.passing * 0.75 + pl.dribbling * 0.15 + o * 0.1; break;
    case 'switch_master': score = pl.passing * 0.8 + pl.physical * 0.1 + o * 0.1; break;
    case 'dead_ball_specialist': score = pl.passing * 0.45 + pl.shooting * 0.45 + o * 0.1; break;
    case 'clinical_finisher': score = pl.shooting * 0.75 + pl.dribbling * 0.15 + o * 0.1; break;
    case 'power_shot': score = pl.shooting * 0.7 + pl.physical * 0.2 + o * 0.1; break;
    case 'finesse_shot': score = pl.shooting * 0.55 + pl.dribbling * 0.25 + pl.passing * 0.2; break;
    case 'aerial_finisher': score = pl.physical * 0.45 + pl.shooting * 0.4 + o * 0.15; break;
    case 'explosive_sprint': score = pl.pace * 0.85 + pl.physical * 0.15; break;
    case 'channel_runner': score = pl.pace * 0.65 + pl.shooting * 0.2 + pl.physical * 0.15; break;
    case 'close_control': score = pl.dribbling * 0.8 + pl.pace * 0.2; break;
    case 'flair_dribbler': score = pl.dribbling * 0.85 + pl.pace * 0.15; break;
    case 'wing_progressor': score = pl.pace * 0.45 + pl.dribbling * 0.4 + pl.passing * 0.15; break;
    case 'ball_winner': score = pl.defending * 0.7 + pl.physical * 0.3; break;
    case 'interceptor': score = pl.defending * 0.65 + pl.passing * 0.2 + o * 0.15; break;
    case 'aggressive_presser': score = pl.physical * 0.4 + pl.pace * 0.3 + pl.defending * 0.3; break;
    case 'last_line_defender': score = pl.defending * 0.7 + pl.pace * 0.15 + pl.physical * 0.15; break;
    case 'aerial_dominance': score = pl.physical * 0.55 + pl.defending * 0.45; break;
    case 'relentless_engine': score = pl.physical * 0.7 + pl.pace * 0.2 + o * 0.1; break;
    case 'power_duelist': score = pl.physical * 0.8 + pl.defending * 0.2; break;
    case 'injury_resistant': score = pl.physical * 0.5 + o * 0.2 + (pl.age <= 28 ? 10 : 0); break;
    case 'shot_stopper': score = pl.goalkeeping * 0.85 + pl.physical * 0.15; break;
    case 'commanding_box': score = pl.goalkeeping * 0.6 + pl.physical * 0.4; break;
    case 'sweeper_keeper': score = pl.goalkeeping * 0.55 + pl.pace * 0.25 + pl.passing * 0.2; break;
    case 'distribution_keeper': score = pl.goalkeeping * 0.45 + pl.passing * 0.45 + o * 0.1; break;
    case 'penalty_specialist': score = pl.goalkeeping * 0.8 + o * 0.2; break;
    default: score = o;
  }
  const main = pl.mainPosition.toUpperCase();
  const defPos = ['LB','RB','CB','LWB','RWB','CDM'].includes(main);
  const midPos = ['CDM','CM','CAM','LM','RM'].includes(main);
  const attPos = ['LW','RW','ST','CF','CAM'].includes(main);
  if (p.category === 'Defensive' && defPos) score += 5;
  if (p.category === 'Passing' && midPos) score += 4;
  if (p.category === 'Shooting' && attPos) score += 5;
  return score;
}

function generatePlaystylesInline(rng: () => number, player: { mainPosition: string; ovr: number; age: number; pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number; goalkeeping: number }): string[] {
  const isGk = player.mainPosition === 'GK';
  const candidates = PLAYSTYLE_CANDIDATES.filter((p) => isGk ? p.positions === 'GK' || p.positions === 'ANY' : p.positions === 'OUTFIELD' || p.positions === 'ANY');
  const scored = candidates.map((p) => ({ p, score: scorePlaystyleAffinity(p, player) })).filter((x) => x.score > -100);
  for (const item of scored) item.score += rng() * 10;
  scored.sort((a, b) => b.score - a.score);
  const roll = rng();
  let count = 1;
  if (player.ovr < 62) count = roll < 0.35 ? 0 : roll < 0.85 ? 1 : 2;
  else if (player.ovr < 72) count = roll < 0.15 ? 0 : roll < 0.75 ? 1 : 2;
  else if (player.ovr < 80) count = roll < 0.08 ? 0 : roll < 0.55 ? 1 : roll < 0.92 ? 2 : 3;
  else if (player.ovr < 86) count = roll < 0.03 ? 0 : roll < 0.35 ? 1 : roll < 0.85 ? 2 : 3;
  else count = roll < 0.10 ? 1 : roll < 0.55 ? 2 : 3;
  if (player.age <= 19 && count > 2) count = 2;
  if (count <= 0) return [];
  const picked: string[] = [];
  const usedCategories = new Set<string>();
  const pool = scored.slice(0, Math.min(scored.length, isGk ? 6 : 12));
  for (const item of pool) {
    if (picked.length >= count) break;
    if (usedCategories.has(item.p.category) && picked.length < count - 1 && rng() < 0.7) continue;
    if (picked.includes(item.p.id)) continue;
    picked.push(item.p.id);
    usedCategories.add(item.p.category);
  }
  for (const item of pool) {
    if (picked.length >= count) break;
    if (!picked.includes(item.p.id)) picked.push(item.p.id);
  }
  return picked.slice(0, count);
}
export function generateSquadForClub(clubIdSeed: string, serverIndex: number, clubIndex: number): GeneratedPlayer[] {
  // Seed mixes server+club index but NOT names in a way that gives advantage; every club uses same rules.
  // The index values are just used to create distinct deterministic randomness per club.
  const rng = mulberry32(hashString(`squad-${clubIdSeed}-${serverIndex}-${clubIndex}`));

  // Build OVR list from fixed tiers (same structure for every club)
  const ovrs = OVR_TIERS.map((t) => int(rng, t.min, t.max));

  // Shuffle OVRs but keep position suitability in mind by assigning after shuffle.
  const shuffledOvrs = shuffle(rng, ovrs);

  // Create name pool unique within squad
  const usedNames = new Set<string>();
  const players: GeneratedPlayer[] = [];

  for (let i = 0; i < POSITION_TEMPLATE.length; i++) {
    const mainPosition = POSITION_TEMPLATE[i];
    const ovr = clamp(shuffledOvrs[i], 55, 95);

    // Ensure GKs don't get wildly low OVRs relative to others? They use same tiers, fine.
    let firstName = pick(rng, FIRST_NAMES);
    let lastName = pick(rng, LAST_NAMES);
    let safety = 0;
    while (usedNames.has(`${firstName}-${lastName}`) && safety < 200) {
      firstName = pick(rng, FIRST_NAMES);
      lastName = pick(rng, LAST_NAMES);
      safety++;
    }
    usedNames.add(`${firstName}-${lastName}`);

    const age = mainPosition === "GK" ? int(rng, 20, 35) : int(rng, 18, 34);
    const nationality = pick(rng, NATIONALITIES);
    const secondaryPosition = normalizeSecondary(mainPosition, rng);
    const attrs = buildAttributes(rng, mainPosition, ovr);
    const potential = Math.max(ovr, Math.min(99, Math.round(ovr + Math.max(0, 27 - age) * 1.2 + (ovr >= 85 ? 3 : ovr >= 78 ? 2 : ovr >= 72 ? 1 : 0))));
    const personality = generatePersonalityInline(rng, { ovr, age, potential });
    const playstyles = generatePlaystylesInline(rng, { mainPosition, ovr, age, pace: attrs.pace, shooting: attrs.shooting, passing: attrs.passing, dribbling: attrs.dribbling, defending: attrs.defending, physical: attrs.physical, goalkeeping: attrs.goalkeeping });

    players.push({
      firstName,
      lastName,
      age,
      nationality,
      ovr,
      mainPosition,
      secondaryPosition,
      ...attrs,
      sortOrder: i + 1,
      personality,
      playstyles,
    });
  }

  // Sort: GK first, then defenders, mids, attackers, but keep stable within groups by OVR desc
  const posOrder: Record<Position, number> = {
    GK: 0, LB: 1, CB: 2, RB: 3, CDM: 4, CM: 5, CAM: 6, LW: 7, RW: 8, ST: 9,
  };
  players.sort((a, b) => {
    const pa = posOrder[a.mainPosition] - posOrder[b.mainPosition];
    if (pa !== 0) return pa;
    return b.ovr - a.ovr;
  });
  players.forEach((p, idx) => { p.sortOrder = idx + 1; });

  return players;
}

export function squadAverage(players: GeneratedPlayer[]): number {
  const total = players.reduce((s, p) => s + p.ovr, 0);
  return Math.round((total / players.length) * 10) / 10;
}


const FREE_AGENT_POSITION_TEMPLATE: Position[] = [
  "GK","GK","GK","GK",
  "CB","CB","CB","CB","CB","CB",
  "LB","LB","LB","LB",
  "RB","RB","RB","RB",
  "CDM","CDM","CDM","CDM",
  "CM","CM","CM","CM","CM","CM",
  "CAM","CAM","CAM","CAM",
  "LW","LW","LW","LW","LW",
  "RW","RW","RW","RW","RW",
  "ST","ST","ST","ST","ST","ST","ST","ST",
];

const FREE_AGENT_OVR_TIERS: Array<{ min: number; max: number }> = [
  {min:50,max:55},{min:50,max:55},{min:51,max:55},{min:52,max:56},{min:53,max:57},
  {min:56,max:60},{min:56,max:60},{min:57,max:61},{min:58,max:62},{min:58,max:62},{min:59,max:63},{min:60,max:64},
  {min:61,max:65},{min:61,max:65},{min:62,max:66},{min:63,max:66},{min:63,max:67},{min:64,max:67},{min:64,max:68},{min:65,max:69},
  {min:66,max:70},{min:66,max:70},{min:67,max:70},{min:67,max:71},{min:68,max:72},{min:69,max:72},{min:69,max:73},{min:70,max:74},
  {min:71,max:75},{min:71,max:75},{min:72,max:75},{min:72,max:76},{min:73,max:76},{min:73,max:77},{min:74,max:78},{min:75,max:79},
  {min:76,max:80},{min:76,max:80},{min:77,max:80},{min:77,max:81},{min:78,max:81},{min:79,max:82},{min:80,max:83},
  {min:81,max:83},{min:81,max:83},{min:82,max:84},{min:82,max:84},{min:83,max:85},
  {min:84,max:85},{min:84,max:85},
];

function buildAttributesForPosition(rng: () => number, main: Position, ovr: number) {
  if (main === "GK") {
    return {
      pace: attrFor(rng, ovr, -18),
      shooting: attrFor(rng, ovr, -28),
      passing: attrFor(rng, ovr, -8),
      dribbling: attrFor(rng, ovr, -16),
      defending: attrFor(rng, ovr, -10),
      physical: attrFor(rng, ovr, -2),
      goalkeeping: clamp(ovr + int(rng, -2, 4), 45, 92),
    };
  }

  const profiles: Record<Exclude<Position, "GK">, { pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number }> = {
    LB: { pace: 6, shooting: -2, passing: 2, dribbling: 2, defending: 4, physical: 1 },
    RB: { pace: 6, shooting: -2, passing: 2, dribbling: 2, defending: 4, physical: 1 },
    CB: { pace: -4, shooting: -10, passing: -1, dribbling: -6, defending: 8, physical: 7 },
    CDM: { pace: -1, shooting: -2, passing: 4, dribbling: 0, defending: 6, physical: 4 },
    CM: { pace: 0, shooting: 0, passing: 6, dribbling: 2, defending: 1, physical: 1 },
    CAM: { pace: 2, shooting: 4, passing: 7, dribbling: 6, defending: -8, physical: -2 },
    LW: { pace: 7, shooting: 4, passing: 2, dribbling: 7, defending: -10, physical: -2 },
    RW: { pace: 7, shooting: 4, passing: 2, dribbling: 7, defending: -10, physical: -2 },
    ST: { pace: 4, shooting: 8, passing: -1, dribbling: 3, defending: -12, physical: 3 },
  };

  const p = profiles[main];
  return {
    pace: attrFor(rng, ovr, p.pace),
    shooting: attrFor(rng, ovr, p.shooting),
    passing: attrFor(rng, ovr, p.passing),
    dribbling: attrFor(rng, ovr, p.dribbling),
    defending: attrFor(rng, ovr, p.defending),
    physical: attrFor(rng, ovr, p.physical),
    goalkeeping: clamp(int(rng, 8, 22) + Math.floor(ovr * 0.05), 5, 35),
  };
}

function derivePotentialValue(ovr: number, age: number, rng: () => number): number {
  const ageBonus = Math.max(0, 27 - age) * (1.0 + rng() * 0.8);
  const variance = int(rng, -1, 4);
  const raw = Math.round(ovr + ageBonus + variance);
  return Math.max(ovr, Math.min(92, raw));
}



export interface GeneratedFreeAgent {
  firstName: string;
  lastName: string;
  age: number;
  nationality: string;
  ovr: number;
  potential: number;
  mainPosition: Position;
  secondaryPosition: string;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  goalkeeping: number;
  personality: GeneratedPersonality;
  playstyles: string[];
}
export function generateFreeAgentsForServer(serverName: string, serverIndex: number): GeneratedFreeAgent[] {
  const rng = mulberry32(hashString(`free-agents-v1-${serverName}-${serverIndex}`));
  const positions = shuffle(rng, [...FREE_AGENT_POSITION_TEMPLATE]);
  const tiers = shuffle(rng, [...FREE_AGENT_OVR_TIERS]);

  const agents: GeneratedFreeAgent[] = [];
  const usedNames = new Set<string>();

  for (let i = 0; i < 50; i++) {
    const mainPosition = positions[i % positions.length];
    const tier = tiers[i % tiers.length];
    const ovr = clamp(int(rng, tier.min, tier.max), 50, 85);

    // Age distribution: some young prospects, many prime, some veterans
    const ageRoll = rng();
    let age: number;
    if (ageRoll < 0.18) age = int(rng, 18, 21);
    else if (ageRoll < 0.45) age = int(rng, 22, 26);
    else if (ageRoll < 0.75) age = int(rng, 27, 31);
    else age = int(rng, 32, 36);

    let firstName = pick(rng, FIRST_NAMES);
    let lastName = pick(rng, LAST_NAMES);
    let key = `${firstName}-${lastName}-${mainPosition}`;
    let guard = 0;
    while (usedNames.has(key) && guard < 50) {
      firstName = pick(rng, FIRST_NAMES);
      lastName = pick(rng, LAST_NAMES);
      key = `${firstName}-${lastName}-${mainPosition}-${guard}`;
      guard++;
    }
    usedNames.add(key);

    const attrs = buildAttributesForPosition(rng, mainPosition, ovr);
    const potential = derivePotentialValue(ovr, age, rng);
    const personality = generatePersonalityInline(rng, { ovr, age, potential });
    const playstyles = generatePlaystylesInline(rng, { mainPosition, ovr, age, pace: attrs.pace, shooting: attrs.shooting, passing: attrs.passing, dribbling: attrs.dribbling, defending: attrs.defending, physical: attrs.physical, goalkeeping: attrs.goalkeeping });
    agents.push({
      firstName,
      lastName,
      age,
      nationality: pick(rng, NATIONALITIES),
      ovr,
      potential,
      mainPosition,
      secondaryPosition: normalizeSecondary(mainPosition, rng),
      pace: attrs.pace,
      shooting: attrs.shooting,
      passing: attrs.passing,
      dribbling: attrs.dribbling,
      defending: attrs.defending,
      physical: attrs.physical,
      goalkeeping: attrs.goalkeeping,
      personality,
      playstyles,
    });
  }

  return agents;
}
