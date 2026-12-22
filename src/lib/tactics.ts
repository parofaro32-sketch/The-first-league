export type TacticOption = {
  id: string;
  label: string;
  group: string;
  description: string;
  effects: Partial<Record<string, number>>; // -2..+2 small modifiers
};

export type TacticGroup = { id: string; label: string; description: string; pick: "single" };

export const TACTIC_GROUPS: TacticGroup[] = [
  { id: "mentality", label: "Mentality", description: "Overall risk and intent.", pick: "single" },
  { id: "in_possession_shape", label: "In-Possession Shape", description: "How the team structures attacks.", pick: "single" },
  { id: "build_up", label: "Build-Up", description: "How play starts from the back.", pick: "single" },
  { id: "passing_style", label: "Passing Style", description: "Passing rhythm and ambition.", pick: "single" },
  { id: "tempo", label: "Tempo", description: "Speed of ball circulation.", pick: "single" },
  { id: "chance_creation", label: "Chance Creation", description: "Primary route to goal.", pick: "single" },
  { id: "width", label: "Width", description: "How wide the team plays.", pick: "single" },
  { id: "pressing", label: "Pressing", description: "How aggressively you win the ball back.", pick: "single" },
  { id: "defensive_line", label: "Defensive Line", description: "How high the back line holds.", pick: "single" },
  { id: "defensive_width", label: "Defensive Width", description: "How compact the block is.", pick: "single" },
  { id: "marking", label: "Marking", description: "How defenders track opponents.", pick: "single" },
  { id: "tackling", label: "Tackling", description: "Challenge intensity.", pick: "single" },
  { id: "transition_attack", label: "Transition (Attack)", description: "What happens after winning the ball.", pick: "single" },
  { id: "transition_defense", label: "Transition (Defense)", description: "What happens after losing the ball.", pick: "single" },
  { id: "set_piece_delivery", label: "Set-Piece Delivery", description: "Dead-ball delivery style.", pick: "single" },
  { id: "set_piece_box", label: "Set-Piece Box Attack", description: "Numbers committed on set pieces.", pick: "single" },
  { id: "gk_distribution", label: "GK Distribution", description: "How the goalkeeper starts play.", pick: "single" },
];

export const TACTIC_OPTIONS: TacticOption[] = [
  // Mentality (6)
  { id: "mentality_ultra_defensive", label: "Ultra Defensive", group: "mentality", description: "Protect the box at all costs.", effects: { defense: 2, attack: -2, tempo: -1, press: -1 } },
  { id: "mentality_defensive", label: "Defensive", group: "mentality", description: "Prioritise shape and safety.", effects: { defense: 1, attack: -1, tempo: -1 } },
  { id: "mentality_cautious", label: "Cautious", group: "mentality", description: "Balanced with a safety-first tilt.", effects: { defense: 1, attack: -1 } },
  { id: "mentality_balanced", label: "Balanced", group: "mentality", description: "No major risk bias.", effects: {} },
  { id: "mentality_positive", label: "Positive", group: "mentality", description: "Look to control and create.", effects: { attack: 1, defense: -1 } },
  { id: "mentality_attacking", label: "Attacking", group: "mentality", description: "Commit bodies forward.", effects: { attack: 2, defense: -1, press: 1 } },
  { id: "mentality_all_out_attack", label: "All-Out Attack", group: "mentality", description: "Maximum attacking risk.", effects: { attack: 3, defense: -2, press: 1, tempo: 1 } },

  // In-possession shape (5)
  { id: "shape_keep_shape", label: "Keep Shape", group: "in_possession_shape", description: "Hold positions and stay compact.", effects: { defense: 1, control: 1 } },
  { id: "shape_fluid", label: "Fluid", group: "in_possession_shape", description: "Players rotate and interchange.", effects: { attack: 1, control: 1, defense: -1 } },
  { id: "shape_free_roam", label: "Free Roam", group: "in_possession_shape", description: "Creative freedom in attack.", effects: { attack: 1, control: -1 } },
  { id: "shape_overload_wings", label: "Overload Wings", group: "in_possession_shape", description: "Full-backs/wingers push high.", effects: { width: 2, crossing: 1, defense: -1 } },
  { id: "shape_central_overload", label: "Central Overload", group: "in_possession_shape", description: "Pack the middle to dominate.", effects: { control: 2, width: -1 } },

  // Build-up (5)
  { id: "build_short", label: "Short from Back", group: "build_up", description: "Patient passing out of defence.", effects: { control: 1, risk: 1 } },
  { id: "build_mixed", label: "Mixed Build-Up", group: "build_up", description: "Adapt based on pressure.", effects: {} },
  { id: "build_direct", label: "Direct", group: "build_up", description: "Move the ball forward quickly.", effects: { direct: 1, control: -1 } },
  { id: "build_long_ball", label: "Long Ball", group: "build_up", description: "Bypass midfield with long passes.", effects: { direct: 2, control: -2 } },
  { id: "build_play_out_gk", label: "Play Out of Defence", group: "build_up", description: "GK and CBs start every move.", effects: { control: 1, risk: 1, defense: -1 } },

  // Passing style (5)
  { id: "pass_short", label: "Short Passing", group: "passing_style", description: "Low-risk combinations.", effects: { control: 1 } },
  { id: "pass_standard", label: "Standard", group: "passing_style", description: "Balanced passing choices.", effects: {} },
  { id: "pass_direct", label: "Direct Passing", group: "passing_style", description: "Vertical passes into space.", effects: { direct: 1, attack: 1 } },
  { id: "pass_long", label: "Long Passing", group: "passing_style", description: "Switches and long diagonals.", effects: { direct: 1, width: 1 } },
  { id: "pass_through_balls", label: "Through Balls Focus", group: "passing_style", description: "Look for runners in behind.", effects: { attack: 1, risk: 1 } },

  // Tempo (5)
  { id: "tempo_very_slow", label: "Very Slow", group: "tempo", description: "Drain the pace, keep possession.", effects: { control: 1, tempo: -2 } },
  { id: "tempo_slow", label: "Slow", group: "tempo", description: "Patient circulation.", effects: { control: 1, tempo: -1 } },
  { id: "tempo_standard", label: "Standard", group: "tempo", description: "Natural rhythm.", effects: {} },
  { id: "tempo_fast", label: "Fast", group: "tempo", description: "Quick ball movement.", effects: { tempo: 1, attack: 1 } },
  { id: "tempo_very_fast", label: "Very Fast", group: "tempo", description: "One-touch, rapid attacks.", effects: { tempo: 2, attack: 1, control: -1 } },

  // Chance creation (6)
  { id: "create_work_box", label: "Work Ball Into Box", group: "chance_creation", description: "Patient chances inside the area.", effects: { control: 1, attack: 1 } },
  { id: "create_mix", label: "Mixed", group: "chance_creation", description: "Varied attacking patterns.", effects: {} },
  { id: "create_crosses", label: "Cross Early", group: "chance_creation", description: "Deliver from wide areas often.", effects: { crossing: 2, width: 1 } },
  { id: "create_cut_inside", label: "Cut Inside", group: "chance_creation", description: "Wingers drive into central areas.", effects: { attack: 1, control: 1 } },
  { id: "create_shoot_sight", label: "Shoot on Sight", group: "chance_creation", description: "Take shots from distance.", effects: { shooting: 1, risk: 1 } },
  { id: "create_counter", label: "Counter-Attack", group: "chance_creation", description: "Exploit space after turnovers.", effects: { transition: 2, defense: 1 } },

  // Width (4)
  { id: "width_narrow", label: "Narrow", group: "width", description: "Compact through the middle.", effects: { control: 1, width: -2 } },
  { id: "width_balanced", label: "Balanced Width", group: "width", description: "Use full pitch naturally.", effects: {} },
  { id: "width_wide", label: "Wide", group: "width", description: "Stretch the opposition.", effects: { width: 2 } },
  { id: "width_very_wide", label: "Very Wide", group: "width", description: "Hug the touchlines.", effects: { width: 3, control: -1 } },

  // Pressing (5)
  { id: "press_never", label: "No Press", group: "pressing", description: "Drop off and hold shape.", effects: { press: -2, defense: 1 } },
  { id: "press_low", label: "Low Press", group: "pressing", description: "Press in your own third.", effects: { press: -1, defense: 1 } },
  { id: "press_medium", label: "Medium Press", group: "pressing", description: "Trigger in midfield.", effects: {} },
  { id: "press_high", label: "High Press", group: "pressing", description: "Press high up the pitch.", effects: { press: 2, attack: 1, defense: -1 } },
  { id: "press_gegenpress", label: "Gegenpress", group: "pressing", description: "Press immediately after losing possession.", effects: { press: 3, transition: 1, stamina: -1 } },

  // Defensive line (5)
  { id: "line_very_deep", label: "Very Deep Line", group: "defensive_line", description: "Defend close to your box.", effects: { defense: 2, press: -1 } },
  { id: "line_deep", label: "Deep Line", group: "defensive_line", description: "Conservative line.", effects: { defense: 1 } },
  { id: "line_standard", label: "Standard Line", group: "defensive_line", description: "Balanced defensive height.", effects: {} },
  { id: "line_high", label: "High Line", group: "defensive_line", description: "Compress space behind midfield.", effects: { press: 1, defense: -1, control: 1 } },
  { id: "line_very_high", label: "Very High Line", group: "defensive_line", description: "Squeeze the pitch aggressively.", effects: { press: 2, defense: -2, control: 1 } },

  // Defensive width (4)
  { id: "dwidth_very_narrow", label: "Very Narrow Block", group: "defensive_width", description: "Protect central areas.", effects: { defense: 1, width: -2 } },
  { id: "dwidth_narrow", label: "Narrow Block", group: "defensive_width", description: "Compact defensive shape.", effects: { defense: 1, width: -1 } },
  { id: "dwidth_balanced", label: "Balanced Block", group: "defensive_width", description: "No width bias.", effects: {} },
  { id: "dwidth_wide", label: "Wide Block", group: "defensive_width", description: "Cover wide threats.", effects: { width: 1 } },

  // Marking (3)
  { id: "mark_zonal", label: "Zonal Marking", group: "marking", description: "Defend spaces.", effects: { defense: 1 } },
  { id: "mark_hybrid", label: "Hybrid Marking", group: "marking", description: "Mix zonal and man marking.", effects: {} },
  { id: "mark_man", label: "Man Marking", group: "marking", description: "Track key opponents tightly.", effects: { press: 1, defense: -1 } },

  // Tackling (4)
  { id: "tackle_cautious", label: "Cautious Tackles", group: "tackling", description: "Stay on feet.", effects: { defense: 1, cards: -1 } },
  { id: "tackle_balanced", label: "Balanced Tackles", group: "tackling", description: "Normal aggression.", effects: {} },
  { id: "tackle_aggressive", label: "Aggressive Tackles", group: "tackling", description: "Win the ball hard.", effects: { press: 1, cards: 1 } },
  { id: "tackle_reckless", label: "Very Aggressive", group: "tackling", description: "Maximum challenge intensity.", effects: { press: 2, defense: -1, cards: 2 } },

  // Transition attack (4)
  { id: "tr_attack_hold", label: "Hold Shape", group: "transition_attack", description: "Regroup after winning the ball.", effects: { control: 1, transition: -1 } },
  { id: "tr_attack_balanced", label: "Balanced Transition", group: "transition_attack", description: "Choose moments to break.", effects: {} },
  { id: "tr_attack_fast", label: "Fast Break", group: "transition_attack", description: "Break quickly on turnovers.", effects: { transition: 2, attack: 1 } },
  { id: "tr_attack_direct", label: "Direct Counter", group: "transition_attack", description: "Go forward immediately.", effects: { transition: 2, direct: 1, control: -1 } },

  // Transition defense (4)
  { id: "tr_def_regroup", label: "Regroup", group: "transition_defense", description: "Fall back into shape.", effects: { defense: 1, press: -1 } },
  { id: "tr_def_balanced", label: "Balanced Recovery", group: "transition_defense", description: "Mixed recovery.", effects: {} },
  { id: "tr_def_counterpress", label: "Counter-Press", group: "transition_defense", description: "Press immediately after loss.", effects: { press: 2, transition: 1, stamina: -1 } },
  { id: "tr_def_foul", label: "Tactical Foul", group: "transition_defense", description: "Stop counters early when needed.", effects: { defense: 1, cards: 1 } },

  // Set-piece delivery (4)
  { id: "sp_mixed", label: "Mixed Delivery", group: "set_piece_delivery", description: "Varied delivery.", effects: {} },
  { id: "sp_inswing", label: "Inswingers", group: "set_piece_delivery", description: "Curl towards goal.", effects: { set_piece: 1 } },
  { id: "sp_outswing", label: "Outswingers", group: "set_piece_delivery", description: "Curl away from keeper.", effects: { set_piece: 1 } },
  { id: "sp_short", label: "Short Routines", group: "set_piece_delivery", description: "Work a better angle.", effects: { control: 1, set_piece: 1 } },

  // Set-piece box attack (4)
  { id: "spbox_low", label: "Low Commitment", group: "set_piece_box", description: "Keep players back for safety.", effects: { defense: 1, set_piece: -1 } },
  { id: "spbox_balanced", label: "Balanced Commitment", group: "set_piece_box", description: "Standard numbers forward.", effects: {} },
  { id: "spbox_high", label: "High Commitment", group: "set_piece_box", description: "Send bodies into the box.", effects: { set_piece: 2, defense: -1 } },
  { id: "spbox_all_in", label: "All In", group: "set_piece_box", description: "Maximum aerial threat.", effects: { set_piece: 3, defense: -2 } },

  // GK distribution (4)
  { id: "gk_short", label: "Short Distribution", group: "gk_distribution", description: "Roll/pass to defenders.", effects: { control: 1 } },
  { id: "gk_mixed", label: "Mixed Distribution", group: "gk_distribution", description: "Read the situation.", effects: {} },
  { id: "gk_long", label: "Long Distribution", group: "gk_distribution", description: "Launch long balls.", effects: { direct: 1 } },
  { id: "gk_counter", label: "Quick Counter Launch", group: "gk_distribution", description: "Fast release to attackers.", effects: { transition: 1, direct: 1 } },
];

export type TacticsConfig = Record<string, string>; // groupId -> optionId

export const DEFAULT_TACTICS: TacticsConfig = {
  mentality: "mentality_balanced",
  in_possession_shape: "shape_keep_shape",
  build_up: "build_mixed",
  passing_style: "pass_standard",
  tempo: "tempo_standard",
  chance_creation: "create_mix",
  width: "width_balanced",
  pressing: "press_medium",
  defensive_line: "line_standard",
  defensive_width: "dwidth_balanced",
  marking: "mark_hybrid",
  tackling: "tackle_balanced",
  transition_attack: "tr_attack_balanced",
  transition_defense: "tr_def_balanced",
  set_piece_delivery: "sp_mixed",
  set_piece_box: "spbox_balanced",
  gk_distribution: "gk_mixed",
};

export function normalizeTactics(input: unknown): TacticsConfig {
  const obj = (input && typeof input === "object" && !Array.isArray(input)) ? (input as Record<string, unknown>) : {};
  const byGroup = new Map<string, Set<string>>();
  for (const opt of TACTIC_OPTIONS) {
    if (!byGroup.has(opt.group)) byGroup.set(opt.group, new Set());
    byGroup.get(opt.group)!.add(opt.id);
  }
  const out: TacticsConfig = { ...DEFAULT_TACTICS };
  for (const [group, value] of Object.entries(obj)) {
    if (typeof value !== "string") continue;
    const allowed = byGroup.get(group);
    if (!allowed) continue;
    if (allowed.has(value)) out[group] = value;
  }
  return out;
}

export function parseTacticsJson(raw: string | null | undefined): TacticsConfig {
  if (!raw) return { ...DEFAULT_TACTICS };
  try { return normalizeTactics(JSON.parse(raw)); } catch { return { ...DEFAULT_TACTICS }; }
}

export function tacticsToJson(config: TacticsConfig): string {
  return JSON.stringify(normalizeTactics(config));
}

export function getTacticOption(groupId: string, optionId: string): TacticOption | undefined {
  return TACTIC_OPTIONS.find((o) => o.group === groupId && o.id === optionId);
}

export function tacticsSummary(config: TacticsConfig): { label: string; group: string }[] {
  return TACTIC_GROUPS.map((g) => {
    const opt = getTacticOption(g.id, config[g.id] || DEFAULT_TACTICS[g.id]);
    return { group: g.label, label: opt?.label || "Standard" };
  });
}

export function tacticsEffectScore(config: TacticsConfig): Record<string, number> {
  const score: Record<string, number> = {};
  for (const group of TACTIC_GROUPS) {
    const opt = getTacticOption(group.id, config[group.id] || DEFAULT_TACTICS[group.id]);
    if (!opt) continue;
    for (const [k, v] of Object.entries(opt.effects)) score[k] = (score[k] || 0) + (v || 0);
  }
  return score;
}

export function countTacticOptions(): number {
  return TACTIC_OPTIONS.length;
}
