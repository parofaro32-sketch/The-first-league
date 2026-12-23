"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";
import { AppShell } from "@/components/AppShell";
import { FORMATIONS, getFormation, DEFAULT_FORMATION_ID } from "@/lib/formations";
import { DEFAULT_TACTICS, TACTIC_GROUPS, TACTIC_OPTIONS, normalizeTactics, type TacticsConfig } from "@/lib/tactics";

type Player = {
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  age: number;
  nationality: string;
  ovr: number;
  mainPosition: string;
  secondaryPosition: string;
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  goalkeeping: number;
  playstyles?: string[];
};

type SlotData = {
  playerId: string;
  slotType: "STARTER" | "BENCH";
  slotIndex: number;
  position: string;
  customX: number | null;
  customY: number | null;
};

const LINEUP_BACKUP_KEY = "pd_lineup_backup_v1";

type LineupBackup = {
  clubId: string;
  formation: string;
  tactics?: TacticsConfig;
  captainPlayerId?: string | null;
  starters: Array<{ slotIndex: number; playerId: string; customX: number | null; customY: number | null }>;
  bench: Array<{ slotIndex: number; playerId: string }>;
  savedAt: number;
  v: 1;
};

function loadLineupBackup(clubId: string): LineupBackup | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(LINEUP_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1 || parsed.clubId !== clubId) return null;
    if (!Array.isArray(parsed.starters) || !Array.isArray(parsed.bench) || typeof parsed.formation !== "string") return null;
    return parsed as LineupBackup;
  } catch {
    return null;
  }
}

function saveLineupBackup(clubId: string, formation: string, starters: StarterAssignment[], bench: BenchAssignment[], tactics?: TacticsConfig, captainPlayerId?: string | null) {
  if (typeof window === "undefined") return;
  try {
    const payload: LineupBackup = {
      clubId,
      formation,
      tactics: normalizeTactics(tactics || DEFAULT_TACTICS),
      starters: starters.map((s) => ({ slotIndex: s.slotIndex, playerId: s.playerId, customX: s.customX ?? null, customY: s.customY ?? null })),
      bench: bench.map((b, idx) => ({ slotIndex: idx, playerId: b.playerId })),
      savedAt: Date.now(),
      v: 1,
    };
    localStorage.setItem(LINEUP_BACKUP_KEY, JSON.stringify(payload));
  } catch {}
}

function lineupSignature(formation: string, starters: Array<{slotIndex:number;playerId:string;customX?:number|null;customY?:number|null}>, bench: Array<{slotIndex:number;playerId:string}>) {
  const s = [...starters].sort((a,b)=>a.slotIndex-b.slotIndex).map(x=>`${x.slotIndex}:${x.playerId}:${x.customX ?? ""}:${x.customY ?? ""}`).join("|");
  const b = [...bench].sort((a,b)=>a.slotIndex-b.slotIndex).map(x=>`${x.slotIndex}:${x.playerId}`).join("|");
  return `${formation}::${s}::${b}`;
}

type LineupPayload = {
  user: { id: string; username: string | null; managerName?: string | null };
  club: {
    id: string;
    name: string;
    abbreviation: string;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    badgeShape: string;
    serverId: string;
    serverName: string;
  };
  players: Player[];
  lineup: { formation: string; updatedAt: string; slots: SlotData[] } | null;
};

type StarterAssignment = {
  slotIndex: number;
  playerId: string;
  customX: number | null;
  customY: number | null;
};

type BenchAssignment = {
  slotIndex: number;
  playerId: string;
};

type Selection =
  | { type: "starter"; slotIndex: number }
  | { type: "bench"; slotIndex: number }
  | null;

export default function LineupEditorPage() {
  const router = useRouter();
  const [payload, setPayload] = useState<LineupPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formationId, setFormationId] = useState(DEFAULT_FORMATION_ID);
  const [tactics, setTactics] = useState<TacticsConfig>({ ...DEFAULT_TACTICS });
  const [tacticsTab, setTacticsTab] = useState<"formation" | "tactics">("formation");
  const [captainPlayerId, setCaptainPlayerId] = useState<string | null>(null);
  const [starters, setStarters] = useState<StarterAssignment[]>([]);
  const [bench, setBench] = useState<BenchAssignment[]>([]);
  const [selection, setSelection] = useState<Selection>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: "error" | "success"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);

  // Drag state for moving players on pitch
  const pitchRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    slotIndex: number;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const [draggingSlot, setDraggingSlot] = useState<number | null>(null);

  const load = useCallback(async (attempt = 0): Promise<void> => {
    if (attempt === 0) setError(null);
    try {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 20000);
      const res = await fetch("/api/lineup", { cache: "no-store", signal: ac.signal }).finally(() => clearTimeout(t));
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes ? await meRes.json().catch(() => null) : null;
          if (meRes && meRes.ok && !meJson?.user) {
            throw new Error("Your session is not active. Please sign in again.");
          }
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
            return load(attempt + 1);
          }
          throw new Error("Could not confirm your session. Please retry.");
        }
        if (json.error === "NO_CLUB") {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
          if (meRes && meRes.ok && meJson?.user && !meJson.user.club) {
            throw new Error("No club is linked to this account. Choose a club first.");
          }
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
            return load(attempt + 1);
          }
          throw new Error("Your club could not be loaded right now. Please retry.");
        }
        if (res.status >= 500 && attempt < 3) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          return load(attempt + 1);
        }
        const detail = json.detail ? ` (${json.detail})` : "";
        throw new Error((json.error || "Failed to load lineup.") + detail);
      }
      const data = json as LineupPayload;
      setPayload(data);
      hydrateFromPayload(data);
    } catch (e) {
      if (attempt < 3 && !(e instanceof Error && (e.message.includes("not active") || e.message.includes("No club is linked")))) {
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        return load(attempt + 1);
      }
      setError(e instanceof Error ? e.message : "Failed to load lineup.");
    } finally {
      if (attempt === 0 || true) setLoading(false);
    }
  }, [router]);

  function hydrateFromPayload(data: LineupPayload) {
    const serverFormation = getFormation(data.lineup?.formation || DEFAULT_FORMATION_ID);
    const slots = data.lineup?.slots ?? [];
    const starterSlots: StarterAssignment[] = serverFormation.slots.map((fs) => {
      const found = slots.find((s) => s.slotType === "STARTER" && s.slotIndex === fs.slotIndex);
      return {
        slotIndex: fs.slotIndex,
        playerId: found?.playerId ?? "",
        customX: found?.customX ?? null,
        customY: found?.customY ?? null,
      };
    });
    // If any starter missing (shouldn't happen), fill from unassigned.
    const assigned = new Set(starterSlots.map((s) => s.playerId).filter(Boolean));
    const allIds = data.players.map((p) => p.id);
    const unassigned = allIds.filter((id) => !assigned.has(id));
    for (const s of starterSlots) {
      if (!s.playerId && unassigned.length > 0) {
        s.playerId = unassigned.shift()!;
      }
    }

    const assignedAfter = new Set(starterSlots.map((s) => s.playerId));
    const benchPlayers = allIds.filter((id) => !assignedAfter.has(id));
    // Preserve bench order from saved slots when possible.
    const savedBench = slots
      .filter((s) => s.slotType === "BENCH")
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((s) => s.playerId)
      .filter((id) => benchPlayers.includes(id));
    const benchLimit = Math.max(0, allIds.length - 11);
    const remainingBench = benchPlayers.filter((id) => !savedBench.includes(id));
    const serverBenchIds = [...savedBench, ...remainingBench].slice(0, benchLimit);
    const benchSlots: BenchAssignment[] = serverBenchIds.map((playerId, idx) => ({ slotIndex: idx, playerId }));

    // If somehow short, fill from anyone not used.
    const used = new Set([...starterSlots.map((s) => s.playerId), ...benchSlots.map((b) => b.playerId)]);
    for (const id of allIds) {
      if (used.has(id)) continue;
      if (starterSlots.some((s) => !s.playerId)) {
        const slot = starterSlots.find((s) => !s.playerId)!;
        slot.playerId = id;
      } else if (benchSlots.length < benchLimit) {
        benchSlots.push({ slotIndex: benchSlots.length, playerId: id });
      }
      used.add(id);
    }

    let finalFormation = serverFormation.id;
    let finalStarters = starterSlots;
    let finalBench = benchSlots;
    let finalTactics = normalizeTactics((data.lineup as any)?.tactics || DEFAULT_TACTICS);
    let finalCaptain: string | null = (data.lineup as any)?.captainPlayerId ?? null;
    let restoredFromBackup = false;

    // No-DB fallback: restore last saved lineup from local backup when server state
    // is missing/reset (common on ephemeral /tmp DB) or differs from user's last save.
    try {
      const backup = loadLineupBackup(data.club.id);
      if (backup) {
        const validIds = new Set(allIds);
        const backupStarterOk = Array.isArray(backup.starters) && backup.starters.length === 11 && backup.starters.every((x) => validIds.has(x.playerId));
        const backupBenchIds = Array.isArray(backup.bench) ? backup.bench.map((b) => b.playerId).filter((id) => validIds.has(id)) : [];
        const backupAll = new Set([...backup.starters.map((x: any) => x.playerId), ...backupBenchIds]);
        const samePlayerSet = backupStarterOk && backupAll.size === allIds.length && allIds.every((id) => backupAll.has(id));
        if (samePlayerSet) {
          const backupFormation = getFormation(backup.formation || DEFAULT_FORMATION_ID);
          const backupStarters: StarterAssignment[] = backupFormation.slots.map((fs) => {
            const found = backup.starters.find((x: any) => Number(x.slotIndex) === fs.slotIndex);
            return {
              slotIndex: fs.slotIndex,
              playerId: found?.playerId ?? starterSlots.find((s) => s.slotIndex === fs.slotIndex)?.playerId ?? "",
              customX: typeof found?.customX === "number" ? found.customX : null,
              customY: typeof found?.customY === "number" ? found.customY : null,
            };
          });
          const usedBackup = new Set(backupStarters.map((x) => x.playerId));
          const benchOrdered = [
            ...backupBenchIds.filter((id) => !usedBackup.has(id)),
            ...allIds.filter((id) => !usedBackup.has(id) && !backupBenchIds.includes(id)),
          ].slice(0, benchLimit);
          const backupBench: BenchAssignment[] = benchOrdered.map((playerId, idx) => ({ slotIndex: idx, playerId }));

          const serverSig = lineupSignature(serverFormation.id, starterSlots, benchSlots);
          const backupSig = lineupSignature(backupFormation.id, backupStarters, backupBench);
          const serverTactics = JSON.stringify(normalizeTactics((data.lineup as any)?.tactics || DEFAULT_TACTICS));
          const backupTactics = JSON.stringify(normalizeTactics(backup.tactics || (data.lineup as any)?.tactics || DEFAULT_TACTICS));
          const tacticsDiffer = serverTactics !== backupTactics;
          const captainDiffer = ((data.lineup as any)?.captainPlayerId ?? null) !== (backup.captainPlayerId ?? null);

          if (serverSig !== backupSig || tacticsDiffer || captainDiffer) {
            finalFormation = serverSig !== backupSig ? backupFormation.id : finalFormation;
            finalStarters = serverSig !== backupSig ? backupStarters : finalStarters;
            finalBench = serverSig !== backupSig ? backupBench : finalBench;
            finalTactics = normalizeTactics(backup.tactics || finalTactics);
            if (backup.captainPlayerId === null || typeof backup.captainPlayerId === "string") {
              finalCaptain = backup.captainPlayerId ?? finalCaptain;
            }
            restoredFromBackup = true;
          }
        }
      }
    } catch {
      // ignore backup restore errors
    }

    setTactics(finalTactics);
    setFormationId(finalFormation);
    setStarters(finalStarters);
    setBench(finalBench);
    setCaptainPlayerId(finalCaptain);
    setSelection(null);
    setDirty(false);

    // If we restored from local backup (ephemeral DB reset case), push it back to server silently.
    if (restoredFromBackup) {
      setNotice({ type: "success", text: "Recovered your last saved lineup from local backup (no-DB protection)." });
      void (async () => {
        try {
          const ac = new AbortController();
          const t = setTimeout(() => ac.abort(), 15000);
          const res = await fetch("/api/lineup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              formation: finalFormation,
              tactics: finalTactics,
              captainPlayerId: finalCaptain,
              starters: finalStarters.map((s) => ({ slotIndex: s.slotIndex, playerId: s.playerId, customX: s.customX, customY: s.customY })),
              bench: finalBench.map((b, idx) => ({ slotIndex: idx, playerId: b.playerId })),
            }),
            signal: ac.signal,
          }).finally(() => clearTimeout(t));
          if (res.ok) {
            // keep local backup as-is
          }
        } catch {
          // silent
        }
      })();
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  const playersById = useMemo(() => {
    const map = new Map<string, Player>();
    for (const p of payload?.players ?? []) map.set(p.id, p);
    return map;
  }, [payload]);

  const formation = useMemo(() => getFormation(formationId), [formationId]);

  // No-DB resilience: persist any lineup change locally (draft + last-known-good)
  // so ephemeral /tmp DB resets or reloads do not lose the manager's setup.
  useEffect(() => {
    if (loading) return;
    if (!payload?.club?.id) return;
    if (!starters || starters.length !== 11) return;
    const allIds = new Set((payload.players || []).map((p) => p.id));
    if (starters.some((s) => !s.playerId || !allIds.has(s.playerId))) return;
    try {
      saveLineupBackup(payload.club.id, formationId, starters, bench, tactics, captainPlayerId);
    } catch {}
  }, [loading, payload?.club?.id, payload?.players, formationId, starters, bench, tactics, captainPlayerId]);

  useEffect(() => {
    if (!captainPlayerId) return;
    if (!starters.some((s) => s.playerId === captainPlayerId)) setCaptainPlayerId(null);
  }, [starters, captainPlayerId]);

  function handleFormationChange(newFormationId: string) {
    const next = getFormation(newFormationId);
    setFormationId(next.id);
    // Keep the same 11 players assigned by slotIndex. Reposition to new formation defaults (clear custom).
    setStarters((prev) => {
      const bySlot = new Map(prev.map((s) => [s.slotIndex, s]));
      return next.slots.map((slot) => {
        const existing = bySlot.get(slot.slotIndex);
        return {
          slotIndex: slot.slotIndex,
          playerId: existing?.playerId ?? "",
          customX: null,
          customY: null,
        };
      });
    });
    setSelection(null);
    setDirty(true);
    setNotice(null);
  }

  function swapStarterWithStarter(aIndex: number, bIndex: number) {
    if (aIndex === bIndex) return;
    const formationDef = getFormation(formationId);
    const slotA = formationDef.slots.find((s) => s.slotIndex === aIndex);
    const slotB = formationDef.slots.find((s) => s.slotIndex === bIndex);
    const starterA = starters.find((s) => s.slotIndex === aIndex);
    const starterB = starters.find((s) => s.slotIndex === bIndex);
    if (!slotA || !slotB || !starterA || !starterB) return;
    const playerA = playersById.get(starterA.playerId);
    const playerB = playersById.get(starterB.playerId);
    if (!playerA || !playerB) return;

    // Enforce GK slot rules.
    if (slotA.position === "GK" && playerB.mainPosition !== "GK") {
      setNotice({ type: "error", text: "The goalkeeper slot must be filled by a goalkeeper." });
      return;
    }
    if (slotB.position === "GK" && playerA.mainPosition !== "GK") {
      setNotice({ type: "error", text: "The goalkeeper slot must be filled by a goalkeeper." });
      return;
    }
    if (slotA.position !== "GK" && playerB.mainPosition === "GK") {
      setNotice({ type: "error", text: "A goalkeeper can only be placed in the GK slot." });
      return;
    }
    if (slotB.position !== "GK" && playerA.mainPosition === "GK") {
      setNotice({ type: "error", text: "A goalkeeper can only be placed in the GK slot." });
      return;
    }

    setStarters((prev) => {
      const next = prev.map((s) => ({ ...s }));
      const a = next.find((s) => s.slotIndex === aIndex);
      const b = next.find((s) => s.slotIndex === bIndex);
      if (!a || !b) return prev;
      // Swap player assignments; keep slot coordinates (so players trade positions on pitch).
      const tmpId = a.playerId;
      a.playerId = b.playerId;
      b.playerId = tmpId;
      return next;
    });
    setDirty(true);
    setNotice(null);
  }

  function swapStarterWithBench(starterSlotIndex: number, benchSlotIndex: number) {
    const formationDef = getFormation(formationId);
    const targetSlot = formationDef.slots.find((s) => s.slotIndex === starterSlotIndex);
    const starter = starters.find((s) => s.slotIndex === starterSlotIndex);
    const benchEntry = bench.find((b) => b.slotIndex === benchSlotIndex);
    if (!targetSlot || !starter || !benchEntry) return;

    const starterPlayer = playersById.get(starter.playerId);
    const benchPlayer = playersById.get(benchEntry.playerId);
    if (!starterPlayer || !benchPlayer) return;

    if (targetSlot.position === "GK" && benchPlayer.mainPosition !== "GK") {
      setNotice({ type: "error", text: "The goalkeeper slot must be filled by a goalkeeper." });
      return;
    }
    if (targetSlot.position !== "GK" && benchPlayer.mainPosition === "GK") {
      setNotice({ type: "error", text: "A goalkeeper can only be placed in the GK slot." });
      return;
    }

    setStarters((prev) =>
      prev.map((s) => (s.slotIndex === starterSlotIndex ? { ...s, playerId: benchEntry.playerId } : s))
    );
    setBench((prev) =>
      prev.map((b) => (b.slotIndex === benchSlotIndex ? { ...b, playerId: starter.playerId } : b))
    );
    setDirty(true);
    setNotice(null);
  }

  function handleStarterClick(slotIndex: number) {
    if (dragRef.current?.moved) return;
    setNotice(null);
    if (!selection) {
      setSelection({ type: "starter", slotIndex });
      return;
    }
    if (selection.type === "starter") {
      if (selection.slotIndex === slotIndex) {
        setSelection(null);
      } else {
        // Swap two starters (positions/assignments)
        swapStarterWithStarter(selection.slotIndex, slotIndex);
        setSelection(null);
      }
      return;
    }
    // bench selected -> swap into this starter slot
    swapStarterWithBench(slotIndex, selection.slotIndex);
    setSelection(null);
  }

  function handleBenchClick(benchSlotIndex: number) {
    setNotice(null);
    if (!selection) {
      setSelection({ type: "bench", slotIndex: benchSlotIndex });
      return;
    }
    if (selection.type === "bench") {
      if (selection.slotIndex === benchSlotIndex) {
        setSelection(null);
      } else {
        // swap two bench players
        setBench((prev) => {
          const next = prev.map((b) => ({ ...b }));
          const a = next.find((b) => b.slotIndex === selection.slotIndex);
          const b = next.find((b) => b.slotIndex === benchSlotIndex);
          if (!a || !b) return prev;
          const tmp = a.playerId;
          a.playerId = b.playerId;
          b.playerId = tmp;
          return next;
        });
        setDirty(true);
        setSelection(null);
      }
      return;
    }
    // starter selected -> swap with this bench player
    swapStarterWithBench(selection.slotIndex, benchSlotIndex);
    setSelection(null);
  }

  function getStarterPosition(slotIndex: number): { x: number; y: number } {
    const slotDef = formation.slots.find((s) => s.slotIndex === slotIndex);
    const starter = starters.find((s) => s.slotIndex === slotIndex);
    return {
      x: starter?.customX ?? slotDef?.x ?? 50,
      y: starter?.customY ?? slotDef?.y ?? 50,
    };
  }

  function onMarkerPointerDown(e: React.PointerEvent, slotIndex: number) {
    // Only primary button
    if (e.button !== 0) return;
    const pos = getStarterPosition(slotIndex);
    dragRef.current = {
      slotIndex,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
    setDraggingSlot(slotIndex);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onMarkerPointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rect = pitchRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dxPx = e.clientX - drag.startX;
    const dyPx = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dxPx, dyPx) < 6) return;
    drag.moved = true;
    const dx = (dxPx / rect.width) * 100;
    const dy = (dyPx / rect.height) * 100;
    const nextX = Math.min(95, Math.max(5, drag.originX + dx));
    const nextY = Math.min(96, Math.max(4, drag.originY + dy));
    setStarters((prev) =>
      prev.map((s) => (s.slotIndex === drag.slotIndex ? { ...s, customX: nextX, customY: nextY } : s))
    );
    setDirty(true);
  }

  function onMarkerPointerUp(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    // If moved, keep custom position. If not moved, treat as click.
    const wasMoved = drag.moved;
    dragRef.current = null;
    setDraggingSlot(null);
    if (!wasMoved) {
      handleStarterClick(drag.slotIndex);
    }
  }

  function resetPositions() {
    setStarters((prev) => prev.map((s) => ({ ...s, customX: null, customY: null })));
    setDirty(true);
    setNotice({ type: "success", text: "Player positions reset to the formation defaults (not saved yet)." });
  }

  function autoFillBenchOrder() {
    // Sort bench by GK first then OVR desc
    setBench((prev) => {
      const sorted = [...prev].sort((a, b) => {
        const pa = playersById.get(a.playerId);
        const pb = playersById.get(b.playerId);
        if (!pa || !pb) return 0;
        if (pa.mainPosition === "GK" && pb.mainPosition !== "GK") return -1;
        if (pb.mainPosition === "GK" && pa.mainPosition !== "GK") return 1;
        return pb.ovr - pa.ovr;
      });
      return sorted.map((b, idx) => ({ ...b, slotIndex: idx }));
    });
    setDirty(true);
  }

  async function saveLineup() {
    setNotice(null);
    // Basic client-side validation
    if (starters.length !== 11) {
      setNotice({ type: "error", text: "Starting XI must contain exactly 11 players." });
      return;
    }
    const ids = new Set<string>();
    for (const s of starters) {
      if (!s.playerId) { setNotice({ type: "error", text: "Every starting slot must have a player." }); return; }
      if (ids.has(s.playerId)) { setNotice({ type: "error", text: "Duplicate player detected in starting XI." }); return; }
      ids.add(s.playerId);
    }
    for (const b of bench) {
      if (!b.playerId) { setNotice({ type: "error", text: "Every bench slot must have a player." }); return; }
      if (ids.has(b.playerId)) { setNotice({ type: "error", text: "Duplicate player detected in lineup." }); return; }
      ids.add(b.playerId);
    }
    const expectedTotal = (payload?.players.length ?? 0);
    if (ids.size !== expectedTotal) {
      setNotice({ type: "error", text: `Lineup must include every player in your current squad (${expectedTotal}).` });
      return;
    }

    // GK check
    const formationDef = getFormation(formationId);
    const gkSlot = formationDef.slots.find((s) => s.position === "GK");
    const gkStarter = starters.find((s) => s.slotIndex === gkSlot?.slotIndex);
    const gkPlayer = gkStarter ? playersById.get(gkStarter.playerId) : null;
    if (!gkPlayer || gkPlayer.mainPosition !== "GK") {
      setNotice({ type: "error", text: "The GK slot must be filled by a goalkeeper." });
      return;
    }
    const gkCount = starters.filter((s) => playersById.get(s.playerId)?.mainPosition === "GK").length;
    if (gkCount !== 1) {
      setNotice({ type: "error", text: "Starting XI must contain exactly one goalkeeper." });
      return;
    }

    // No-DB resilience: persist intended lineup locally before/around server save.
    try { if (payload?.club?.id) saveLineupBackup(payload.club.id, formationId, starters, bench, tactics); } catch {}

    setSaving(true);
    const ac = new AbortController();
    const timeout = setTimeout(() => ac.abort(), 30000);
    try {
      const res = await fetch("/api/lineup", {
        signal: ac.signal,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formation: formationId,
          tactics,
          starters: starters.map((s) => ({
            slotIndex: s.slotIndex,
            playerId: s.playerId,
            customX: s.customX,
            customY: s.customY,
          })),
          bench: bench.map((b, idx) => ({ slotIndex: idx, playerId: b.playerId })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: "error", text: (json.error || "Failed to save lineup to server.") + " Your changes were saved locally on this device." });
        return;
      }
      setDirty(false);
      setNotice({ type: "success", text: "Lineup saved successfully." });
      void import("@/lib/client-recovery").then((m) => m.fetchAndStoreStateBackup()).catch(() => {});
      try { if (payload?.club?.id) saveLineupBackup(payload.club.id, formationId, starters, bench, tactics, captainPlayerId); } catch {}
      // Refresh to reflect persisted state
      setPayload((prev) => prev ? {
        ...prev,
        lineup: {
          formation: formationId,
          updatedAt: json.lineup?.updatedAt || new Date().toISOString(),
          slots: [
            ...starters.map((s) => ({
              playerId: s.playerId,
              slotType: "STARTER" as const,
              slotIndex: s.slotIndex,
              position: getFormation(formationId).slots.find((fs) => fs.slotIndex === s.slotIndex)?.position || "UNK",
              customX: s.customX,
              customY: s.customY,
            })),
            ...bench.map((b, idx) => ({
              playerId: b.playerId,
              slotType: "BENCH" as const,
              slotIndex: idx,
              position: playersById.get(b.playerId)?.mainPosition || "SUB",
              customX: null,
              customY: null,
            })),
          ],
        },
      } : prev);
    } catch (e: any) {
      const msg = e?.name === "AbortError"
        ? "Saving took too long. Your changes were saved locally on this device and will be restored automatically."
        : "Network/server error while saving lineup. Your changes were saved locally on this device and will be restored automatically.";
      setNotice({ type: "error", text: msg });
    } finally {
      clearTimeout(timeout);
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center px-5">
        <div className="text-center">
          <div className="spinner mx-auto" />
          <p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading tactical board</p>
          <p className="mt-2 text-sm text-[#7f8c98]">Setting up your formation...</p>
        </div>
      </main>
    );
  }

  if (error || !payload) {
    const needsSignIn = (error || "").toLowerCase().includes("sign in");
    const noClub = (error || "").toLowerCase().includes("no club");
    return (
      <main className="min-h-screen flex items-center justify-center px-5">
        <div className="panel max-w-lg w-full p-8 text-center rounded-2xl">
          <p className="page-kicker justify-center">Tactical Board</p>
          <p className="font-display mt-4 text-3xl font-700 uppercase text-[#f3f6f8]">Lineup unavailable</p>
          <p className="mt-3 text-sm leading-7 text-[#ffb0aa]">{error || "Something went wrong."}</p>
          <div className="mt-6 flex justify-center gap-3 flex-wrap">
            <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => { setLoading(true); load(); }}>Retry</button>
            {needsSignIn ? (
              <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/login?next=/dashboard/lineup")}>Sign in</button>
            ) : noClub ? (
              <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/servers")}>Choose a club</button>
            ) : (
              <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard")}>Dashboard</button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const club = payload.club;
  const selectedStarterPlayer = selection?.type === "starter" ? playersById.get(starters.find(s => s.slotIndex === selection.slotIndex)?.playerId || "") : null;
  const selectedBenchPlayer = selection?.type === "bench" ? playersById.get(bench.find(b => b.slotIndex === selection.slotIndex)?.playerId || "") : null;
  const selectedPlayer = selectedStarterPlayer || selectedBenchPlayer || null;
  const managerName = payload.user.managerName || payload.user.username || "Manager";
  const startersCount = starters.filter(s => s.playerId).length;


  return (
    <AppShell active="tactics">
      <div className="mx-auto max-w-[1760px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Tactical Board</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Matchday Setup</h1>
              <p className="page-sub mt-4 max-w-3xl">
                Shape your XI, set the formation, and fine-tune positions. Click two players to swap. Drag markers to adjust positioning. Save when the plan is ready.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-4 py-3">
                <label className="stat-label" htmlFor="formation-select">Formation</label>
                <select
                  id="formation-select"
                  className="bg-transparent font-display text-lg font-700 uppercase tracking-[0.04em] text-[#f3f6f8] outline-none cursor-pointer"
                  value={formationId}
                  onChange={(e) => handleFormationChange(e.target.value)}
                >
                  {FORMATIONS.map((f) => (
                    <option key={f.id} value={f.id} style={{ color: "#111" }}>{f.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/25 px-4 py-3">
                <label className="stat-label" htmlFor="captain-select">Captain</label>
                <select
                  id="captain-select"
                  className="bg-transparent text-sm font-semibold text-[#f3f6f8] outline-none cursor-pointer max-w-[180px]"
                  value={captainPlayerId || ""}
                  onChange={(e) => { setCaptainPlayerId(e.target.value || null); setDirty(true); }}
                >
                  <option value="" style={{ color: "#111" }}>Select captain</option>
                  {starters.map((st) => {
                    const p = playersById.get(st.playerId);
                    if (!p) return null;
                    return <option key={st.playerId} value={st.playerId} style={{ color: "#111" }}>{p.name}</option>;
                  })}
                </select>
              </div>
              <button className="btn-secondary px-4 py-3 text-[12px]" onClick={resetPositions} type="button">Reset positions</button>
              <button className="btn-primary px-5 py-3 text-[12px]" onClick={saveLineup} disabled={saving}>
                {saving ? "Saving..." : dirty ? "Save lineup •" : "Save lineup"}
              </button>
            </div>
          </div>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="stat-block">
            <p className="stat-label">Formation</p>
            <p className="stat-value stat-value-gold mt-2">{formation.name}</p>
          </div>
          <div className="stat-block">
            <p className="stat-label">Starting XI</p>
            <p className="stat-value mt-2">{startersCount}<span className="text-[#6f7c8a] text-xl">/11</span></p>
          </div>
          <div className="stat-block">
            <p className="stat-label">Bench</p>
            <p className="stat-value mt-2">{bench.length}<span className="text-[#6f7c8a] text-xl">/{Math.max(0, (payload?.players.length ?? 0) - 11)}</span></p>
          </div>
          <div className="stat-block">
            <p className="stat-label">Captain</p>
            <p className="stat-value mt-2 text-[1.1rem] truncate">{captainPlayerId ? (playersById.get(captainPlayerId)?.name || "Selected") : "Not set"}</p>
          </div>
          <div className="stat-block">
            <p className="stat-label">Status</p>
            <p className={`stat-value mt-2 ${dirty ? "text-[#f5c86a]" : "text-[#7ee6c3]"}`}>{dirty ? "Unsaved" : "Saved"}</p>
          </div>
        </div>

        {notice && (
          <div className={`mb-5 notice ${notice.type === "error" ? "notice-error" : "notice-success"}`}>
            {notice.text}
          </div>
        )}

        <div className="mb-5 flex flex-wrap gap-2">
          <button
            type="button"
            className={`px-4 py-2.5 rounded-lg text-[12px] font-display tracking-[0.08em] uppercase border transition ${tacticsTab === "formation" ? "bg-[#f5c86a]/15 border-[#f5c86a]/35 text-[#f5d37a]" : "bg-white/[0.03] border-white/10 text-[#aab6c3] hover:text-[#f3f6f8]"}`}
            onClick={() => setTacticsTab("formation")}
          >
            Lineup Board
          </button>
          <button
            type="button"
            className={`px-4 py-2.5 rounded-lg text-[12px] font-display tracking-[0.08em] uppercase border transition ${tacticsTab === "tactics" ? "bg-[#f5c86a]/15 border-[#f5c86a]/35 text-[#f5d37a]" : "bg-white/[0.03] border-white/10 text-[#aab6c3] hover:text-[#f3f6f8]"}`}
            onClick={() => setTacticsTab("tactics")}
          >
            Team Tactics ({TACTIC_OPTIONS.length} options)
          </button>
          <div className="ml-auto flex items-center text-[12px] text-[#8d99a6]">
            <span className="hidden sm:inline">Tactics are saved with your lineup and used by match simulation.</span>
          </div>
        </div>

        {tacticsTab === "tactics" && (
          <div className="panel rounded-2xl p-5 md:p-6 mb-6">
            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between border-b border-white/8 pb-5">
              <div>
                <p className="section-kicker">Team Tactics</p>
                <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">Match Instructions</h2>
                <p className="mt-2 text-sm text-[#98a6b3] max-w-3xl">Choose your team style for every phase of play. These settings affect match simulation and can be changed before or during live matches (next simulation tick applies the latest saved tactics).</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => { setTactics({ ...DEFAULT_TACTICS }); setDirty(true); }}>Reset defaults</button>
                <button type="button" className="btn-primary px-4 py-2.5 text-[12px]" onClick={saveLineup} disabled={saving}>{saving ? "Saving..." : "Save tactics"}</button>
              </div>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {TACTIC_GROUPS.map((group) => {
                const options = TACTIC_OPTIONS.filter((o) => o.group === group.id);
                const current = tactics[group.id] || DEFAULT_TACTICS[group.id];
                const selected = options.find((o) => o.id === current);
                return (
                  <div key={group.id} className="rounded-xl border border-white/8 bg-black/20 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-display text-[11px] tracking-[0.16em] text-[#f5c86a] uppercase">{group.label}</p>
                        <p className="mt-1 text-[11px] text-[#8d99a6]">{group.description}</p>
                      </div>
                      <span className="text-[10px] text-[#7f8c98]">{options.length}</span>
                    </div>
                    <select
                      className="input-field mt-3"
                      value={current}
                      onChange={(e) => { setTactics((prev) => normalizeTactics({ ...prev, [group.id]: e.target.value })); setDirty(true); }}
                    >
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>{o.label}</option>
                      ))}
                    </select>
                    <p className="mt-2 text-[11px] leading-5 text-[#98a6b3] min-h-[2.5rem]">{selected?.description || ""}</p>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 rounded-xl border border-white/8 bg-white/[0.02] p-4 text-[12px] text-[#98a6b3]">
              <span className="text-[#f3f6f8] font-semibold">{TACTIC_OPTIONS.length} tactical options</span> across {TACTIC_GROUPS.length} categories. Current setup: {TACTIC_GROUPS.slice(0,4).map((g) => {
                const o = TACTIC_OPTIONS.find((x) => x.group === g.id && x.id === (tactics[g.id] || DEFAULT_TACTICS[g.id]));
                return o?.label;
              }).filter(Boolean).join(" · ")}.
            </div>
          </div>
        )}

        {tacticsTab === "formation" && (<div className="grid gap-6 2xl:grid-cols-[minmax(0,1.08fr)_460px]">
          <section className="panel rounded-2xl overflow-hidden">
            <div className="surface-header">
              <div className="flex items-center gap-4 min-w-0">
                <ClubBadge
                  abbreviation={club.abbreviation}
                  primaryColor={club.primaryColor}
                  secondaryColor={club.secondaryColor}
                  accentColor={club.accentColor}
                  shape={club.badgeShape}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="stat-label">{club.serverName} · {managerName}</p>
                  <p className="font-display mt-1 text-2xl font-700 uppercase tracking-[0.01em] text-[#f3f6f8] truncate">
                    {club.name} <span className="text-[#f5c86a]">{formation.name}</span>
                  </p>
                </div>
              </div>
              <div className="hidden sm:flex items-center gap-2">
                <span className="chip chip-muted">Drag to move</span>
                <span className="chip chip-muted">Click to swap</span>
              </div>
            </div>

            <div className="p-4 md:p-6">
              <div className="pitch-wrap mx-auto max-w-[920px]">
                <div
                  ref={pitchRef}
                  className="pitch-surface"
                  style={{ aspectRatio: "68 / 105" }}
                >
                  <div className="pitch-line pitch-box-top" />
                  <div className="pitch-line pitch-box-bottom" />
                  <div className="pitch-line pitch-six-top" />
                  <div className="pitch-line pitch-six-bottom" />
                  <div className="pitch-half-line" />
                  <div className="pitch-center-circle" />
                  <div className="pitch-center-dot" />
                  <div className="pitch-arc-top" />
                  <div className="pitch-arc-bottom" />
                  <div className="absolute left-[4%] top-[4%] h-7 w-7 rounded-br-full border-r-2 border-b-2 border-white/35" />
                  <div className="absolute right-[4%] top-[4%] h-7 w-7 rounded-bl-full border-l-2 border-b-2 border-white/35" />
                  <div className="absolute bottom-[4%] left-[4%] h-7 w-7 rounded-tr-full border-r-2 border-t-2 border-white/35" />
                  <div className="absolute bottom-[4%] right-[4%] h-7 w-7 rounded-tl-full border-l-2 border-t-2 border-white/35" />

                  {formation.slots.map((slotDef) => {
                    const starter = starters.find((s) => s.slotIndex === slotDef.slotIndex);
                    const player = starter ? playersById.get(starter.playerId) : null;
                    const x = starter?.customX ?? slotDef.x;
                    const y = starter?.customY ?? slotDef.y;
                    const isSelected = selection?.type === "starter" && selection.slotIndex === slotDef.slotIndex;
                    const isDragging = draggingSlot === slotDef.slotIndex;
                    const isGK = slotDef.position === "GK";
                    return (
                      <div
                        key={slotDef.slotIndex}
                        className="absolute -translate-x-1/2 -translate-y-1/2 select-none"
                        style={{ left: `${x}%`, top: `${y}%`, zIndex: isDragging ? 30 : isSelected ? 20 : 10 }}
                        onPointerDown={(e) => onMarkerPointerDown(e, slotDef.slotIndex)}
                        onPointerMove={onMarkerPointerMove}
                        onPointerUp={onMarkerPointerUp}
                        onPointerCancel={() => { dragRef.current = null; setDraggingSlot(null); }}
                      >
                        <button
                          type="button"
                          className={`group flex flex-col items-center outline-none ${isDragging ? "cursor-grabbing" : "cursor-grab"}`}
                          onClick={(e) => e.preventDefault()}
                          aria-label={player ? `${player.name}, ${slotDef.position}` : `Empty ${slotDef.position} slot`}
                        >
                          <div
                            className={`relative flex h-11 w-11 items-center justify-center rounded-full border-2 shadow-[0_8px_18px_rgba(0,0,0,0.42)] transition-all duration-150 md:h-12 md:w-12 ${
                              isSelected ? "scale-110 ring-2 ring-[#f5c86a] ring-offset-2 ring-offset-[#1f6f46]" : "hover:scale-105"
                            }`}
                            style={{
                              backgroundColor: isGK ? (club.secondaryColor || "#e7c66a") : club.primaryColor,
                              color: isGK ? (club.primaryColor || "#111") : club.secondaryColor,
                              borderColor: isSelected ? "#f5c86a" : "rgba(255,255,255,0.88)",
                            }}
                          >
                            <span className="font-display text-[13px] font-800 leading-none md:text-[15px]">{player ? player.ovr : "--"}</span>
                            <span
                              className={`absolute -bottom-1 -right-1 flex h-[18px] min-w-[20px] items-center justify-center rounded-[4px] px-1 font-display text-[7px] font-800 tracking-[0.04em] ${
                                isGK ? "bg-[#e7c66a] text-[#1a1a10]" : "bg-[#0f1a16] text-[#f3f6f8]"
                              }`}
                              style={{ border: "1px solid rgba(255,255,255,0.25)" }}
                            >
                              {slotDef.position}
                            </span>
                          </div>
                          <div className={`mt-1.5 min-w-[68px] max-w-[94px] rounded-md px-1.5 py-1 text-center shadow-md backdrop-blur-[2px] ${
                            isSelected ? "bg-[#f5c86a] text-[#14110a]" : "bg-black/72 text-white border border-white/10"
                          }`}>
                            <p className="truncate text-[8px] font-800 uppercase tracking-[0.04em] md:text-[9px]">
                              {player ? player.lastName : "Empty"}
                            </p>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4">
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-[11px] tracking-[0.04em] text-[#8d99a6]">
                  <span><span className="text-[#f5c86a] font-semibold">Click</span> select / swap</span>
                  <span><span className="text-[#f5c86a] font-semibold">Drag</span> reposition</span>
                  <span><span className="text-[#f5c86a] font-semibold">Bench</span> substitute in</span>
                </div>
                <p className="text-[11px] text-[#7f8c98]">Custom positions are saved with your lineup.</p>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-5">
            <div className="panel rounded-2xl p-5">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <p className="stat-label">Substitutes / Bench</p>
                  <p className="font-display mt-2 text-2xl font-700 uppercase text-[#f3f6f8]">{bench.length} players</p>
                </div>
                <button className="btn-ghost" onClick={autoFillBenchOrder} type="button">Sort bench</button>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 2xl:grid-cols-1">
                {bench.map((b) => {
                  const p = playersById.get(b.playerId);
                  if (!p) return null;
                  const isSelected = selection?.type === "bench" && selection.slotIndex === b.slotIndex;
                  const isGK = p.mainPosition === "GK";
                  return (
                    <button
                      key={`bench-${b.slotIndex}-${b.playerId}`}
                      type="button"
                      onClick={() => handleBenchClick(b.slotIndex)}
                      className={`player-card-row w-full text-left ${isSelected ? "selected" : ""}`}
                    >
                      <div className={`ovr-badge ${isGK ? "ovr-great" : p.ovr >= 80 ? "ovr-great" : p.ovr >= 75 ? "ovr-good" : "ovr-mid"}`} style={{ width: 42, height: 42, fontSize: "1.05rem" }}>
                        {p.ovr}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#f3f6f8]">{p.name}</p>
                        <p className="mt-0.5 text-[11px] tracking-[0.03em] text-[#8d99a6]">{p.mainPosition} · {p.secondaryPosition} · {p.nationality}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="pos-pill">{p.mainPosition}</span>
                        <p className="mt-1 text-[10px] text-[#8d99a6]">Age {p.age}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="panel rounded-2xl p-5">
              <div className="border-b border-white/10 pb-4">
                <p className="stat-label">Player details</p>
                {selectedPlayer ? (
                  <div className="mt-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-display text-2xl font-700 uppercase tracking-[0.01em] text-[#f3f6f8] truncate">{selectedPlayer.name}</p>
                        <p className="mt-1 text-sm text-[#98a6b3]">{selectedPlayer.nationality} · Age {selectedPlayer.age}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <span className="chip chip-gold">{selectedPlayer.mainPosition}</span>
                          <span className="chip chip-muted">{selectedPlayer.secondaryPosition}</span>
                        </div>
                      </div>
                      <div className="rounded-xl border border-[#f5c86a]/25 bg-[#f5c86a]/10 px-4 py-3 text-center shrink-0">
                        <p className="stat-label">OVR</p>
                        <p className="font-display mt-1 text-3xl font-700 text-[#f5c86a]">{selectedPlayer.ovr}</p>
                      </div>
                    </div>
                    <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 text-[12px]">
                      <Attr label="PAC" value={selectedPlayer.pace} />
                      <Attr label="SHO" value={selectedPlayer.shooting} />
                      <Attr label="PAS" value={selectedPlayer.passing} />
                      <Attr label="DRI" value={selectedPlayer.dribbling} />
                      <Attr label="DEF" value={selectedPlayer.defending} />
                      <Attr label="PHY" value={selectedPlayer.physical} />
                    </div>
                    <p className="mt-5 text-[12px] leading-6 text-[#8d99a6]">
                      Select another player or pitch slot to swap this player.
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 text-sm leading-7 text-[#98a6b3]">
                    Select a player on the pitch or bench to view details and make substitutions.
                  </p>
                )}
              </div>

              <div className="mt-4">
                <p className="stat-label">Lineup rules</p>
                <ul className="mt-3 space-y-2 text-[12px] leading-5 text-[#aab6c1]">
                  <li className="flex gap-2"><span className="text-[#f5c86a]">•</span><span>Exactly 11 starters and 14 bench players.</span></li>
                  <li className="flex gap-2"><span className="text-[#f5c86a]">•</span><span>Only one goalkeeper can be in the starting XI.</span></li>
                  <li className="flex gap-2"><span className="text-[#f5c86a]">•</span><span>The GK slot must be occupied by a goalkeeper.</span></li>
                  <li className="flex gap-2"><span className="text-[#f5c86a]">•</span><span>No player can appear twice.</span></li>
                  <li className="flex gap-2"><span className="text-[#f5c86a]">•</span><span>Formation, positions, and substitutes save together.</span></li>
                </ul>
              </div>
            </div>
          </section>
        </div>)}
      </div>
    </AppShell>
  );
}

function Attr({ label, value }: { label: string; value: number }) {
  const tone = value >= 80 ? "bg-[#7ee6c3]" : value >= 70 ? "bg-[#f5c86a]" : "bg-[#c8a96a]";
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-display text-[10px] tracking-[0.14em] text-[#8d99a6] uppercase">{label}</span>
        <span className="font-display text-sm font-700 text-[#f3f6f8]">{value}</span>
      </div>
      <div className="h-1.5 bg-white/8 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
    </div>
  );
}
