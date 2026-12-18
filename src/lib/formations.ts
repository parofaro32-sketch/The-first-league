export interface FormationSlot {
  slotIndex: number;
  position: string;
  x: number; // percent across pitch (0 = left touchline, 100 = right)
  y: number; // percent down pitch (0 = opponent goal line, 100 = own goal line)
}

export interface FormationDef {
  id: string;
  name: string;
  slots: FormationSlot[]; // 11 slots, index 0 is always GK
}

const F = (slotIndex: number, position: string, x: number, y: number): FormationSlot => ({
  slotIndex,
  position,
  x,
  y,
});

export const FORMATIONS: FormationDef[] = [
  {
    id: "4-3-3",
    name: "4-3-3",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CM", 30, 55),
      F(6, "CM", 50, 58),
      F(7, "CM", 70, 55),
      F(8, "LW", 18, 30),
      F(9, "ST", 50, 22),
      F(10, "RW", 82, 30),
    ],
  },
  {
    id: "4-2-3-1",
    name: "4-2-3-1",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CDM", 38, 60),
      F(6, "CDM", 62, 60),
      F(7, "LW", 18, 40),
      F(8, "CAM", 50, 42),
      F(9, "RW", 82, 40),
      F(10, "ST", 50, 22),
    ],
  },
  {
    id: "4-4-2",
    name: "4-4-2",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "LM", 15, 52),
      F(6, "CM", 38, 56),
      F(7, "CM", 62, 56),
      F(8, "RM", 85, 52),
      F(9, "ST", 40, 24),
      F(10, "ST", 60, 24),
    ],
  },
  {
    id: "4-1-4-1",
    name: "4-1-4-1",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CDM", 50, 62),
      F(6, "LM", 15, 44),
      F(7, "CM", 38, 48),
      F(8, "CM", 62, 48),
      F(9, "RM", 85, 44),
      F(10, "ST", 50, 22),
    ],
  },
  {
    id: "4-3-2-1",
    name: "4-3-2-1",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CM", 28, 58),
      F(6, "CM", 50, 62),
      F(7, "CM", 72, 58),
      F(8, "CAM", 38, 38),
      F(9, "CAM", 62, 38),
      F(10, "ST", 50, 20),
    ],
  },
  {
    id: "3-5-2",
    name: "3-5-2",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "CB", 25, 78),
      F(2, "CB", 50, 80),
      F(3, "CB", 75, 78),
      F(4, "LWB", 10, 52),
      F(5, "CDM", 35, 60),
      F(6, "CM", 50, 52),
      F(7, "CDM", 65, 60),
      F(8, "RWB", 90, 52),
      F(9, "ST", 40, 24),
      F(10, "ST", 60, 24),
    ],
  },
  {
    id: "3-4-3",
    name: "3-4-3",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "CB", 25, 78),
      F(2, "CB", 50, 80),
      F(3, "CB", 75, 78),
      F(4, "LM", 14, 54),
      F(5, "CM", 38, 58),
      F(6, "CM", 62, 58),
      F(7, "RM", 86, 54),
      F(8, "LW", 20, 28),
      F(9, "ST", 50, 22),
      F(10, "RW", 80, 28),
    ],
  },
  {
    id: "3-4-2-1",
    name: "3-4-2-1",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "CB", 25, 78),
      F(2, "CB", 50, 80),
      F(3, "CB", 75, 78),
      F(4, "LM", 14, 56),
      F(5, "CM", 38, 60),
      F(6, "CM", 62, 60),
      F(7, "RM", 86, 56),
      F(8, "CAM", 38, 38),
      F(9, "CAM", 62, 38),
      F(10, "ST", 50, 20),
    ],
  },
  {
    id: "5-3-2",
    name: "5-3-2",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LWB", 10, 68),
      F(2, "CB", 30, 78),
      F(3, "CB", 50, 80),
      F(4, "CB", 70, 78),
      F(5, "RWB", 90, 68),
      F(6, "CM", 30, 52),
      F(7, "CM", 50, 56),
      F(8, "CM", 70, 52),
      F(9, "ST", 40, 24),
      F(10, "ST", 60, 24),
    ],
  },
  {
    id: "5-4-1",
    name: "5-4-1",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LWB", 10, 68),
      F(2, "CB", 30, 78),
      F(3, "CB", 50, 80),
      F(4, "CB", 70, 78),
      F(5, "RWB", 90, 68),
      F(6, "LM", 18, 48),
      F(7, "CM", 40, 54),
      F(8, "CM", 60, 54),
      F(9, "RM", 82, 48),
      F(10, "ST", 50, 24),
    ],
  },
  {
    id: "4-5-1",
    name: "4-5-1",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "LM", 12, 46),
      F(6, "CM", 32, 54),
      F(7, "CM", 50, 58),
      F(8, "CM", 68, 54),
      F(9, "RM", 88, 46),
      F(10, "ST", 50, 24),
    ],
  },
  {
    id: "4-2-2-2",
    name: "4-2-2-2",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CDM", 38, 60),
      F(6, "CDM", 62, 60),
      F(7, "LAM", 30, 40),
      F(8, "RAM", 70, 40),
      F(9, "ST", 40, 22),
      F(10, "ST", 60, 22),
    ],
  },
  {
    id: "4-3-1-2",
    name: "4-3-1-2",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CM", 25, 56),
      F(6, "CM", 50, 60),
      F(7, "CM", 75, 56),
      F(8, "CAM", 50, 40),
      F(9, "ST", 40, 22),
      F(10, "ST", 60, 22),
    ],
  },
  {
    id: "4-1-2-1-2",
    name: "4-1-2-1-2 (Diamond)",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CDM", 50, 64),
      F(6, "LM", 28, 50),
      F(7, "RM", 72, 50),
      F(8, "CAM", 50, 38),
      F(9, "ST", 40, 22),
      F(10, "ST", 60, 22),
    ],
  },
  {
    id: "3-1-4-2",
    name: "3-1-4-2",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "CB", 25, 78),
      F(2, "CB", 50, 80),
      F(3, "CB", 75, 78),
      F(4, "CDM", 50, 62),
      F(5, "LM", 12, 46),
      F(6, "CM", 38, 50),
      F(7, "CM", 62, 50),
      F(8, "RM", 88, 46),
      F(9, "ST", 40, 24),
      F(10, "ST", 60, 24),
    ],
  },
  {
    id: "3-2-4-1",
    name: "3-2-4-1",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "CB", 25, 78),
      F(2, "CB", 50, 80),
      F(3, "CB", 75, 78),
      F(4, "CDM", 38, 62),
      F(5, "CDM", 62, 62),
      F(6, "LM", 12, 42),
      F(7, "CAM", 38, 42),
      F(8, "CAM", 62, 42),
      F(9, "RM", 88, 42),
      F(10, "ST", 50, 22),
    ],
  },
  {
    id: "4-2-4",
    name: "4-2-4",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CM", 38, 56),
      F(6, "CM", 62, 56),
      F(7, "LW", 14, 30),
      F(8, "ST", 38, 22),
      F(9, "ST", 62, 22),
      F(10, "RW", 86, 30),
    ],
  },
  {
    id: "4-3-3-hold",
    name: "4-3-3 Holding",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CDM", 50, 62),
      F(6, "CM", 32, 52),
      F(7, "CM", 68, 52),
      F(8, "LW", 18, 28),
      F(9, "ST", 50, 22),
      F(10, "RW", 82, 28),
    ],
  },
  {
    id: "4-3-3-attack",
    name: "4-3-3 Attack",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CM", 35, 58),
      F(6, "CM", 65, 58),
      F(7, "CAM", 50, 44),
      F(8, "LW", 18, 26),
      F(9, "ST", 50, 20),
      F(10, "RW", 82, 26),
    ],
  },
  {
    id: "5-2-3",
    name: "5-2-3",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LWB", 10, 68),
      F(2, "CB", 30, 78),
      F(3, "CB", 50, 80),
      F(4, "CB", 70, 78),
      F(5, "RWB", 90, 68),
      F(6, "CM", 38, 54),
      F(7, "CM", 62, 54),
      F(8, "LW", 20, 28),
      F(9, "ST", 50, 22),
      F(10, "RW", 80, 28),
    ],
  },
  {
    id: "4-4-2-diamond",
    name: "4-4-2 Diamond",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "LB", 15, 74),
      F(2, "CB", 38, 78),
      F(3, "CB", 62, 78),
      F(4, "RB", 85, 74),
      F(5, "CDM", 50, 62),
      F(6, "LM", 26, 48),
      F(7, "RM", 74, 48),
      F(8, "CAM", 50, 38),
      F(9, "ST", 40, 22),
      F(10, "ST", 60, 22),
    ],
  },
  {
    id: "3-4-1-2",
    name: "3-4-1-2",
    slots: [
      F(0, "GK", 50, 90),
      F(1, "CB", 25, 78),
      F(2, "CB", 50, 80),
      F(3, "CB", 75, 78),
      F(4, "LM", 14, 54),
      F(5, "CM", 38, 58),
      F(6, "CM", 62, 58),
      F(7, "RM", 86, 54),
      F(8, "CAM", 50, 40),
      F(9, "ST", 40, 22),
      F(10, "ST", 60, 22),
    ],
  },
];

export const DEFAULT_FORMATION_ID = "4-3-3";

export function getFormation(id: string): FormationDef {
  return FORMATIONS.find((f) => f.id === id) ?? FORMATIONS[0];
}

export function formationOptions(): Array<{ id: string; name: string }> {
  return FORMATIONS.map((f) => ({ id: f.id, name: f.name }));
}

// Maps a formation slot position label to the player position categories that fit it.
const POSITION_FIT: Record<string, string[]> = {
  GK: ["GK"],
  LB: ["LB", "LWB"],
  RB: ["RB", "RWB"],
  CB: ["CB"],
  LWB: ["LB", "LWB", "LM"],
  RWB: ["RB", "RWB", "RM"],
  CDM: ["CDM", "CM"],
  CM: ["CM", "CDM", "CAM"],
  CAM: ["CAM", "CM"],
  LM: ["LM", "LW", "LB", "CAM"],
  RM: ["RM", "RW", "RB", "CAM"],
  LW: ["LW", "LM", "ST", "CAM"],
  RW: ["RW", "RM", "ST", "CAM"],
  ST: ["ST", "CAM"],
  LAM: ["CAM", "LW", "LM", "ST"],
  RAM: ["CAM", "RW", "RM", "ST"],
};

export function slotAcceptsPosition(slotPosition: string, playerMain: string, playerSecondary: string): number {
  // Higher score = better fit. 0 = not ideal but allowed (we allow any outfield in any outfield slot as fallback).
  const fit = POSITION_FIT[slotPosition] || [slotPosition];
  if (slotPosition === "GK") return playerMain === "GK" ? 100 : 0;
  if (playerMain === "GK") return 0;
  if (fit.includes(playerMain)) return 100;
  if (fit.includes(playerSecondary)) return 70;
  // generic outfield fallback
  return 10;
}
