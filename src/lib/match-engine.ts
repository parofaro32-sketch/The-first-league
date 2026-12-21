import { parsePlaystyles, playstyleMatchModifier } from './playstyles';

type SimPlayer = {
  id: string;
  ovr: number;
  age: number;
  mainPosition: string;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  goalkeeping: number;
  playstyles: string; // JSON
};

type SimLineupSlot = {
  playerId: string;
  slotType: 'STARTER' | 'BENCH';
  slotIndex: number;
  position: string;
};

type SimTeam = {
  clubId: string;
  name: string;
  formation: string;
  players: SimPlayer[];
  slots: SimLineupSlot[];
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

function groupFor(position: string): 'GK' | 'DEF' | 'MID' | 'ATT' {
  const p = position.toUpperCase();
  if (p === 'GK') return 'GK';
  if (['LB','RB','CB','LWB','RWB'].includes(p)) return 'DEF';
  if (['CDM','CM','CAM','LM','RM'].includes(p)) return 'MID';
  return 'ATT';
}

function baseActionRating(p: SimPlayer, action: 'finish'|'create'|'progress'|'defend'|'aerial'|'press'|'distribute'|'save'): number {
  switch (action) {
    case 'finish': return p.shooting * 0.55 + p.dribbling * 0.15 + p.pace * 0.1 + p.physical * 0.1 + p.ovr * 0.1;
    case 'create': return p.passing * 0.55 + p.dribbling * 0.2 + p.shooting * 0.1 + p.ovr * 0.15;
    case 'progress': return p.pace * 0.35 + p.dribbling * 0.35 + p.passing * 0.15 + p.physical * 0.1 + p.ovr * 0.05;
    case 'defend': return p.defending * 0.55 + p.physical * 0.2 + p.pace * 0.1 + p.passing * 0.05 + p.ovr * 0.1;
    case 'aerial': return p.physical * 0.45 + p.defending * 0.25 + p.shooting * 0.1 + p.ovr * 0.2;
    case 'press': return p.physical * 0.35 + p.pace * 0.25 + p.defending * 0.25 + p.ovr * 0.15;
    case 'distribute': return p.passing * 0.5 + p.goalkeeping * 0.35 + p.ovr * 0.15;
    case 'save': return p.goalkeeping * 0.75 + p.physical * 0.1 + p.pace * 0.05 + p.ovr * 0.1;
  }
}

function effective(p: SimPlayer, action: 'finish'|'create'|'progress'|'defend'|'aerial'|'press'|'distribute'|'save', fatigue: number, pressure: number): number {
  const base = baseActionRating(p, action);
  const styles = parsePlaystyles(p.playstyles);
  const mod = playstyleMatchModifier(styles, { action, positionGroup: groupFor(p.mainPosition), fatigue, pressure });
  // fatigue penalty (relentless engine already partly offsets in mod)
  const fatiguePenalty = fatigue > 0.75 ? (fatigue - 0.75) * 18 : fatigue > 0.55 ? (fatigue - 0.55) * 6 : 0;
  return base + mod - fatiguePenalty;
}

function avg(nums: number[]): number { return nums.length ? nums.reduce((a,b)=>a+b,0)/nums.length : 0; }

export type SimResult = {
  homeGoals: number;
  awayGoals: number;
  homeShots: number;
  awayShots: number;
  homeOnTarget: number;
  awayOnTarget: number;
  homePossession: number;
  awayPossession: number;
  events: Array<{ minute: number; type: 'goal' | 'chance' | 'save' | 'note'; club: 'home'|'away'; text: string }>;
};

function pickLineup(team: SimTeam): { starters: Array<SimPlayer & { slotPosition: string }>; gk: SimPlayer & { slotPosition: string } | null } {
  const byId = new Map(team.players.map(p => [p.id, p]));
  const starterSlots = team.slots.filter(s => s.slotType === 'STARTER').sort((a,b)=>a.slotIndex-b.slotIndex);
  const starters: Array<SimPlayer & { slotPosition: string }> = [];
  for (const s of starterSlots) {
    const p = byId.get(s.playerId);
    if (p) starters.push({ ...p, slotPosition: s.position });
  }
  // fallback: if no lineup saved, pick top 11 by OVR
  if (starters.length < 11) {
    const sorted = [...team.players].sort((a,b)=>b.ovr-a.ovr);
    const used = new Set(starters.map(p => p.id));
    for (const p of sorted) {
      if (starters.length >= 11) break;
      if (used.has(p.id)) continue;
      starters.push({ ...p, slotPosition: p.mainPosition });
      used.add(p.id);
    }
  }
  const gk = starters.find(p => p.slotPosition === 'GK' || p.mainPosition === 'GK') || null;
  return { starters: starters.slice(0,11), gk };
}

function teamStrength(team: SimTeam) {
  const { starters, gk } = pickLineup(team);
  const field = starters.filter(p => p !== gk);
  const defs = field.filter(p => groupFor(p.slotPosition) === 'DEF');
  const mids = field.filter(p => groupFor(p.slotPosition) === 'MID');
  const atts = field.filter(p => groupFor(p.slotPosition) === 'ATT');

  const fatigue = 0.25; // baseline; can be extended later
  const pressure = 0.5;
  const attack = avg(atts.map(p => (effective(p,'finish',fatigue,pressure) + effective(p,'progress',fatigue,pressure)) / 2)) || avg(field.map(p=>p.ovr));
  const creation = avg(mids.map(p => (effective(p,'create',fatigue,pressure) + effective(p,'progress',fatigue,pressure*0.8)) / 2)) || avg(field.map(p=>p.ovr));
  const defense = avg(defs.map(p => (effective(p,'defend',fatigue,pressure) + effective(p,'aerial',fatigue,pressure)) / 2)) || avg(field.map(p=>p.ovr));
  const pressing = avg(field.map(p => effective(p,'press',fatigue,pressure)));
  const gkSave = gk ? effective(gk,'save',0.1,pressure) : 55;
  const gkDist = gk ? effective(gk,'distribute',0.1,pressure) : 50;
  const avgOvr = avg(starters.map(p => p.ovr)) || 60;
  // small formation/tactics flavor
  const formationBonus = team.formation === '4-3-3' ? { att: 1.5, def: 0 } : team.formation === '4-2-3-1' ? { att: 0.5, def: 0.8 } : team.formation === '3-5-2' ? { att: 1, def: 0.2 } : team.formation === '5-3-2' ? { att: -0.5, def: 2 } : team.formation === '4-4-2' ? { att: 0.5, def: 0.5 } : { att: 0, def: 0 };

  return { attack: attack + formationBonus.att, creation, defense: defense + formationBonus.def, pressing, gkSave, gkDist, avgOvr, starters, gk, field };
}

export function simulateMatch(home: SimTeam, away: SimTeam, seedKey: string): SimResult {
  const rng = mulberry32(hashSeed(seedKey));
  const hs = teamStrength(home);
  const as = teamStrength(away);

  const homeControl = hs.creation * 0.45 + hs.pressing * 0.2 + hs.avgOvr * 0.35;
  const awayControl = as.creation * 0.45 + as.pressing * 0.2 + as.avgOvr * 0.35;
  const totalControl = homeControl + awayControl || 1;
  let homePoss = clamp(Math.round((homeControl / totalControl) * 100 + (rng() * 6 - 3)), 35, 65);
  let awayPoss = 100 - homePoss;

  function expectedGoals(att: typeof hs, def: typeof as, isHome: boolean) {
    const quality = (att.attack * 0.45 + att.creation * 0.35 + att.avgOvr * 0.2);
    const resistance = (def.defense * 0.45 + def.gkSave * 0.35 + def.pressing * 0.2);
    let xg = 0.9 + (quality - resistance) / 28;
    if (isHome) xg += 0.12;
    xg += (rng() - 0.5) * 0.25;
    return clamp(xg, 0.15, 4.2);
  }

  const homeXg = expectedGoals(hs, as, true);
  const awayXg = expectedGoals(as, hs, false);

  function sampleGoals(xg: number): number {
    // Poisson-ish by summing Bernoulli trials
    let goals = 0;
    const n = 7;
    const p = xg / n;
    for (let i = 0; i < n; i++) if (rng() < p) goals++;
    // rare extra
    if (rng() < Math.max(0, (xg - 2.8) * 0.08)) goals++;
    return clamp(goals, 0, 7);
  }

  let homeGoals = sampleGoals(homeXg);
  let awayGoals = sampleGoals(awayXg);

  // Ensure playstyle impact can tip close games: recompute a "decisive edge" from key playstyles.
  const homeStyleEdge = styleEdge(hs, as);
  const awayStyleEdge = styleEdge(as, hs);
  if (homeGoals === awayGoals && Math.abs(homeStyleEdge - awayStyleEdge) > 2.5) {
    if (homeStyleEdge > awayStyleEdge && rng() < 0.65) homeGoals++; else if (awayStyleEdge > homeStyleEdge && rng() < 0.65) awayGoals++;
  }

  const homeShots = clamp(Math.round(homeXg * 5 + 4 + rng() * 5), 3, 24);
  const awayShots = clamp(Math.round(awayXg * 5 + 4 + rng() * 5), 3, 24);
  const homeOnTarget = clamp(Math.round(homeGoals + homeShots * (0.32 + rng() * 0.18)), homeGoals, homeShots);
  const awayOnTarget = clamp(Math.round(awayGoals + awayShots * (0.32 + rng() * 0.18)), awayGoals, awayShots);

  const events: SimResult['events'] = [];
  function goalMinutes(count: number): number[] {
    const mins: number[] = [];
    for (let i = 0; i < count; i++) mins.push(3 + Math.floor(rng() * 89));
    return mins.sort((a,b)=>a-b);
  }
  for (const m of goalMinutes(homeGoals)) events.push({ minute: m, type: 'goal', club: 'home', text: `Goal for ${home.name}.` });
  for (const m of goalMinutes(awayGoals)) events.push({ minute: m, type: 'goal', club: 'away', text: `Goal for ${away.name}.` });
  events.sort((a,b)=>a.minute-b.minute || (a.club === 'home' ? -1 : 1));

  return { homeGoals, awayGoals, homeShots, awayShots, homeOnTarget, awayOnTarget, homePossession: homePoss, awayPossession: awayPoss, events };
}

function styleEdge(att: ReturnType<typeof teamStrength>, def: ReturnType<typeof teamStrength>): number {
  // Aggregate contextual playstyle edge in likely match actions.
  let edge = 0;
  for (const p of att.starters) {
    const styles = parsePlaystyles(p.playstyles);
    if (styles.length === 0) continue;
    const fatigue = 0.25;
    const pos = groupFor(p.slotPosition || p.mainPosition);
    if (pos === 'ATT') {
      edge += playstyleMatchModifier(styles, { action: 'finish', positionGroup: pos, fatigue, pressure: 0.55 }) * 0.35;
      edge += playstyleMatchModifier(styles, { action: 'progress', positionGroup: pos, fatigue, pressure: 0.5 }) * 0.2;
    } else if (pos === 'MID') {
      edge += playstyleMatchModifier(styles, { action: 'create', positionGroup: pos, fatigue, pressure: 0.5 }) * 0.35;
      edge += playstyleMatchModifier(styles, { action: 'press', positionGroup: pos, fatigue, pressure: 0.5 }) * 0.15;
    } else if (pos === 'DEF') {
      edge += playstyleMatchModifier(styles, { action: 'defend', positionGroup: pos, fatigue, pressure: 0.55 }) * 0.25;
      edge += playstyleMatchModifier(styles, { action: 'aerial', positionGroup: pos, fatigue, pressure: 0.55 }) * 0.1;
    } else if (pos === 'GK') {
      edge += playstyleMatchModifier(styles, { action: 'save', positionGroup: pos, fatigue: 0.1, pressure: 0.6 }) * 0.3;
    }
  }
  // defender/gk styles also reduce edge
  let resist = 0;
  for (const p of def.starters) {
    const styles = parsePlaystyles(p.playstyles);
    const pos = groupFor(p.slotPosition || p.mainPosition);
    if (pos === 'DEF') resist += playstyleMatchModifier(styles, { action: 'defend', positionGroup: pos, fatigue: 0.25, pressure: 0.55 }) * 0.2;
    if (pos === 'GK') resist += playstyleMatchModifier(styles, { action: 'save', positionGroup: pos, fatigue: 0.1, pressure: 0.6 }) * 0.25;
  }
  return edge - resist;
}
