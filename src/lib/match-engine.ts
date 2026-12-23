import { parsePlaystyles, playstyleMatchModifier } from './playstyles';
import { parseTacticsJson, tacticsEffectScore, type TacticsConfig } from './tactics';

export type SimPlayer = {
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

export type SimLineupSlot = {
  playerId: string;
  slotType: 'STARTER' | 'BENCH';
  slotIndex: number;
  position: string;
};

export type SimTeam = {
  clubId: string;
  name: string;
  formation: string;
  tacticsJson?: string | null;
  players: SimPlayer[];
  slots: SimLineupSlot[];
  managerId?: string | null;
};

export type MatchEventType =
  | 'kickoff' | 'goal' | 'shot' | 'save' | 'miss' | 'chance' | 'yellow_card' | 'red_card'
  | 'substitution' | 'half_time' | 'full_time' | 'injury' | 'tactic_change' | 'note'
  | 'pass' | 'tackle' | 'interception' | 'dribble' | 'corner' | 'foul' | 'offside' | 'free_kick';

export type MatchEvent = {
  seq?: number;
  minute: number;
  addedTime?: number;
  type: MatchEventType;
  club: 'home' | 'away' | 'neutral';
  teamName?: string;
  playerId?: string;
  playerName?: string;
  secondaryPlayerId?: string;
  secondaryPlayerName?: string;
  outcome?: string;
  text: string;
  scoreAfter?: { home: number; away: number };
  tag?: string;
  meta?: Record<string, any>;
};

export type MatchPlayerStats = {
  playerId: string;
  playerName: string;
  club: 'home' | 'away';
  clubId: string;
  position: string;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  passesCompleted: number;
  passesAttempted: number;
  tackles: number;
  interceptions: number;
  saves: number;
  yellowCards: number;
  redCards: number;
  rating: number;
};

export type MatchReport = {
  version: 2;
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
  status: 'LIVE' | 'HALF_TIME' | 'PLAYED';
  phase: string;
  events: MatchEvent[];
  keyStats: {
    homeXg: number; awayXg: number;
    homeCorners: number; awayCorners: number;
    homeFouls: number; awayFouls: number;
    homeYellowCards: number; awayYellowCards: number;
    homePasses: number; awayPasses: number;
    homePassesCompleted: number; awayPassesCompleted: number;
    homeTackles: number; awayTackles: number;
    homeInterceptions: number; awayInterceptions: number;
    homeSaves: number; awaySaves: number;
  };
  summary: string;
  manOfMatch?: { name: string; clubName: string; reason: string; rating: number } | null;
  playerStats: MatchPlayerStats[];
  tacticalSummary: string[];
};

export type PendingSub = { outPlayerId: string; inPlayerId: string; requestedMinute: number };

export type LiveState = {
  version: 2;
  minute: number;
  phase: 'FIRST_HALF' | 'HALF_TIME' | 'SECOND_HALF' | 'FULL_TIME';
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
  homePasses: number; awayPasses: number;
  homePassesCompleted: number; awayPassesCompleted: number;
  homeTackles: number; awayTackles: number;
  homeInterceptions: number; awayInterceptions: number;
  homeSaves: number; awaySaves: number;
  momentum: number;
  seed: number;
  seq: number;
  events: MatchEvent[];
  finished: boolean;
  playerStats: Record<string, MatchPlayerStats>;
  // active lineups (playerIds on pitch) - allows substitutions
  homeOnPitch: string[];
  awayOnPitch: string[];
  homeBench: string[];
  awayBench: string[];
  homeSubsUsed: number;
  awaySubsUsed: number;
  pendingHomeSubs: PendingSub[];
  pendingAwaySubs: PendingSub[];
  lastHomeTacticsHash?: string;
  lastAwayTacticsHash?: string;
  homeFatigue: Record<string, number>;
  awayFatigue: Record<string, number>;
  ball: { x: number; y: number; possession: 'home' | 'away' };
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
function avg(nums: number[]) { return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0; }
function pickOne<T>(rng: () => number, arr: T[]): T { return arr[Math.floor(rng() * arr.length) % arr.length]; }
function pct(v: number) { return clamp(Math.round(v), 0, 100); }

function groupFor(position: string): 'GK' | 'DEF' | 'MID' | 'ATT' {
  const p = position.toUpperCase();
  if (p === 'GK') return 'GK';
  if (['LB', 'RB', 'CB', 'LWB', 'RWB', 'LCB', 'RCB'].includes(p)) return 'DEF';
  if (['CDM', 'CM', 'CAM', 'LM', 'RM', 'LDM', 'RDM', 'LCM', 'RCM', 'LAM', 'RAM'].includes(p)) return 'MID';
  return 'ATT';
}

function baseActionRating(p: SimPlayer, action: 'finish' | 'create' | 'progress' | 'defend' | 'aerial' | 'press' | 'distribute' | 'save' | 'pass' | 'dribble' | 'tackle' | 'intercept'): number {
  switch (action) {
    case 'finish': return p.shooting * 0.55 + p.dribbling * 0.15 + p.pace * 0.1 + p.physical * 0.1 + p.ovr * 0.1;
    case 'create': return p.passing * 0.55 + p.dribbling * 0.2 + p.shooting * 0.1 + p.ovr * 0.15;
    case 'progress': return p.pace * 0.35 + p.dribbling * 0.35 + p.passing * 0.15 + p.physical * 0.1 + p.ovr * 0.05;
    case 'defend': return p.defending * 0.55 + p.physical * 0.2 + p.pace * 0.1 + p.passing * 0.05 + p.ovr * 0.1;
    case 'aerial': return p.physical * 0.45 + p.defending * 0.25 + p.shooting * 0.1 + p.ovr * 0.2;
    case 'press': return p.physical * 0.35 + p.pace * 0.25 + p.defending * 0.25 + p.ovr * 0.15;
    case 'distribute': return p.passing * 0.5 + p.goalkeeping * 0.35 + p.ovr * 0.15;
    case 'save': return p.goalkeeping * 0.75 + p.physical * 0.1 + p.pace * 0.05 + p.ovr * 0.1;
    case 'pass': return p.passing * 0.7 + p.dribbling * 0.1 + p.ovr * 0.2;
    case 'dribble': return p.dribbling * 0.55 + p.pace * 0.25 + p.physical * 0.1 + p.ovr * 0.1;
    case 'tackle': return p.defending * 0.55 + p.physical * 0.25 + p.pace * 0.1 + p.ovr * 0.1;
    case 'intercept': return p.defending * 0.45 + p.passing * 0.1 + p.pace * 0.2 + p.ovr * 0.25;
  }
}

function effective(p: SimPlayer, action: Parameters<typeof baseActionRating>[1], fatigue: number, pressure: number): number {
  const base = baseActionRating(p, action);
  const styles = parsePlaystyles(p.playstyles);
  const mod = playstyleMatchModifier(styles, { action: (action === 'pass' ? 'create' : action === 'dribble' ? 'progress' : action === 'tackle' || action === 'intercept' ? 'defend' : action) as any, positionGroup: groupFor(p.mainPosition), fatigue, pressure });
  const fatiguePenalty = fatigue > 0.75 ? (fatigue - 0.75) * 22 : fatigue > 0.55 ? (fatigue - 0.55) * 8 : 0;
  return base + mod - fatiguePenalty;
}

function tacticsMods(raw?: string | null) {
  const cfg: TacticsConfig = parseTacticsJson(raw);
  const fx = tacticsEffectScore(cfg);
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
function tacticsHash(raw?: string | null) { return raw || '{}'; }

type PitchPlayer = SimPlayer & { slotPosition: string };
type TeamProfile = ReturnType<typeof buildTeamProfile>;

function pickLineup(team: SimTeam): { starters: PitchPlayer[]; bench: PitchPlayer[]; gk: PitchPlayer | null; field: PitchPlayer[] } {
  const byId = new Map(team.players.map(p => [p.id, p]));
  const starterSlots = team.slots.filter(s => s.slotType === 'STARTER').sort((a, b) => a.slotIndex - b.slotIndex);
  const benchSlots = team.slots.filter(s => s.slotType === 'BENCH').sort((a, b) => a.slotIndex - b.slotIndex);
  const starters: PitchPlayer[] = [];
  for (const s of starterSlots) {
    const p = byId.get(s.playerId);
    if (p) starters.push({ ...p, slotPosition: s.position || p.mainPosition });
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
  const gk = eleven.find(p => p.slotPosition === 'GK' || p.mainPosition === 'GK') || eleven[0] || null;
  const field = eleven.filter(p => p !== gk);
  const bench: PitchPlayer[] = [];
  for (const s of benchSlots) {
    const p = byId.get(s.playerId);
    if (p && !eleven.some(x => x.id === p.id)) bench.push({ ...p, slotPosition: s.position || p.mainPosition });
  }
  // fill bench with remaining players
  for (const p of team.players) {
    if (eleven.some(x => x.id === p.id) || bench.some(x => x.id === p.id)) continue;
    bench.push({ ...p, slotPosition: p.mainPosition });
  }
  return { starters: eleven, bench, gk, field };
}

function buildTeamProfile(team: SimTeam, minute: number, tacticsRaw?: string | null, onPitchIds?: string[], benchIds?: string[]) {
  const base = pickLineup(team);
  const byId = new Map(team.players.map(p => [p.id, p]));
  let starters = base.starters;
  let bench = base.bench;
  if (onPitchIds && onPitchIds.length > 0) {
    const mapped = onPitchIds.map(id => byId.get(id)).filter(Boolean) as SimPlayer[];
    if (mapped.length >= 9) {
      starters = mapped.map(p => ({ ...p, slotPosition: p.mainPosition }));
      // try to preserve GK role
      if (!starters.some(p => p.slotPosition === 'GK' || p.mainPosition === 'GK')) {
        const gk = team.players.find(p => p.mainPosition === 'GK' && starters.some(s => s.id === p.id));
        if (gk) {
          const idx = starters.findIndex(s => s.id === gk.id);
          if (idx >= 0) starters[idx] = { ...starters[idx], slotPosition: 'GK' };
        }
      }
    }
  }
  if (benchIds) {
    bench = benchIds.map(id => byId.get(id)).filter(Boolean).map(p => ({ ...p!, slotPosition: p!.mainPosition }));
  }
  const gk = starters.find(p => p.slotPosition === 'GK' || p.mainPosition === 'GK') || base.gk;
  const field = starters.filter(p => p !== gk);
  const defs = field.filter(p => groupFor(p.slotPosition) === 'DEF');
  const mids = field.filter(p => groupFor(p.slotPosition) === 'MID');
  const atts = field.filter(p => groupFor(p.slotPosition) === 'ATT');

  const fatigue = clamp(0.18 + (minute / 100) * 0.62, 0.1, 0.95);
  const pressure = 0.5;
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
  return { starters, bench, gk, field, defs, mids, atts, fatigue, attackRating, defenseRating, controlRating, pressRating, transitionRating, setPieceRating, gkSave, gkDist, avgOvr, tactics: t, byId };
}

function playerForAction(rng: () => number, profile: TeamProfile, action: 'finish' | 'create' | 'progress' | 'defend' | 'save' | 'press' | 'pass' | 'dribble' | 'tackle' | 'intercept', fatigueMap: Record<string, number>): PitchPlayer {
  const pool = action === 'save' ? (profile.gk ? [profile.gk] : profile.starters)
    : action === 'finish' ? (profile.atts.length ? [...profile.atts, ...profile.mids] : profile.field)
    : action === 'create' || action === 'pass' ? (profile.mids.length ? [...profile.mids, ...profile.atts] : profile.field)
    : action === 'progress' || action === 'dribble' ? ([...profile.mids, ...profile.atts, ...profile.defs].length ? [...profile.mids, ...profile.atts, ...profile.defs] : profile.field)
    : action === 'defend' || action === 'tackle' || action === 'intercept' ? (profile.defs.length ? [...profile.defs, ...profile.mids] : profile.field)
    : (profile.field.length ? profile.field : profile.starters);
  const scored = pool.map((p) => {
    const actionName = action === 'save' ? 'save' : action === 'finish' ? 'finish' : action === 'create' ? 'create' : action === 'progress' ? 'progress' : action === 'pass' ? 'pass' : action === 'dribble' ? 'dribble' : action === 'tackle' ? 'tackle' : action === 'intercept' ? 'intercept' : action === 'defend' ? 'defend' : 'press';
    const f = fatigueMap[p.id] ?? profile.fatigue;
    const w = Math.max(1, effective(p, actionName as any, f, 0.5));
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
  const m = `${evt.minute}${evt.addedTime ? `+${evt.addedTime}` : ''}'`;
  const team = evt.teamName || 'The team';
  const p = evt.playerName || 'a player';
  const s = evt.secondaryPlayerName;
  switch (evt.type) {
    case 'kickoff': return `${m} Kick-off. ${team}.`;
    case 'half_time': return `${m} Half-time. ${team}.`;
    case 'full_time': return `${m} Full-time. ${team}.`;
    case 'goal': {
      const variants = [
        `${m} GOAL! ${p} scores for ${team}${s ? ` after an assist from ${s}` : ''}.`,
        `${m} Goal for ${team}! ${p} finds the net${s ? `, set up by ${s}` : ''}.`,
        `${m} ${p} scores! ${evt.tag === 'counter' ? 'A clinical counter-attack pays off' : evt.tag === 'set_piece' ? 'A well-worked set piece does the damage' : evt.tag === 'press' ? 'High pressing creates the opening' : 'A quality move is finished off'} for ${team}.`,
      ];
      return pickOne(rng, variants);
    }
    case 'save': return pickOne(rng, [`${m} Big save by ${p}! ${team} survive the danger.`, `${m} ${p} gets down well to make an important save for ${team}.`]);
    case 'miss': return pickOne(rng, [`${m} ${p} goes close for ${team}, but the effort misses.`, `${m} Chance for ${team}. ${p} can't keep the shot on target.`]);
    case 'shot': return pickOne(rng, [`${m} ${p} takes a shot for ${team}${s ? `, created by ${s}` : ''}.`, `${m} ${team} work an opening and ${p} gets a shot away.`]);
    case 'chance': return pickOne(rng, [`${m} ${team} build a promising move${p ? ` through ${p}` : ''}.`, `${m} Dangerous spell for ${team}${evt.tag === 'counter' ? ' on the counter' : evt.tag === 'wide' ? ' down the flank' : ''}.`]);
    case 'yellow_card': return `${m} Yellow card for ${p} (${team}) after a heavy challenge.`;
    case 'red_card': return `${m} Red card! ${p} (${team}) is sent off.`;
    case 'injury': return `${m} ${p} (${team}) is down after a knock but looks able to continue.`;
    case 'tactic_change': return `${m} Tactical adjustment for ${team}: ${evt.tag || 'new instructions applied'}.`;
    case 'pass': return `${m} ${p} completes a ${evt.tag || 'smart'} pass${s ? ` to ${s}` : ''} for ${team}.`;
    case 'dribble': return `${m} ${p} drives forward on the ball for ${team}.`;
    case 'tackle': return `${m} ${p} wins the ball back for ${team}${s ? ` against ${s}` : ''}.`;
    case 'interception': return `${m} ${p} reads the play and intercepts for ${team}.`;
    case 'corner': return `${m} Corner for ${team}.`;
    case 'free_kick': return `${m} Free kick in a promising area for ${team}.`;
    case 'offside': return `${m} Offside. ${p} (${team}) is caught just too early.`;
    case 'foul': return `${m} Foul by ${p} (${team}).`;
    case 'substitution': return `${m} Substitution for ${team}: ${p} comes on for ${s || 'a teammate'}.`;
    default: return `${m} ${team}: ${p}.`;
  }
}

function makeEvent(base: Omit<MatchEvent, 'text'> & { text?: string }, rng: () => number): MatchEvent {
  return { ...base, text: buildCommentary(base, rng) };
}

function ensureStats(state: LiveState, player: PitchPlayer, club: 'home' | 'away', clubId: string) {
  if (!state.playerStats[player.id]) {
    state.playerStats[player.id] = {
      playerId: player.id,
      playerName: player.name,
      club,
      clubId,
      position: player.slotPosition || player.mainPosition,
      minutes: 0,
      goals: 0,
      assists: 0,
      shots: 0,
      shotsOnTarget: 0,
      passesCompleted: 0,
      passesAttempted: 0,
      tackles: 0,
      interceptions: 0,
      saves: 0,
      yellowCards: 0,
      redCards: 0,
      rating: 6.0,
    };
  }
  return state.playerStats[player.id];
}

function pushEvent(state: LiveState, evt: MatchEvent) {
  state.seq += 1;
  const e = { ...evt, seq: state.seq };
  state.events.push(e);
  if (state.events.length > 320) {
    const important = state.events.filter((x) => ['kickoff', 'goal', 'yellow_card', 'red_card', 'half_time', 'full_time', 'tactic_change', 'substitution'].includes(x.type));
    const rest = state.events.filter((x) => !['kickoff', 'goal', 'yellow_card', 'red_card', 'half_time', 'full_time', 'tactic_change', 'substitution'].includes(x.type));
    state.events = [...important, ...rest.slice(-180)].sort((a,b) => (a.seq ?? 0) - (b.seq ?? 0));
  }
  return e;
}

function getFatigue(state: LiveState, side: 'home' | 'away', playerId: string, minute: number): number {
  const map = side === 'home' ? state.homeFatigue : state.awayFatigue;
  const base = map[playerId] ?? clamp(0.12 + (minute / 100) * 0.55, 0.1, 0.9);
  return clamp(base, 0.05, 0.98);
}
function addFatigue(state: LiveState, side: 'home' | 'away', playerId: string, amount: number) {
  const map = side === 'home' ? state.homeFatigue : state.awayFatigue;
  map[playerId] = clamp((map[playerId] ?? 0.2) + amount, 0.05, 0.99);
}

export function createLiveState(seedKey: string): LiveState {
  return {
    version: 2,
    minute: 0,
    phase: 'FIRST_HALF',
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
    homePasses: 0, awayPasses: 0,
    homePassesCompleted: 0, awayPassesCompleted: 0,
    homeTackles: 0, awayTackles: 0,
    homeInterceptions: 0, awayInterceptions: 0,
    homeSaves: 0, awaySaves: 0,
    momentum: 0,
    seed: hashSeed(seedKey),
    seq: 0,
    events: [],
    finished: false,
    playerStats: {},
    homeOnPitch: [],
    awayOnPitch: [],
    homeBench: [],
    awayBench: [],
    homeSubsUsed: 0,
    awaySubsUsed: 0,
    pendingHomeSubs: [],
    pendingAwaySubs: [],
    homeFatigue: {},
    awayFatigue: {},
    ball: { x: 50, y: 50, possession: 'home' },
  };
}

function initLineups(state: LiveState, home: SimTeam, away: SimTeam) {
  if (state.homeOnPitch.length === 0) {
    const h = pickLineup(home);
    state.homeOnPitch = h.starters.map(p => p.id);
    state.homeBench = h.bench.map(p => p.id);
    for (const p of h.starters) state.homeFatigue[p.id] = state.homeFatigue[p.id] ?? 0.18;
  }
  if (state.awayOnPitch.length === 0) {
    const a = pickLineup(away);
    state.awayOnPitch = a.starters.map(p => p.id);
    state.awayBench = a.bench.map(p => p.id);
    for (const p of a.starters) state.awayFatigue[p.id] = state.awayFatigue[p.id] ?? 0.18;
  }
}

function applyPendingSubs(state: LiveState, side: 'home' | 'away', team: SimTeam, rng: () => number) {
  const pending = side === 'home' ? state.pendingHomeSubs : state.pendingAwaySubs;
  if (pending.length === 0) return;
  const onPitch = side === 'home' ? state.homeOnPitch : state.awayOnPitch;
  const bench = side === 'home' ? state.homeBench : state.awayBench;
  const used = side === 'home' ? state.homeSubsUsed : state.awaySubsUsed;
  const maxSubs = 5;
  const remaining: PendingSub[] = [];
  for (const sub of pending) {
    const usedNow = side === 'home' ? state.homeSubsUsed : state.awaySubsUsed;
    if (usedNow >= maxSubs) { remaining.push(sub); continue; }
    const outIdx = onPitch.indexOf(sub.outPlayerId);
    const inIdx = bench.indexOf(sub.inPlayerId);
    if (outIdx === -1 || inIdx === -1) continue;
    if (onPitch.includes(sub.inPlayerId)) continue;
    // swap
    onPitch[outIdx] = sub.inPlayerId;
    bench.splice(inIdx, 1);
    bench.push(sub.outPlayerId);
    if (side === 'home') state.homeSubsUsed++; else state.awaySubsUsed++;
    const outP = team.players.find(p => p.id === sub.outPlayerId);
    const inP = team.players.find(p => p.id === sub.inPlayerId);
    pushEvent(state, makeEvent({
      minute: state.minute,
      type: 'substitution',
      club: side,
      teamName: team.name,
      playerName: nameOf(inP),
      secondaryPlayerName: nameOf(outP),
      playerId: sub.inPlayerId,
      secondaryPlayerId: sub.outPlayerId,
      tag: 'tactical_sub',
    }, rng));
    // fresh player has lower fatigue
    const map = side === 'home' ? state.homeFatigue : state.awayFatigue;
    map[sub.inPlayerId] = 0.25;
  }
  if (side === 'home') state.pendingHomeSubs = remaining; else state.pendingAwaySubs = remaining;
}

export function queueSubstitution(state: LiveState, side: 'home' | 'away', outPlayerId: string, inPlayerId: string, minute: number): { ok: boolean; error?: string } {
  const onPitch = side === 'home' ? state.homeOnPitch : state.awayOnPitch;
  const bench = side === 'home' ? state.homeBench : state.awayBench;
  const used = side === 'home' ? state.homeSubsUsed : state.awaySubsUsed;
  const pending = side === 'home' ? state.pendingHomeSubs : state.pendingAwaySubs;
  if (state.finished) return { ok: false, error: 'Match is already finished.' };
  if (used + pending.length >= 5) return { ok: false, error: 'No substitutions remaining.' };
  if (!onPitch.includes(outPlayerId)) return { ok: false, error: 'Player to substitute is not on the pitch.' };
  if (!bench.includes(inPlayerId)) return { ok: false, error: 'Replacement is not on the bench.' };
  if (outPlayerId === inPlayerId) return { ok: false, error: 'Invalid substitution.' };
  if (pending.some(p => p.outPlayerId === outPlayerId || p.inPlayerId === inPlayerId)) return { ok: false, error: 'Substitution already pending.' };
  pending.push({ outPlayerId, inPlayerId, requestedMinute: minute });
  return { ok: true };
}

function ratingBump(stats: MatchPlayerStats): number {
  let r = 6.0;
  r += stats.goals * 1.0;
  r += stats.assists * 0.7;
  r += stats.shotsOnTarget * 0.15;
  r += stats.passesCompleted * 0.01;
  r += stats.tackles * 0.08;
  r += stats.interceptions * 0.08;
  r += stats.saves * 0.25;
  r -= stats.yellowCards * 0.3;
  r -= stats.redCards * 1.2;
  r -= Math.max(0, stats.passesAttempted - stats.passesCompleted) * 0.015;
  return clamp(r, 3.5, 10);
}

export function advanceLiveMatch(state: LiveState, home: SimTeam, away: SimTeam, targetMinute: number, seedKey: string): LiveState {
  const s: LiveState = JSON.parse(JSON.stringify(state));
  if (s.finished || s.minute >= 90) { s.finished = true; s.minute = 90; s.phase = 'FULL_TIME'; return s; }

  initLineups(s, home, away);
  const target = clamp(Math.floor(targetMinute), s.minute + 1, 90);
  const rng = mulberry32(hashSeed(`${seedKey}:tick:${s.minute}:${target}:${s.seed}`));

  if (s.minute === 0 && s.events.length === 0) {
    pushEvent(s, makeEvent({ minute: 0, type: 'kickoff', club: 'neutral', teamName: `${home.name} vs ${away.name}` }, rng));
  }

  const homeTacticsNow = tacticsHash(home.tacticsJson);
  const awayTacticsNow = tacticsHash(away.tacticsJson);
  if (s.lastHomeTacticsHash && s.lastHomeTacticsHash !== homeTacticsNow) {
    pushEvent(s, makeEvent({ minute: s.minute || 1, type: 'tactic_change', club: 'home', teamName: home.name, tag: 'tactical instructions updated' }, rng));
  }
  if (s.lastAwayTacticsHash && s.lastAwayTacticsHash !== awayTacticsNow) {
    pushEvent(s, makeEvent({ minute: s.minute || 1, type: 'tactic_change', club: 'away', teamName: away.name, tag: 'tactical instructions updated' }, rng));
  }
  s.lastHomeTacticsHash = homeTacticsNow;
  s.lastAwayTacticsHash = awayTacticsNow;

  for (let minute = s.minute + 1; minute <= target; minute++) {
    s.minute = minute;
    s.phase = minute <= 45 ? 'FIRST_HALF' : 'SECOND_HALF';

    // Apply pending substitutions at minute boundary
    applyPendingSubs(s, 'home', home, rng);
    applyPendingSubs(s, 'away', away, rng);

    const homeP = buildTeamProfile(home, minute, home.tacticsJson, s.homeOnPitch, s.homeBench);
    const awayP = buildTeamProfile(away, minute, away.tacticsJson, s.awayOnPitch, s.awayBench);

    // Track minutes for all on-pitch players
    for (const p of homeP.starters) { ensureStats(s, p, 'home', home.clubId).minutes = Math.max(ensureStats(s, p, 'home', home.clubId).minutes, minute); }
    for (const p of awayP.starters) { ensureStats(s, p, 'away', away.clubId).minutes = Math.max(ensureStats(s, p, 'away', away.clubId).minutes, minute); }

    // Fatigue drift
    for (const p of homeP.starters) addFatigue(s, 'home', p.id, 0.004 + (homeP.tactics.staminaDrain * 0.0008));
    for (const p of awayP.starters) addFatigue(s, 'away', p.id, 0.004 + (awayP.tactics.staminaDrain * 0.0008));

    // possession baseline
    const homeControl = homeP.controlRating * 0.5 + homeP.pressRating * 0.15 + homeP.avgOvr * 0.35 + s.momentum * 2;
    const awayControl = awayP.controlRating * 0.5 + awayP.pressRating * 0.15 + awayP.avgOvr * 0.35 - s.momentum * 2;
    const homePossShare = clamp(homeControl / Math.max(1, homeControl + awayControl), 0.35, 0.65);

    // 2-4 possession phases per minute
    const phases = 2 + (rng() < 0.45 ? 1 : 0) + (rng() < 0.15 ? 1 : 0);
    for (let i = 0; i < phases; i++) {
      const attackingHome = rng() < clamp(homePossShare + s.momentum * 0.06 + (homeP.transitionRating - awayP.transitionRating) * 0.002, 0.25, 0.75);
      const atk = attackingHome ? homeP : awayP;
      const def = attackingHome ? awayP : homeP;
      const atkTeam = attackingHome ? home : away;
      const defTeam = attackingHome ? away : home;
      const side: 'home' | 'away' = attackingHome ? 'home' : 'away';
      const defSide: 'home' | 'away' = attackingHome ? 'away' : 'home';
      if (rng() < homePossShare) s.homePossessionTicks++; else s.awayPossessionTicks++;
      s.ball.possession = side;

      // Pass/build-up sequence (1-3 passes)
      const passCount = 1 + (rng() < 0.55 ? 1 : 0) + (rng() < 0.2 ? 1 : 0);
      let possessionLost = false;
      let creator: PitchPlayer | null = null;
      for (let passI = 0; passI < passCount; passI++) {
        const passer = playerForAction(rng, atk, passI === passCount - 1 ? 'create' : 'pass', side === 'home' ? s.homeFatigue : s.awayFatigue);
        const receiver = playerForAction(rng, atk, 'progress', side === 'home' ? s.homeFatigue : s.awayFatigue);
        creator = passer;
        const passSkill = effective(passer, 'pass', getFatigue(s, side, passer.id, minute), 0.45) + atk.controlRating * 0.08;
        const pressSkill = effective(playerForAction(rng, def, 'press', defSide === 'home' ? s.homeFatigue : s.awayFatigue), 'press', def.fatigue, 0.5) + def.pressRating * 0.08;
        const passSuccess = clamp(0.68 + (passSkill - pressSkill) * 0.007 + (atk.tactics.control * 0.01), 0.45, 0.95);
        const passerStats = ensureStats(s, passer, side, atkTeam.clubId);
        passerStats.passesAttempted++;
        if (side === 'home') s.homePasses++; else s.awayPasses++;
        if (rng() < passSuccess) {
          passerStats.passesCompleted++;
          if (side === 'home') s.homePassesCompleted++; else s.awayPassesCompleted++;
          // occasional dribble/progress note
          if (rng() < 0.10) {
            pushEvent(s, makeEvent({ minute, type: 'pass', club: side, teamName: atkTeam.name, playerId: passer.id, playerName: passer.name, secondaryPlayerId: receiver.id, secondaryPlayerName: receiver.name, tag: passI === 0 ? 'build_up' : 'progressive' }, rng));
          }
        } else {
          // interception/tackle
          possessionLost = true;
          const defender = playerForAction(rng, def, rng() < 0.5 ? 'intercept' : 'tackle', defSide === 'home' ? s.homeFatigue : s.awayFatigue);
          const dStats = ensureStats(s, defender, defSide, defTeam.clubId);
          if (rng() < 0.5) {
            dStats.interceptions++;
            if (defSide === 'home') s.homeInterceptions++; else s.awayInterceptions++;
            pushEvent(s, makeEvent({ minute, type: 'interception', club: defSide, teamName: defTeam.name, playerId: defender.id, playerName: defender.name, secondaryPlayerId: passer.id, secondaryPlayerName: passer.name }, rng));
          } else {
            dStats.tackles++;
            if (defSide === 'home') s.homeTackles++; else s.awayTackles++;
            pushEvent(s, makeEvent({ minute, type: 'tackle', club: defSide, teamName: defTeam.name, playerId: defender.id, playerName: defender.name, secondaryPlayerId: passer.id, secondaryPlayerName: passer.name }, rng));
          }
          s.momentum = clamp(s.momentum + (side === 'home' ? -0.05 : 0.05), -0.8, 0.8);
          break;
        }
      }
      if (possessionLost) continue;

      // Chance creation decision
      const attackPressure = atk.attackRating * 0.45 + atk.controlRating * 0.2 + atk.transitionRating * 0.2 + atk.setPieceRating * 0.05;
      const defenseResistance = def.defenseRating * 0.5 + def.pressRating * 0.2 + def.gkSave * 0.25;
      const danger = clamp((attackPressure - defenseResistance) / 55 + (rng() - 0.5) * 0.6, -0.9, 1.4);

      // Foul/card
      const foulChance = clamp(0.012 + (atk.tactics.cards + def.tactics.cards) * 0.003 + (def.tactics.press > 1 ? 0.008 : 0), 0.004, 0.07);
      if (rng() < foulChance) {
        if (side === 'home') s.homeFouls++; else s.awayFouls++;
        const offender = playerForAction(rng, def, 'tackle', defSide === 'home' ? s.homeFatigue : s.awayFatigue);
        const oStats = ensureStats(s, offender, defSide, defTeam.clubId);
        const yellowChance = clamp(0.12 + (def.tactics.cards) * 0.03, 0.05, 0.35);
        const redChance = 0.01;
        if (rng() < redChance) {
          oStats.redCards++;
          pushEvent(s, makeEvent({ minute, type: 'red_card', club: defSide, teamName: defTeam.name, playerId: offender.id, playerName: offender.name, tag: 'foul' }, rng));
        } else if (rng() < yellowChance) {
          if (side === 'home') s.awayYellowCards++; else s.homeYellowCards++;
          oStats.yellowCards++;
          pushEvent(s, makeEvent({ minute, type: 'yellow_card', club: defSide, teamName: defTeam.name, playerId: offender.id, playerName: offender.name, tag: 'foul' }, rng));
        } else {
          pushEvent(s, makeEvent({ minute, type: 'foul', club: defSide, teamName: defTeam.name, playerId: offender.id, playerName: offender.name }, rng));
        }
        // occasional dangerous free kick
        if (rng() < 0.25 && danger > -0.1) {
          if (side === 'home') s.homeCorners++; else s.awayCorners++; // treat as set piece pressure stat bucket
          pushEvent(s, makeEvent({ minute, type: 'free_kick', club: side, teamName: atkTeam.name, playerName: nameOf(creator ?? undefined), tag: 'dangerous' }, rng));
        }
      }

      if (danger < 0.05) {
        if (rng() < 0.10) {
          const p = creator || playerForAction(rng, atk, 'create', side === 'home' ? s.homeFatigue : s.awayFatigue);
          pushEvent(s, makeEvent({ minute, type: 'chance', club: side, teamName: atkTeam.name, playerId: p.id, playerName: p.name, tag: danger > -0.1 ? 'build_up' : 'quiet' }, rng));
        } else if (rng() < 0.03) {
          pushEvent(s, makeEvent({ minute, type: 'note' as any, club: side, teamName: atkTeam.name, text: `${minute}' ${atkTeam.name} keep possession and probe for space.` }, rng));
        }
        continue;
      }

      // Create a shot
      const shooter = playerForAction(rng, atk, 'finish', side === 'home' ? s.homeFatigue : s.awayFatigue);
      const assister = creator && creator.id !== shooter.id ? creator : null;
      const gk = def.gk || playerForAction(rng, def, 'save', defSide === 'home' ? s.homeFatigue : s.awayFatigue);
      const isSetPiece = rng() < clamp(0.10 + atk.tactics.setPiece * 0.02, 0.05, 0.28);
      const isCounter = !isSetPiece && rng() < clamp(0.10 + atk.tactics.transition * 0.03, 0.04, 0.35);
      const tag = isSetPiece ? 'set_piece' : isCounter ? 'counter' : atk.tactics.width >= 2 ? 'wide' : 'open_play';
      if (isSetPiece) { if (side === 'home') s.homeCorners++; else s.awayCorners++; pushEvent(s, makeEvent({ minute, type: 'corner', club: side, teamName: atkTeam.name, playerName: nameOf(assister || shooter) }, rng)); }

      // Offside check
      if (!isSetPiece && rng() < 0.06) {
        pushEvent(s, makeEvent({ minute, type: 'offside', club: side, teamName: atkTeam.name, playerId: shooter.id, playerName: shooter.name }, rng));
        continue;
      }

      const shotStats = ensureStats(s, shooter, side, atkTeam.clubId);
      shotStats.shots++;
      if (side === 'home') s.homeShots++; else s.awayShots++;
      const chanceQuality = danger > 0.85 ? 'big' : danger > 0.45 ? 'medium' : 'low';
      const xg = chanceQuality === 'big' ? 0.28 + rng() * 0.18 : chanceQuality === 'medium' ? 0.10 + rng() * 0.12 : 0.03 + rng() * 0.06;
      if (side === 'home') s.homeXg += xg; else s.awayXg += xg;

      const onTargetProb = clamp(0.34 + (shooter.shooting - 60) * 0.006 + (chanceQuality === 'big' ? 0.18 : chanceQuality === 'medium' ? 0.08 : 0), 0.15, 0.82);
      const onTarget = rng() < onTargetProb;
      if (onTarget) {
        if (side === 'home') s.homeOnTarget++; else s.awayOnTarget++;
        shotStats.shotsOnTarget++;
        const saveSkill = def.gkSave + (def.tactics.defense * 0.8);
        const finishSkill = effective(shooter, 'finish', getFatigue(s, side, shooter.id, minute), 0.55) + (isSetPiece ? atk.tactics.setPiece * 1.5 : 0) + (isCounter ? atk.tactics.transition * 1.2 : 0);
        const goalProb = clamp(0.16 + (finishSkill - saveSkill) * 0.008 + (chanceQuality === 'big' ? 0.20 : chanceQuality === 'medium' ? 0.08 : -0.03), 0.04, 0.78);
        const isGoal = rng() < goalProb;
        if (isGoal) {
          if (side === 'home') s.homeGoals++; else s.awayGoals++;
          shotStats.goals++;
          if (assister && rng() < 0.75) ensureStats(s, assister, side, atkTeam.clubId).assists++;
          s.momentum = clamp(s.momentum + (side === 'home' ? 0.15 : -0.15), -0.8, 0.8);
          pushEvent(s, makeEvent({
            minute,
            type: 'goal',
            club: side,
            teamName: atkTeam.name,
            playerId: shooter.id,
            playerName: shooter.name,
            secondaryPlayerId: assister?.id,
            secondaryPlayerName: assister?.name,
            scoreAfter: { home: s.homeGoals, away: s.awayGoals },
            tag,
            outcome: 'goal',
          }, rng));
        } else {
          const gkStats = ensureStats(s, gk, defSide, defTeam.clubId);
          gkStats.saves++;
          if (defSide === 'home') s.homeSaves++; else s.awaySaves++;
          pushEvent(s, makeEvent({ minute, type: 'save', club: defSide, teamName: defTeam.name, playerId: gk.id, playerName: gk.name, secondaryPlayerId: shooter.id, secondaryPlayerName: shooter.name, tag: chanceQuality }, rng));
          if (rng() < 0.25) {
            pushEvent(s, makeEvent({ minute, type: 'shot', club: side, teamName: atkTeam.name, playerId: shooter.id, playerName: shooter.name, secondaryPlayerId: assister?.id, secondaryPlayerName: assister?.name, tag, outcome: 'saved' }, rng));
          }
        }
      } else {
        // blocked or miss
        if (rng() < 0.25) {
          const blocker = playerForAction(rng, def, 'defend', defSide === 'home' ? s.homeFatigue : s.awayFatigue);
          ensureStats(s, blocker, defSide, defTeam.clubId).tackles++;
          pushEvent(s, makeEvent({ minute, type: 'shot', club: side, teamName: atkTeam.name, playerId: shooter.id, playerName: shooter.name, secondaryPlayerName: blocker.name, secondaryPlayerId: blocker.id, tag, outcome: 'blocked', text: `${minute}' ${shooter.name}'s shot is blocked by ${blocker.name}.` }, rng));
        } else {
          pushEvent(s, makeEvent({ minute, type: 'miss', club: side, teamName: atkTeam.name, playerId: shooter.id, playerName: shooter.name, secondaryPlayerId: assister?.id, secondaryPlayerName: assister?.name, tag, outcome: 'off_target' }, rng));
        }
      }
    }

    // Half-time marker
    if (minute === 45) {
      s.phase = 'HALF_TIME';
      pushEvent(s, makeEvent({ minute: 45, type: 'half_time', club: 'neutral', teamName: `${home.name} ${s.homeGoals}-${s.awayGoals} ${away.name}`, scoreAfter: { home: s.homeGoals, away: s.awayGoals } }, rng));
    }

    // Small injury event
    if (rng() < 0.008) {
      const hurtSide: 'home' | 'away' = rng() < 0.5 ? 'home' : 'away';
      const hurtTeam = hurtSide === 'home' ? homeP : awayP;
      const hurt = pickOne(rng, hurtTeam.starters);
      pushEvent(s, makeEvent({ minute, type: 'injury', club: hurtSide, teamName: hurtSide === 'home' ? home.name : away.name, playerId: hurt.id, playerName: hurt.name }, rng));
    }
  }

  if (s.minute >= 90) {
    s.minute = 90;
    s.finished = true;
    s.phase = 'FULL_TIME';
    const endRng = mulberry32(hashSeed(`${seedKey}:fulltime`));
    pushEvent(s, makeEvent({ minute: 90, type: 'full_time', club: 'neutral', teamName: `${home.name} ${s.homeGoals}-${s.awayGoals} ${away.name}`, scoreAfter: { home: s.homeGoals, away: s.awayGoals } }, endRng));
  }

  // Update ratings
  for (const stats of Object.values(s.playerStats)) {
    stats.rating = Math.round(ratingBump(stats) * 10) / 10;
  }

  return s;
}

export function finalizeReport(home: SimTeam, away: SimTeam, state: LiveState): MatchReport {
  const totalTicks = Math.max(1, state.homePossessionTicks + state.awayPossessionTicks);
  const homePossession = clamp(Math.round((state.homePossessionTicks / totalTicks) * 100), 30, 70);
  const awayPossession = 100 - homePossession;

  const playerStats = Object.values(state.playerStats).map((st) => ({
    ...st,
    rating: Math.round(ratingBump(st) * 10) / 10,
  }));

  let motm: MatchReport['manOfMatch'] = null;
  let bestScore = -Infinity;
  for (const v of playerStats) {
    const score = v.goals * 6 + v.assists * 3 + v.saves * 1.5 + v.shotsOnTarget * 0.8 + v.tackles * 0.5 + v.interceptions * 0.5 + v.passesCompleted * 0.03 + (v.rating - 6) * 2;
    if (score > bestScore) {
      bestScore = score;
      motm = {
        name: v.playerName,
        clubName: v.club === 'home' ? home.name : away.name,
        rating: v.rating,
        reason: v.goals > 0 ? `${v.goals} goal${v.goals === 1 ? '' : 's'}${v.assists ? `, ${v.assists} assist${v.assists === 1 ? '' : 's'}` : ''}` : v.saves >= 3 ? `${v.saves} key saves` : v.assists > 0 ? `${v.assists} assist${v.assists === 1 ? '' : 's'}` : 'Strong all-round influence',
      };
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

  const tacticalSummary: string[] = [];
  tacticalSummary.push(`${home.name}: ${home.formation}, press ${homeT.press.toFixed(1)}, control ${homeT.control.toFixed(1)}, attack ${homeT.attack.toFixed(1)}.`);
  tacticalSummary.push(`${away.name}: ${away.formation}, press ${awayT.press.toFixed(1)}, control ${awayT.control.toFixed(1)}, attack ${awayT.attack.toFixed(1)}.`);
  if (state.homeSubsUsed + state.awaySubsUsed > 0) tacticalSummary.push(`Substitutions used: ${home.name} ${state.homeSubsUsed}, ${away.name} ${state.awaySubsUsed}.`);
  if (state.homeYellowCards + state.awayYellowCards > 0) tacticalSummary.push(`Discipline: ${home.name} ${state.homeYellowCards} yellow(s), ${away.name} ${state.awayYellowCards} yellow(s).`);

  return {
    version: 2,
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
    status: state.finished ? 'PLAYED' : state.phase === 'HALF_TIME' ? 'HALF_TIME' : 'LIVE',
    phase: state.phase,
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
      homePasses: state.homePasses,
      awayPasses: state.awayPasses,
      homePassesCompleted: state.homePassesCompleted,
      awayPassesCompleted: state.awayPassesCompleted,
      homeTackles: state.homeTackles,
      awayTackles: state.awayTackles,
      homeInterceptions: state.homeInterceptions,
      awayInterceptions: state.awayInterceptions,
      homeSaves: state.homeSaves,
      awaySaves: state.awaySaves,
    },
    summary: summaryBits.join(' '),
    manOfMatch: motm,
    playerStats,
    tacticalSummary,
  };
}

export function simulateMatch(home: SimTeam, away: SimTeam, seedKey: string): MatchReport {
  let state = createLiveState(seedKey);
  initLineups(state, home, away);
  state.lastHomeTacticsHash = tacticsHash(home.tacticsJson);
  state.lastAwayTacticsHash = tacticsHash(away.tacticsJson);
  state = advanceLiveMatch(state, home, away, 90, seedKey);
  return finalizeReport(home, away, state);
}
