import { parsePlaystyles, playstyleMatchModifier } from './playstyles';
import { parseTacticsJson, tacticsEffectScore, type TacticsConfig } from './tactics';

type SimPlayer = {
  id: string;
  name: string;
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
  tacticsJson?: string | null;
  players: SimPlayer[];
  slots: SimLineupSlot[];
};

export type MatchEventType = 'kickoff' | 'goal' | 'shot' | 'save' | 'miss' | 'chance' | 'yellow_card' | 'substitution' | 'half_time' | 'full_time' | 'injury' | 'tactic_change' | 'note';

export type MatchEvent = {
  minute: number;
  type: MatchEventType;
  club: 'home' | 'away' | 'neutral';
  teamName?: string;
  playerName?: string;
  secondaryPlayerName?: string;
  text: string;
  scoreAfter?: { home: number; away: number };
  tag?: string;
};

export type MatchReport = {
  version: 1;
  homeClubId: string;
  awayClubId: string;
  homeName: string;
  awayName: string;
  homeGoals: number;
  awayGoals: number;
  homeShots: number;
  awayShots: number;
  homeOnTarget: number;
  awayOnTarget: number;
  homePossession: number;
  awayPossession: number;
  currentMinute: number;
  status: 'LIVE' | 'PLAYED';
  events: MatchEvent[];
  keyStats: {
    homeXg: number;
    awayXg: number;
    homeCorners: number;
    awayCorners: number;
    homeFouls: number;
    awayFouls: number;
    homeYellowCards: number;
    awayYellowCards: number;
  };
  summary: string;
  manOfMatch?: { name: string; clubName: string; reason: string } | null;
};

export type LiveState = {
  version: 1;
  minute: number;
  homeGoals: number;
  awayGoals: number;
  homeShots: number;
  awayShots: number;
  homeOnTarget: number;
  awayOnTarget: number;
  homePossessionTicks: number;
  awayPossessionTicks: number;
  homeXg: number;
  awayXg: number;
  homeCorners: number;
  awayCorners: number;
  homeFouls: number;
  awayFouls: number;
  homeYellowCards: number;
  awayYellowCards: number;
  momentum: number; // -1 away .. +1 home
  seed: number;
  events: MatchEvent[];
  finished: boolean;
  playerImpact: Record<string, { name: string; club: 'home' | 'away'; goals: number; shots: number; saves: number; defActions: number }>;
  lastHomeTacticsHash?: string;
  lastAwayTacticsHash?: string;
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
  if (['LB', 'RB', 'CB', 'LWB', 'RWB'].includes(p)) return 'DEF';
  if (['CDM', 'CM', 'CAM', 'LM', 'RM'].includes(p)) return 'MID';
  return 'ATT';
}

function baseActionRating(p: SimPlayer, action: 'finish' | 'create' | 'progress' | 'defend' | 'aerial' | 'press' | 'distribute' | 'save'): number {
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

function effective(p: SimPlayer, action: 'finish' | 'create' | 'progress' | 'defend' | 'aerial' | 'press' | 'distribute' | 'save', fatigue: number, pressure: number): number {
  const base = baseActionRating(p, action);
  const styles = parsePlaystyles(p.playstyles);
  const mod = playstyleMatchModifier(styles, { action, positionGroup: groupFor(p.mainPosition), fatigue, pressure });
  const fatiguePenalty = fatigue > 0.75 ? (fatigue - 0.75) * 18 : fatigue > 0.55 ? (fatigue - 0.55) * 6 : 0;
  return base + mod - fatiguePenalty;
}

function avg(nums: number[]): number { return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0; }
function pickOne<T>(rng: () => number, arr: T[]): T { return arr[Math.floor(rng() * arr.length)]; }

function pickLineup(team: SimTeam): { starters: Array<SimPlayer & { slotPosition: string }>; gk: SimPlayer & { slotPosition: string } | null; field: Array<SimPlayer & { slotPosition: string }> } {
  const byId = new Map(team.players.map(p => [p.id, p]));
  const starterSlots = team.slots.filter(s => s.slotType === 'STARTER').sort((a, b) => a.slotIndex - b.slotIndex);
  const starters: Array<SimPlayer & { slotPosition: string }> = [];
  for (const s of starterSlots) {
    const p = byId.get(s.playerId);
    if (p) starters.push({ ...p, slotPosition: s.position });
  }
  if (starters.length < 11) {
    const sorted = [...team.players].sort((a, b) => b.ovr - a.ovr);
    const used = new Set(starters.map(p => p.id));
    for (const p of sorted) {
      if (starters.length >= 11) break;
      if (used.has(p.id)) continue;
      starters.push({ ...p, slotPosition: p.mainPosition });
      used.add(p.id);
    }
  }
  const eleven = starters.slice(0, 11);
  const gk = eleven.find(p => p.slotPosition === 'GK' || p.mainPosition === 'GK') || null;
  const field = eleven.filter(p => p !== gk);
  return { starters: eleven, gk, field };
}

function tacticsHash(raw?: string | null) { return raw || '{}'; }

function tacticsMods(raw?: string | null) {
  const cfg: TacticsConfig = parseTacticsJson(raw);
  const fx = tacticsEffectScore(cfg);
  // map abstract effects into simulation knobs
  const attack = (fx.attack || 0) + (fx.crossing || 0) * 0.3 + (fx.shooting || 0) * 0.4 + (fx.direct || 0) * 0.2;
  const defense = (fx.defense || 0) - (fx.risk || 0) * 0.3;
  const control = (fx.control || 0) - (fx.direct || 0) * 0.4;
  const press = (fx.press || 0);
  const transition = (fx.transition || 0);
  const tempo = (fx.tempo || 0);
  const width = (fx.width || 0);
  const setPiece = (fx.set_piece || 0);
  const cards = (fx.cards || 0);
  const staminaDrain = (fx.stamina || 0) * -1 + Math.max(0, press) * 0.15;
  return { cfg, fx, attack, defense, control, press, transition, tempo, width, setPiece, cards, staminaDrain };
}

function teamProfile(team: SimTeam, minute: number, tacticsRaw?: string | null) {
  const { starters, gk, field } = pickLineup(team);
  const fatigue = clamp(0.18 + (minute / 100) * 0.62, 0.1, 0.9);
  const pressure = 0.5;
  const defs = field.filter(p => groupFor(p.slotPosition) === 'DEF');
  const mids = field.filter(p => groupFor(p.slotPosition) === 'MID');
  const atts = field.filter(p => groupFor(p.slotPosition) === 'ATT');

  const attack = avg(atts.map(p => (effective(p, 'finish', fatigue, pressure) + effective(p, 'progress', fatigue, pressure)) / 2)) || avg(field.map(p => p.ovr)) || 60;
  const creation = avg(mids.map(p => (effective(p, 'create', fatigue, pressure) + effective(p, 'progress', fatigue, pressure * 0.8)) / 2)) || avg(field.map(p => p.ovr)) || 60;
  const defense = avg(defs.map(p => (effective(p, 'defend', fatigue, pressure) + effective(p, 'aerial', fatigue, pressure)) / 2)) || avg(field.map(p => p.ovr)) || 60;
  const pressing = avg(field.map(p => effective(p, 'press', fatigue, pressure))) || 60;
  const gkSave = gk ? effective(gk, 'save', Math.max(0.08, fatigue - 0.1), pressure) : 55;
  const gkDist = gk ? effective(gk, 'distribute', Math.max(0.08, fatigue - 0.1), pressure) : 50;
  const avgOvr = avg(starters.map(p => p.ovr)) || 60;

  const formationBonus = team.formation === '4-3-3' ? { att: 1.5, def: 0 } : team.formation === '4-2-3-1' ? { att: 0.5, def: 0.8 } : team.formation === '3-5-2' ? { att: 1, def: 0.2 } : team.formation === '5-3-2' ? { att: -0.5, def: 2 } : team.formation === '4-4-2' ? { att: 0.5, def: 0.5 } : team.formation === '3-4-3' ? { att: 1.8, def: -0.3 } : team.formation === '4-5-1' ? { att: -0.5, def: 1.2 } : { att: 0, def: 0 };
  const t = tacticsMods(tacticsRaw ?? team.tacticsJson ?? '{}');

  const attackRating = attack + formationBonus.att + t.attack * 1.2 + t.transition * 0.4 + t.tempo * 0.2;
  const defenseRating = defense + formationBonus.def + t.defense * 1.2 - Math.max(0, t.attack) * 0.2;
  const controlRating = creation + t.control * 1.3 + t.width * 0.1 - Math.max(0, t.tempo) * 0.1;
  const pressRating = pressing + t.press * 1.4 + t.tempo * 0.2;
  const transitionRating = attack * 0.35 + pressing * 0.25 + t.transition * 2.2 + t.tempo * 0.4;
  const setPieceRating = avg(starters.map(p => (p.physical * 0.5 + p.shooting * 0.2 + p.defending * 0.2 + p.ovr * 0.1))) + t.setPiece * 2.2;
  return { starters, gk, field, defs, mids, atts, fatigue, attackRating, defenseRating, controlRating, pressRating, transitionRating, setPieceRating, gkSave, gkDist, avgOvr, tactics: t };
}

function playerForAction(rng: () => number, profile: ReturnType<typeof teamProfile>, action: 'finish' | 'create' | 'progress' | 'defend' | 'save' | 'press') : SimPlayer & { slotPosition: string } {
  const pool = action === 'save' ? (profile.gk ? [profile.gk] : profile.starters)
    : action === 'finish' ? (profile.atts.length ? [...profile.atts, ...profile.mids] : profile.field)
    : action === 'create' ? (profile.mids.length ? [...profile.mids, ...profile.atts] : profile.field)
    : action === 'progress' ? ([...profile.mids, ...profile.atts, ...profile.defs].length ? [...profile.mids, ...profile.atts, ...profile.defs] : profile.field)
    : action === 'defend' ? (profile.defs.length ? [...profile.defs, ...profile.mids] : profile.field)
    : (profile.field.length ? profile.field : profile.starters);
  const scored = pool.map((p) => {
    const actionName = action === 'save' ? 'save' : action === 'finish' ? 'finish' : action === 'create' ? 'create' : action === 'progress' ? 'progress' : action === 'defend' ? 'defend' : 'press';
    const w = Math.max(1, effective(p, actionName as any, profile.fatigue, 0.5));
    return { p, w };
  });
  const total = scored.reduce((s, x) => s + x.w, 0) || 1;
  let r = rng() * total;
  for (const item of scored) { r -= item.w; if (r <= 0) return item.p; }
  return scored[scored.length - 1].p;
}

function nameOf(p: SimPlayer | null | undefined) { return p ? `${p.name}` : 'A player'; }

function buildCommentary(evt: Omit<MatchEvent, 'text'> & { text?: string }, rng: () => number): string {
  if (evt.text) return evt.text;
  const m = `${evt.minute}'`;
  const team = evt.teamName || 'The team';
  const p = evt.playerName || 'a player';
  const s = evt.secondaryPlayerName;
  switch (evt.type) {
    case 'kickoff': return `${m} Kick-off. ${team} get us underway.`;
    case 'half_time': return `${m} Half-time. ${team}.`;
    case 'full_time': return `${m} Full-time. ${team}.`;
    case 'goal': {
      const variants = [
        `${m} GOAL! ${p} scores for ${team}${s ? ` after an assist from ${s}` : ''}.`,
        `${m} Goal for ${team}! ${p} finds the net${s ? `, set up by ${s}` : ''}.`,
        `${m} ${p} scores! A ${evt.tag === 'counter' ? 'clinical counter-attack' : evt.tag === 'set_piece' ? 'well-worked set piece' : evt.tag === 'press' ? 'high-press turnover' : 'quality move'} pays off for ${team}.`,
      ];
      return pickOne(rng, variants);
    }
    case 'save': return pickOne(rng, [
      `${m} Big save by ${p}! ${team} survive the danger.`,
      `${m} ${p} gets down well to make an important save for ${team}.`,
    ]);
    case 'miss': return pickOne(rng, [
      `${m} ${p} goes close for ${team}, but the effort misses.`,
      `${m} Chance for ${team}. ${p} can't keep the shot on target.`,
    ]);
    case 'shot': return pickOne(rng, [
      `${m} ${p} takes a shot for ${team}${s ? `, created by ${s}` : ''}.`,
      `${m} ${team} work an opening and ${p} gets a shot away.`,
    ]);
    case 'chance': return pickOne(rng, [
      `${m} ${team} build a promising move${p ? ` through ${p}` : ''}.`,
      `${m} Dangerous spell for ${team}${evt.tag === 'counter' ? ' on the counter' : evt.tag === 'wide' ? ' down the flank' : ''}.`,
    ]);
    case 'yellow_card': return `${m} Yellow card for ${p} (${team}) after a heavy challenge.`;
    case 'injury': return `${m} ${p} (${team}) is down after a knock but looks able to continue.`;
    case 'tactic_change': return `${m} Tactical adjustment for ${team}: ${evt.tag || 'new instructions applied'}.`;
    default: return `${m} ${team}: ${p}.`;
  }
}

function makeEvent(base: Omit<MatchEvent, 'text'> & { text?: string }, rng: () => number): MatchEvent {
  return { ...base, text: buildCommentary(base, rng) };
}

export function createLiveState(seedKey: string): LiveState {
  return {
    version: 1,
    minute: 0,
    homeGoals: 0,
    awayGoals: 0,
    homeShots: 0,
    awayShots: 0,
    homeOnTarget: 0,
    awayOnTarget: 0,
    homePossessionTicks: 0,
    awayPossessionTicks: 0,
    homeXg: 0,
    awayXg: 0,
    homeCorners: 0,
    awayCorners: 0,
    homeFouls: 0,
    awayFouls: 0,
    homeYellowCards: 0,
    awayYellowCards: 0,
    momentum: 0,
    seed: hashSeed(seedKey),
    events: [],
    finished: false,
    playerImpact: {},
  };
}

function ensureImpact(state: LiveState, player: SimPlayer, club: 'home' | 'away') {
  if (!state.playerImpact[player.id]) state.playerImpact[player.id] = { name: player.name, club, goals: 0, shots: 0, saves: 0, defActions: 0 };
  return state.playerImpact[player.id];
}

export function advanceLiveMatch(
  state: LiveState,
  home: SimTeam,
  away: SimTeam,
  targetMinute: number,
  seedKey: string,
): LiveState {
  const s: LiveState = JSON.parse(JSON.stringify(state));
  if (s.finished || s.minute >= 90) {
    s.finished = true;
    s.minute = 90;
    return s;
  }
  const target = clamp(Math.floor(targetMinute), s.minute + 1, 90);
  const rng = mulberry32(hashSeed(`${seedKey}:tick:${s.minute}:${target}:${s.seed}`));

  if (s.minute === 0 && s.events.length === 0) {
    s.events.push(makeEvent({ minute: 0, type: 'kickoff', club: 'neutral', teamName: `${home.name} vs ${away.name}` }, rng));
  }

  const homeTacticsNow = tacticsHash(home.tacticsJson);
  const awayTacticsNow = tacticsHash(away.tacticsJson);
  if (s.lastHomeTacticsHash && s.lastHomeTacticsHash !== homeTacticsNow) {
    s.events.push(makeEvent({ minute: s.minute || 1, type: 'tactic_change', club: 'home', teamName: home.name, tag: 'tactical instructions updated' }, rng));
  }
  if (s.lastAwayTacticsHash && s.lastAwayTacticsHash !== awayTacticsNow) {
    s.events.push(makeEvent({ minute: s.minute || 1, type: 'tactic_change', club: 'away', teamName: away.name, tag: 'tactical instructions updated' }, rng));
  }
  s.lastHomeTacticsHash = homeTacticsNow;
  s.lastAwayTacticsHash = awayTacticsNow;

  for (let minute = s.minute + 1; minute <= target; minute++) {
    const homeP = teamProfile(home, minute, home.tacticsJson);
    const awayP = teamProfile(away, minute, away.tacticsJson);

    // possession/control
    const homeControl = homeP.controlRating * 0.5 + homeP.pressRating * 0.15 + homeP.avgOvr * 0.35 + s.momentum * 2;
    const awayControl = awayP.controlRating * 0.5 + awayP.pressRating * 0.15 + awayP.avgOvr * 0.35 - s.momentum * 2;
    const homePossShare = clamp(homeControl / Math.max(1, homeControl + awayControl), 0.35, 0.65);
    if (rng() < homePossShare) s.homePossessionTicks++; else s.awayPossessionTicks++;

    // 1-3 action pulses per minute
    const pulses = 1 + (rng() < 0.45 ? 1 : 0) + (rng() < 0.10 ? 1 : 0);
    for (let i = 0; i < pulses; i++) {
      const attackingHome = rng() < clamp(homePossShare + s.momentum * 0.06 + (homeP.transitionRating - awayP.transitionRating) * 0.002, 0.25, 0.75);
      const atk = attackingHome ? homeP : awayP;
      const def = attackingHome ? awayP : homeP;
      const atkTeam = attackingHome ? home : away;
      const defTeam = attackingHome ? away : home;
      const side: 'home' | 'away' = attackingHome ? 'home' : 'away';

      const attackPressure = atk.attackRating * 0.45 + atk.controlRating * 0.2 + atk.transitionRating * 0.2 + atk.setPieceRating * 0.05;
      const defenseResistance = def.defenseRating * 0.5 + def.pressRating * 0.2 + def.gkSave * 0.25;
      const danger = clamp((attackPressure - defenseResistance) / 55 + (rng() - 0.5) * 0.6, -0.9, 1.4);

      // foul/card chance
      const foulChance = clamp(0.015 + (atk.tactics.cards + def.tactics.cards) * 0.004 + (def.tactics.press > 1 ? 0.01 : 0), 0.005, 0.08);
      if (rng() < foulChance) {
        if (side === 'home') s.homeFouls++; else s.awayFouls++;
        const offender = playerForAction(rng, def, 'defend');
        const yellowChance = clamp(0.10 + (def.tactics.cards) * 0.03, 0.05, 0.35);
        if (rng() < yellowChance) {
          if (side === 'home') s.awayYellowCards++; else s.homeYellowCards++;
          s.events.push(makeEvent({ minute, type: 'yellow_card', club: side === 'home' ? 'away' : 'home', teamName: defTeam.name, playerName: offender.name, tag: 'foul' }, rng));
        }
      }

      if (danger < 0.05) {
        // no meaningful chance, but occasionally show buildup
        if (rng() < 0.10) {
          const creator = playerForAction(rng, atk, 'create');
          s.events.push(makeEvent({ minute, type: 'chance', club: side, teamName: atkTeam.name, playerName: creator.name, tag: danger > -0.1 ? 'build_up' : 'quiet' }, rng));
        } else if (rng() < 0.03) {
          s.events.push(makeEvent({ minute, type: 'note' as any, club: side, teamName: atkTeam.name, text: `${minute}' ${atkTeam.name} keep the ball moving and look for an opening.` }, rng));
        }
        continue;
      }

      // chance created
      const creator = playerForAction(rng, atk, rng() < 0.45 ? 'create' : 'progress');
      const shooter = playerForAction(rng, atk, 'finish');
      const gk = def.gk || playerForAction(rng, def, 'save');
      const chanceQuality = danger > 0.85 ? 'big' : danger > 0.45 ? 'medium' : 'low';
      const xg = chanceQuality === 'big' ? 0.28 + rng() * 0.18 : chanceQuality === 'medium' ? 0.10 + rng() * 0.12 : 0.03 + rng() * 0.06;
      const isSetPiece = rng() < clamp(0.10 + atk.tactics.setPiece * 0.02, 0.05, 0.28);
      const isCounter = !isSetPiece && rng() < clamp(0.10 + atk.tactics.transition * 0.03, 0.04, 0.35);
      const tag = isSetPiece ? 'set_piece' : isCounter ? 'counter' : atk.tactics.width >= 2 ? 'wide' : 'open_play';

      if (isSetPiece) { if (side === 'home') s.homeCorners++; else s.awayCorners++; }
      if (side === 'home') { s.homeShots++; s.homeXg += xg; } else { s.awayShots++; s.awayXg += xg; }
      ensureImpact(s, shooter, side).shots++;

      // on target?
      const onTargetProb = clamp(0.32 + (shooter.shooting - 60) * 0.006 + (chanceQuality === 'big' ? 0.18 : chanceQuality === 'medium' ? 0.08 : 0), 0.15, 0.82);
      const onTarget = rng() < onTargetProb;
      if (onTarget) {
        if (side === 'home') s.homeOnTarget++; else s.awayOnTarget++;
        const saveSkill = def.gkSave + (def.tactics.defense * 0.8);
        const finishSkill = effective(shooter, 'finish', atk.fatigue, 0.55) + (isSetPiece ? atk.tactics.setPiece * 1.5 : 0) + (isCounter ? atk.tactics.transition * 1.2 : 0);
        const goalProb = clamp(0.16 + (finishSkill - saveSkill) * 0.008 + (chanceQuality === 'big' ? 0.20 : chanceQuality === 'medium' ? 0.08 : -0.03), 0.04, 0.78);
        const isGoal = rng() < goalProb;
        if (isGoal) {
          if (side === 'home') s.homeGoals++; else s.awayGoals++;
          ensureImpact(s, shooter, side).goals++;
          if (creator.id !== shooter.id && rng() < 0.75) ensureImpact(s, creator, side).defActions += 1;
          s.momentum = clamp(s.momentum + (side === 'home' ? 0.15 : -0.15), -0.8, 0.8);
          s.events.push(makeEvent({
            minute,
            type: 'goal',
            club: side,
            teamName: atkTeam.name,
            playerName: shooter.name,
            secondaryPlayerName: creator.id !== shooter.id ? creator.name : undefined,
            scoreAfter: { home: s.homeGoals, away: s.awayGoals },
            tag,
          }, rng));
        } else {
          ensureImpact(s, gk, side === 'home' ? 'away' : 'home').saves++;
          ensureImpact(s, gk, side === 'home' ? 'away' : 'home').defActions++;
          s.events.push(makeEvent({ minute, type: 'save', club: side === 'home' ? 'away' : 'home', teamName: defTeam.name, playerName: gk.name, secondaryPlayerName: shooter.name, tag: chanceQuality }, rng));
          if (rng() < 0.22) {
            s.events.push(makeEvent({ minute, type: 'shot', club: side, teamName: atkTeam.name, playerName: shooter.name, secondaryPlayerName: creator.id !== shooter.id ? creator.name : undefined, tag }, rng));
          }
        }
      } else {
        const missType = rng() < 0.4 ? 'miss' : 'shot';
        s.events.push(makeEvent({ minute, type: missType, club: side, teamName: atkTeam.name, playerName: shooter.name, secondaryPlayerName: creator.id !== shooter.id ? creator.name : undefined, tag }, rng));
      }
    }

    // half-time marker
    if (minute === 45) {
      s.events.push(makeEvent({ minute: 45, type: 'half_time', club: 'neutral', teamName: `${home.name} ${s.homeGoals}-${s.awayGoals} ${away.name}`, scoreAfter: { home: s.homeGoals, away: s.awayGoals } }, rng));
    }

    // rare injury note
    if (rng() < 0.01) {
      const hurtTeam = rng() < 0.5 ? homeP : awayP;
      const side: 'home' | 'away' = hurtTeam === homeP ? 'home' : 'away';
      const p = pickOne(rng, hurtTeam.starters);
      s.events.push(makeEvent({ minute, type: 'injury', club: side, teamName: side === 'home' ? home.name : away.name, playerName: p.name }, rng));
    }

    s.minute = minute;
  }

  if (s.minute >= 90) {
    s.minute = 90;
    s.finished = true;
    const endRng = mulberry32(hashSeed(`${seedKey}:fulltime`));
    s.events.push(makeEvent({ minute: 90, type: 'full_time', club: 'neutral', teamName: `${home.name} ${s.homeGoals}-${s.awayGoals} ${away.name}`, scoreAfter: { home: s.homeGoals, away: s.awayGoals } }, endRng));
  }

  // keep events bounded
  if (s.events.length > 220) {
    const important = s.events.filter((e) => ['kickoff', 'goal', 'yellow_card', 'half_time', 'full_time', 'tactic_change'].includes(e.type));
    const rest = s.events.filter((e) => !['kickoff', 'goal', 'yellow_card', 'half_time', 'full_time', 'tactic_change'].includes(e.type));
    s.events = [...important, ...rest.slice(-120)].sort((a,b) => a.minute - b.minute || 0);
  }

  return s;
}

export function finalizeReport(home: SimTeam, away: SimTeam, state: LiveState): MatchReport {
  const totalTicks = Math.max(1, state.homePossessionTicks + state.awayPossessionTicks);
  const homePossession = clamp(Math.round((state.homePossessionTicks / totalTicks) * 100), 30, 70);
  const awayPossession = 100 - homePossession;
  // compute man of match
  let motm: MatchReport['manOfMatch'] = null;
  let bestScore = -Infinity;
  for (const [id, v] of Object.entries(state.playerImpact)) {
    const score = v.goals * 6 + v.saves * 1.5 + v.shots * 0.4 + v.defActions * 0.6;
    if (score > bestScore) {
      bestScore = score;
      motm = { name: v.name, clubName: v.club === 'home' ? home.name : away.name, reason: v.goals > 0 ? `${v.goals} goal${v.goals === 1 ? '' : 's'} in a decisive display` : v.saves >= 3 ? 'Key saves under pressure' : 'Strong all-round influence' };
    }
  }

  const homeT = tacticsMods(home.tacticsJson);
  const awayT = tacticsMods(away.tacticsJson);
  const summaryBits: string[] = [];
  const diff = Math.abs(state.homeGoals - state.awayGoals);
  if (state.homeGoals === state.awayGoals) summaryBits.push('A tight contest ended level.');
  else if (state.homeGoals > state.awayGoals) summaryBits.push(diff >= 3 ? `${home.name} dominated the scoreline with a clinical display.` : diff === 2 ? `${home.name} controlled the key moments and deserved the win.` : `${home.name} edged the match with better finishing in key moments.`);
  else summaryBits.push(diff >= 3 ? `${away.name} dominated the scoreline with a clinical display.` : diff === 2 ? `${away.name} controlled the key moments and deserved the win.` : `${away.name} found the decisive edge in attack.`);
  if (Math.abs(homePossession - awayPossession) >= 10) summaryBits.push(`${homePossession > awayPossession ? home.name : away.name} controlled more of the ball.`);
  if (homeT.transition + awayT.transition >= 3) summaryBits.push('Transitions played a major role.');
  if (homeT.press + awayT.press >= 4) summaryBits.push('Pressing intensity shaped the tempo.');
  if (Math.abs((homeT.attack + homeT.control) - (awayT.attack + awayT.control)) >= 4) summaryBits.push('The tactical contrast was clear in the flow of the match.');
  if (summaryBits.length === 0) summaryBits.push('Both sides traded spells without a clear tactical runaway.');

  return {
    version: 1,
    homeClubId: home.clubId,
    awayClubId: away.clubId,
    homeName: home.name,
    awayName: away.name,
    homeGoals: state.homeGoals,
    awayGoals: state.awayGoals,
    homeShots: state.homeShots,
    awayShots: state.awayShots,
    homeOnTarget: state.homeOnTarget,
    awayOnTarget: state.awayOnTarget,
    homePossession,
    awayPossession,
    currentMinute: state.minute,
    status: state.finished ? 'PLAYED' : 'LIVE',
    events: state.events,
    keyStats: {
      homeXg: Math.round(state.homeXg * 100) / 100,
      awayXg: Math.round(state.awayXg * 100) / 100,
      homeCorners: state.homeCorners,
      awayCorners: state.awayCorners,
      homeFouls: state.homeFouls,
      awayFouls: state.awayFouls,
      homeYellowCards: state.homeYellowCards,
      awayYellowCards: state.awayYellowCards,
    },
    summary: summaryBits.join(' '),
    manOfMatch: motm,
  };
}

export function simulateMatch(home: SimTeam, away: SimTeam, seedKey: string): MatchReport {
  let state = createLiveState(seedKey);
  // apply initial tactics hashes so first change isn't logged
  state.lastHomeTacticsHash = tacticsHash(home.tacticsJson);
  state.lastAwayTacticsHash = tacticsHash(away.tacticsJson);
  state = advanceLiveMatch(state, home, away, 90, seedKey);
  return finalizeReport(home, away, state);
}
