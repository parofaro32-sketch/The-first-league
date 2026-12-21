export type PlaystyleCategory = 'Technical' | 'Passing' | 'Shooting' | 'Pace' | 'Dribbling' | 'Defensive' | 'Physical' | 'Goalkeeping';

export type PlaystyleDef = {
  id: string;
  name: string;
  category: PlaystyleCategory;
  positions: 'OUTFIELD' | 'GK' | 'ANY';
  description: string;
};

export const PLAYSTYLES: PlaystyleDef[] = [
  // Technical / Passing
  { id: 'first_touch', name: 'First Touch', category: 'Technical', positions: 'OUTFIELD', description: 'Controls difficult balls cleanly and settles possession quickly.' },
  { id: 'press_resistant', name: 'Press Resistant', category: 'Technical', positions: 'OUTFIELD', description: 'Keeps the ball under pressure and escapes tight spaces.' },
  { id: 'tempo_controller', name: 'Tempo Controller', category: 'Passing', positions: 'OUTFIELD', description: 'Dictates rhythm and chooses safe or progressive options well.' },
  { id: 'incisive_passer', name: 'Incisive Passer', category: 'Passing', positions: 'OUTFIELD', description: 'Finds penetrating passes through lines.' },
  { id: 'switch_master', name: 'Switch Master', category: 'Passing', positions: 'OUTFIELD', description: 'Accurate long switches to change the point of attack.' },
  { id: 'dead_ball_specialist', name: 'Dead-Ball Specialist', category: 'Passing', positions: 'OUTFIELD', description: 'Dangerous on free kicks and corners.' },
  // Shooting
  { id: 'clinical_finisher', name: 'Clinical Finisher', category: 'Shooting', positions: 'OUTFIELD', description: 'Converts high-quality chances with composure.' },
  { id: 'power_shot', name: 'Power Shot', category: 'Shooting', positions: 'OUTFIELD', description: 'Strikes the ball with exceptional power from range.' },
  { id: 'finesse_shot', name: 'Finesse Shot', category: 'Shooting', positions: 'OUTFIELD', description: 'Curled and placed finishes in tight windows.' },
  { id: 'aerial_finisher', name: 'Aerial Finisher', category: 'Shooting', positions: 'OUTFIELD', description: 'Attacks crosses and wins headed scoring chances.' },
  // Pace / Dribbling
  { id: 'explosive_sprint', name: 'Explosive Sprint', category: 'Pace', positions: 'OUTFIELD', description: 'Rapid acceleration over short distances.' },
  { id: 'channel_runner', name: 'Channel Runner', category: 'Pace', positions: 'OUTFIELD', description: 'Times runs behind the defense and stretches lines.' },
  { id: 'close_control', name: 'Close Control', category: 'Dribbling', positions: 'OUTFIELD', description: 'Keeps the ball tight while dribbling at speed.' },
  { id: 'flair_dribbler', name: 'Flair Dribbler', category: 'Dribbling', positions: 'OUTFIELD', description: 'Beats defenders with creativity and agility.' },
  { id: 'wing_progressor', name: 'Wing Progressor', category: 'Dribbling', positions: 'OUTFIELD', description: 'Carries the ball up the flank and creates width.' },
  // Defensive
  { id: 'ball_winner', name: 'Ball Winner', category: 'Defensive', positions: 'OUTFIELD', description: 'Times tackles and regains possession cleanly.' },
  { id: 'interceptor', name: 'Interceptor', category: 'Defensive', positions: 'OUTFIELD', description: 'Reads passing lanes and cuts out danger.' },
  { id: 'aggressive_presser', name: 'Aggressive Presser', category: 'Defensive', positions: 'OUTFIELD', description: 'Closes down opponents quickly and forces mistakes.' },
  { id: 'last_line_defender', name: 'Last-Line Defender', category: 'Defensive', positions: 'OUTFIELD', description: 'Strong in recovery and emergency defending.' },
  { id: 'aerial_dominance', name: 'Aerial Dominance', category: 'Defensive', positions: 'OUTFIELD', description: 'Wins defensive headers and clears danger.' },
  // Physical
  { id: 'relentless_engine', name: 'Relentless Engine', category: 'Physical', positions: 'OUTFIELD', description: 'High stamina and work rate across the match.' },
  { id: 'power_duelist', name: 'Power Duelist', category: 'Physical', positions: 'OUTFIELD', description: 'Wins physical battles and shields the ball.' },
  { id: 'injury_resistant', name: 'Injury Resistant', category: 'Physical', positions: 'ANY', description: 'More resilient body profile (flavor/availability signal).' },
  // Goalkeeping
  { id: 'shot_stopper', name: 'Shot Stopper', category: 'Goalkeeping', positions: 'GK', description: 'Excellent reflex saves in one-on-one and close-range shots.' },
  { id: 'commanding_box', name: 'Commanding Box', category: 'Goalkeeping', positions: 'GK', description: 'Claims crosses and dominates aerial situations.' },
  { id: 'sweeper_keeper', name: 'Sweeper Keeper', category: 'Goalkeeping', positions: 'GK', description: 'Reads danger early and supports the defensive line.' },
  { id: 'distribution_keeper', name: 'Distribution Keeper', category: 'Goalkeeping', positions: 'GK', description: 'Accurate throws and kicks to launch play.' },
  { id: 'penalty_specialist', name: 'Penalty Specialist', category: 'Goalkeeping', positions: 'GK', description: 'Strong penalty reading and reactions.' },
];

export const PLAYSTYLE_BY_ID = new Map(PLAYSTYLES.map((p) => [p.id, p]));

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
function pick<T>(rng: () => number, arr: T[]): T { return arr[Math.floor(rng() * arr.length)]; }

export type PlayerLikeForPlaystyle = {
  id?: string;
  mainPosition: string;
  secondaryPosition?: string;
  ovr: number;
  age: number;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  goalkeeping: number;
};

function scoreAffinity(p: PlaystyleDef, pl: PlayerLikeForPlaystyle): number {
  const isGk = pl.mainPosition === 'GK';
  if (p.positions === 'GK' && !isGk) return -999;
  if (p.positions === 'OUTFIELD' && isGk) return -999;

  let s = 0;
  const o = pl.ovr;
  switch (p.id) {
    case 'first_touch': s = pl.dribbling * 0.4 + pl.passing * 0.4 + pl.pace * 0.2; break;
    case 'press_resistant': s = pl.dribbling * 0.45 + pl.passing * 0.35 + pl.physical * 0.2; break;
    case 'tempo_controller': s = pl.passing * 0.7 + pl.dribbling * 0.2 + o * 0.1; break;
    case 'incisive_passer': s = pl.passing * 0.75 + pl.dribbling * 0.15 + o * 0.1; break;
    case 'switch_master': s = pl.passing * 0.8 + pl.physical * 0.1 + o * 0.1; break;
    case 'dead_ball_specialist': s = pl.passing * 0.45 + pl.shooting * 0.45 + o * 0.1; break;
    case 'clinical_finisher': s = pl.shooting * 0.75 + pl.dribbling * 0.15 + o * 0.1; break;
    case 'power_shot': s = pl.shooting * 0.7 + pl.physical * 0.2 + o * 0.1; break;
    case 'finesse_shot': s = pl.shooting * 0.55 + pl.dribbling * 0.25 + pl.passing * 0.2; break;
    case 'aerial_finisher': s = pl.physical * 0.45 + pl.shooting * 0.4 + o * 0.15; break;
    case 'explosive_sprint': s = pl.pace * 0.85 + pl.physical * 0.15; break;
    case 'channel_runner': s = pl.pace * 0.65 + pl.shooting * 0.2 + pl.physical * 0.15; break;
    case 'close_control': s = pl.dribbling * 0.8 + pl.pace * 0.2; break;
    case 'flair_dribbler': s = pl.dribbling * 0.85 + pl.pace * 0.15; break;
    case 'wing_progressor': s = pl.pace * 0.45 + pl.dribbling * 0.4 + pl.passing * 0.15; break;
    case 'ball_winner': s = pl.defending * 0.7 + pl.physical * 0.3; break;
    case 'interceptor': s = pl.defending * 0.65 + pl.passing * 0.2 + o * 0.15; break;
    case 'aggressive_presser': s = pl.physical * 0.4 + pl.pace * 0.3 + pl.defending * 0.3; break;
    case 'last_line_defender': s = pl.defending * 0.7 + pl.pace * 0.15 + pl.physical * 0.15; break;
    case 'aerial_dominance': s = pl.physical * 0.55 + pl.defending * 0.45; break;
    case 'relentless_engine': s = pl.physical * 0.7 + pl.pace * 0.2 + o * 0.1; break;
    case 'power_duelist': s = pl.physical * 0.8 + pl.defending * 0.2; break;
    case 'injury_resistant': s = pl.physical * 0.5 + o * 0.2 + (pl.age <= 28 ? 10 : 0); break;
    case 'shot_stopper': s = pl.goalkeeping * 0.85 + pl.physical * 0.15; break;
    case 'commanding_box': s = pl.goalkeeping * 0.6 + pl.physical * 0.4; break;
    case 'sweeper_keeper': s = pl.goalkeeping * 0.55 + pl.pace * 0.25 + pl.passing * 0.2; break;
    case 'distribution_keeper': s = pl.goalkeeping * 0.45 + pl.passing * 0.45 + o * 0.1; break;
    case 'penalty_specialist': s = pl.goalkeeping * 0.8 + o * 0.2; break;
    default: s = o;
  }

  // Small role bias
  const main = pl.mainPosition.toUpperCase();
  const defPos = ['LB','RB','CB','LWB','RWB','CDM'].includes(main);
  const midPos = ['CDM','CM','CAM','LM','RM'].includes(main);
  const attPos = ['LW','RW','ST','CF','CAM'].includes(main);
  if (p.category === 'Defensive' && defPos) s += 5;
  if (p.category === 'Passing' && midPos) s += 4;
  if (p.category === 'Shooting' && attPos) s += 5;
  if (p.category === 'Pace' && (attPos || main === 'LB' || main === 'RB')) s += 3;
  if (p.id === 'aerial_finisher' && main === 'ST') s += 4;

  return s;
}

export function generatePlaystylesForPlayer(player: PlayerLikeForPlaystyle, seedKey: string): string[] {
  const rng = mulberry32(hashSeed(seedKey));
  const isGk = player.mainPosition === 'GK';
  const candidates = PLAYSTYLES.filter((p) => isGk ? p.positions === 'GK' || p.positions === 'ANY' : p.positions === 'OUTFIELD' || p.positions === 'ANY');

  const scored = candidates.map((p) => ({ p, score: scoreAffinity(p, player) }))
    .filter((x) => x.score > -100)
    .sort((a, b) => b.score - a.score);

  // Determine count: some none, most 1-2, exceptional few 3
  const roll = rng();
  let count = 1;
  if (player.ovr < 62) {
    count = roll < 0.35 ? 0 : roll < 0.85 ? 1 : 2;
  } else if (player.ovr < 72) {
    count = roll < 0.15 ? 0 : roll < 0.75 ? 1 : 2;
  } else if (player.ovr < 80) {
    count = roll < 0.08 ? 0 : roll < 0.55 ? 1 : roll < 0.92 ? 2 : 3;
  } else if (player.ovr < 86) {
    count = roll < 0.03 ? 0 : roll < 0.35 ? 1 : roll < 0.85 ? 2 : 3;
  } else {
    count = roll < 0.10 ? 1 : roll < 0.55 ? 2 : 3;
  }
  // Young prospects slightly more likely to have 0-1
  if (player.age <= 19 && count > 2) count = 2;
  if (count === 0) return [];

  const picked: string[] = [];
  const usedCategories = new Set<string>();

  // weighted pick from top pool
  const pool = scored.slice(0, Math.min(scored.length, isGk ? 6 : 12));
  // Shuffle top pool slightly by weighted random
  for (let i = 0; i < pool.length; i++) {
    pool[i].score = pool[i].score + rng() * 10;
  }
  pool.sort((a, b) => b.score - a.score);

  for (const item of pool) {
    if (picked.length >= count) break;
    // limit stacking by category
    if (usedCategories.has(item.p.category) && picked.length < count - 1 && rng() < 0.7) continue;
    // avoid redundant duplicates
    if (picked.includes(item.p.id)) continue;
    picked.push(item.p.id);
    usedCategories.add(item.p.category);
  }

  // Fill if category constraint blocked
  for (const item of pool) {
    if (picked.length >= count) break;
    if (!picked.includes(item.p.id)) picked.push(item.p.id);
  }

  return picked.slice(0, count);
}

export function parsePlaystyles(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    if (Array.isArray(v)) return v.filter((x) => typeof x === 'string' && PLAYSTYLE_BY_ID.has(x));
    return [];
  } catch {
    return [];
  }
}

export function playstyleDisplayName(id: string): string {
  return PLAYSTYLE_BY_ID.get(id)?.name ?? id;
}

export type MatchContext = {
  action: 'finish' | 'create' | 'progress' | 'defend' | 'aerial' | 'press' | 'distribute' | 'save';
  positionGroup: 'GK' | 'DEF' | 'MID' | 'ATT';
  fatigue: number; // 0..1
  pressure: number; // 0..1
};

export function playstyleMatchModifier(playstyleIds: string[], ctx: MatchContext): number {
  // Returns a small bounded modifier (roughly -2..+6) to be added to effective rating in context.
  let mod = 0;
  const has = (id: string) => playstyleIds.includes(id);
  const tired = ctx.fatigue > 0.65;
  const veryTired = ctx.fatigue > 0.82;

  if (ctx.action === 'finish') {
    if (has('clinical_finisher')) mod += 4;
    if (has('finesse_shot')) mod += 3;
    if (has('power_shot')) mod += 2.5;
    if (has('aerial_finisher') && ctx.pressure < 0.8) mod += 3;
    if (has('first_touch')) mod += 1;
  }
  if (ctx.action === 'create') {
    if (has('incisive_passer')) mod += 4;
    if (has('tempo_controller')) mod += 2.5;
    if (has('switch_master')) mod += 2;
    if (has('dead_ball_specialist')) mod += 2;
    if (has('press_resistant')) mod += 1.5;
    if (has('close_control')) mod += 1;
  }
  if (ctx.action === 'progress') {
    if (has('explosive_sprint')) mod += 3.5;
    if (has('channel_runner')) mod += 3;
    if (has('close_control')) mod += 2.5;
    if (has('flair_dribbler')) mod += 2.5;
    if (has('wing_progressor')) mod += 2.5;
    if (has('press_resistant')) mod += 1.5;
  }
  if (ctx.action === 'defend') {
    if (has('ball_winner')) mod += 4;
    if (has('interceptor')) mod += 3.5;
    if (has('last_line_defender')) mod += 3;
    if (has('aggressive_presser')) mod += 2.5;
    if (has('aerial_dominance')) mod += 2.5;
    if (has('power_duelist')) mod += 2;
  }
  if (ctx.action === 'aerial') {
    if (has('aerial_dominance')) mod += 4;
    if (has('aerial_finisher')) mod += 3;
    if (has('power_duelist')) mod += 2;
    if (has('commanding_box')) mod += 3;
  }
  if (ctx.action === 'press') {
    if (has('aggressive_presser')) mod += 4;
    if (has('relentless_engine') && !veryTired) mod += 2.5;
    if (has('ball_winner')) mod += 2;
  }
  if (ctx.action === 'distribute') {
    if (has('distribution_keeper')) mod += 4;
    if (has('switch_master')) mod += 2;
    if (has('tempo_controller')) mod += 1.5;
  }
  if (ctx.action === 'save') {
    if (has('shot_stopper')) mod += 4.5;
    if (has('penalty_specialist')) mod += 2;
    if (has('commanding_box')) mod += 1.5;
    if (has('sweeper_keeper')) mod += 1;
  }

  // Fatigue interaction
  if (tired && has('relentless_engine')) mod += 1.5;
  if (veryTired && !has('relentless_engine')) mod -= 1.5;
  if (veryTired && has('relentless_engine')) mod -= 0.5;

  // Diminishing returns / stacking cap
  const max = ctx.action === 'save' ? 6 : 7;
  return clamp(mod, -3, max);
}
