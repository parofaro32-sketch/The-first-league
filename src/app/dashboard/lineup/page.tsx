"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";
import { FORMATIONS, getFormation, DEFAULT_FORMATION_ID } from "@/lib/formations";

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
};

type SlotData = {
  playerId: string;
  slotType: "STARTER" | "BENCH";
  slotIndex: number;
  position: string;
  customX: number | null;
  customY: number | null;
};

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
      const res = await fetch("/api/lineup", { cache: "no-store" });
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
    const formation = getFormation(data.lineup?.formation || DEFAULT_FORMATION_ID);
    setFormationId(formation.id);
    const slots = data.lineup?.slots ?? [];
    const starterSlots: StarterAssignment[] = formation.slots.map((fs) => {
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
    const finalBench = [...savedBench, ...remainingBench].slice(0, benchLimit);
    const benchSlots: BenchAssignment[] = finalBench.map((playerId, idx) => ({ slotIndex: idx, playerId }));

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

    setStarters(starterSlots);
    setBench(benchSlots);
    setSelection(null);
    setDirty(false);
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

    setSaving(true);
    try {
      const res = await fetch("/api/lineup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formation: formationId,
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
        setNotice({ type: "error", text: json.error || "Failed to save lineup." });
        return;
      }
      setDirty(false);
      setNotice({ type: "success", text: "Lineup saved successfully." });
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
    } catch {
      setNotice({ type: "error", text: "Network error while saving lineup." });
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <main className="page-shell min-h-screen flex items-center justify-center"><p className="text-[#98a8a0]">Loading tactical board...</p></main>;
  }

  if (error || !payload) {
    const needsSignIn = (error || "").toLowerCase().includes("sign in");
    const noClub = (error || "").toLowerCase().includes("no club");
    return (
      <main className="page-shell min-h-screen flex items-center justify-center">
        <div className="panel max-w-lg p-8 text-center">
          <p className="font-display text-2xl font-800 uppercase text-[#f2f7f4]">Lineup unavailable</p>
          <p className="mt-3 text-sm text-[#ffb0aa]">{error || "Something went wrong."}</p>
          <div className="mt-5 flex justify-center gap-3">
            <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => { setLoading(true); load(); }}>Retry</button>
            {needsSignIn ? (
              <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => router.push("/login?next=/dashboard/lineup")}>Sign in</button>
            ) : noClub ? (
              <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => router.push("/servers")}>Choose a club</button>
            ) : (
              <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => router.push("/dashboard")}>Dashboard</button>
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
    <main className="min-h-screen bg-[#070b09] text-[#eef5f1]">
      {/* Header */}
      <div className="border-b border-white/10 bg-[#0b1110]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1760px] flex-col gap-4 px-5 py-4 md:px-8 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <button onClick={() => router.push("/dashboard")} className="font-display text-[12px] font-semibold tracking-[0.16em] text-[#8fa39a] uppercase hover:text-white">
              ← Dashboard
            </button>
            <div className="hidden h-6 w-px bg-white/10 sm:block" />
            <div className="flex items-center gap-3">
              <ClubBadge
                abbreviation={club.abbreviation}
                primaryColor={club.primaryColor}
                secondaryColor={club.secondaryColor}
                accentColor={club.accentColor}
                shape={club.badgeShape}
                size="sm"
              />
              <div>
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">{club.serverName} · {managerName}</p>
                <p className="font-display text-lg font-800 uppercase tracking-[0.03em] text-[#f2f7f4]">{club.name}</p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 border border-white/10 bg-white/[0.03] px-3 py-2">
              <label className="font-display text-[10px] tracking-[0.18em] text-[#8fa39a] uppercase" htmlFor="formation-select">Formation</label>
              <select
                id="formation-select"
                className="bg-transparent font-display text-base font-700 uppercase tracking-[0.04em] text-[#f2f7f4] outline-none"
                value={formationId}
                onChange={(e) => handleFormationChange(e.target.value)}
              >
                {FORMATIONS.map((f) => (
                  <option key={f.id} value={f.id} style={{ color: "#111" }}>{f.name}</option>
                ))}
              </select>
            </div>
            <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={resetPositions} type="button">Reset positions</button>
            <button className="btn-primary px-5 py-2.5 text-[12px]" onClick={saveLineup} disabled={saving}>
              {saving ? "Saving..." : dirty ? "Save lineup *" : "Save lineup"}
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1760px] px-5 py-6 md:px-8">
        <div className="mb-5 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <p className="font-display text-[11px] tracking-[0.28em] text-[#b8ff3c] uppercase">Tactical Board</p>
            <h1 className="font-display mt-2 text-4xl font-800 uppercase tracking-[0.02em] text-[#f2f7f4] sm:text-5xl">Matchday setup</h1>
            <p className="mt-2 max-w-3xl text-sm leading-7 text-[#98a8a0]">
              Build your starting XI, set the shape, and fine-tune positions. Click a player to select, then click another to swap. 
              Drag markers on the pitch to adjust positioning. Save when you&apos;re ready.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:w-auto">
            <div className="panel px-4 py-3">
              <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Formation</p>
              <p className="font-display mt-1 text-xl font-800 text-[#b8ff3c]">{formation.name}</p>
            </div>
            <div className="panel px-4 py-3">
              <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Starters</p>
              <p className="font-display mt-1 text-xl font-800 text-[#f2f7f4]">{startersCount}/11</p>
            </div>
            <div className="panel px-4 py-3">
              <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Bench</p>
              <p className="font-display mt-1 text-xl font-800 text-[#f2f7f4]">{bench.length}/{Math.max(0, (payload?.players.length ?? 0) - 11)}</p>
            </div>
            <div className="panel px-4 py-3">
              <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Status</p>
              <p className={`font-display mt-1 text-xl font-800 ${dirty ? "text-[#e7c66a]" : "text-[#b8ff3c]"}`}>{dirty ? "Unsaved" : "Saved"}</p>
            </div>
          </div>
        </div>

        {notice && (
          <div className={`mb-5 border px-4 py-3 text-sm ${
            notice.type === "error"
              ? "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"
              : "border-[#b8ff3c]/30 bg-[#b8ff3c]/8 text-[#dcead8]"
          }`}>
            {notice.text}
          </div>
        )}

        <div className="grid gap-6 2xl:grid-cols-[minmax(0,1.05fr)_460px]">
          {/* Pitch */}
          <section className="panel overflow-hidden">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-4">
              <div>
                <p className="font-display text-[10px] tracking-[0.22em] text-[#8fa39a] uppercase">Starting XI</p>
                <p className="font-display mt-1 text-2xl font-800 uppercase text-[#f2f7f4]">{club.name} <span className="text-[#b8ff3c]">{formation.name}</span></p>
              </div>
              <div className="hidden items-center gap-4 text-[11px] tracking-[0.08em] text-[#8fa39a] uppercase sm:flex">
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#b8ff3c]" />Pitch</span>
                <span className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#e7c66a]" />GK</span>
              </div>
            </div>

            <div className="p-4 md:p-6">
              <div className="mx-auto max-w-[920px]">
                <div
                  ref={pitchRef}
                  className="relative w-full overflow-hidden border border-[#cfe3d0]/20 shadow-[0_20px_60px_rgba(0,0,0,0.35)]"
                  style={{ aspectRatio: "3 / 4.25", touchAction: "none", background: "#165f37" }}
                >
                  {/* Grass stripes */}
                  <div className="absolute inset-0" style={{ background: "repeating-linear-gradient(180deg, #1e7a46 0px, #1e7a46 72px, #196c3f 72px, #196c3f 144px)" }} />
                  <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_35%_at_50%_0%,rgba(255,255,255,0.10),transparent_70%),radial-gradient(ellipse_70%_35%_at_50%_100%,rgba(255,255,255,0.06),transparent_70%)]" />
                  <div className="absolute inset-0" style={{ boxShadow: "inset 0 0 120px rgba(0,0,0,0.28)" }} />

                  {/* Markings */}
                  <div className="absolute inset-[4%] border-2 border-white/40" />
                  <div className="absolute left-[4%] right-[4%] top-1/2 h-[2px] -translate-y-1/2 bg-white/40" />
                  <div className="absolute left-1/2 top-1/2 h-[19%] w-[30%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/40" />
                  <div className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70" />
                  {/* Top box */}
                  <div className="absolute left-1/2 top-[4%] h-[15%] w-[46%] -translate-x-1/2 border-x-2 border-b-2 border-white/40 bg-white/[0.02]" />
                  <div className="absolute left-1/2 top-[4%] h-[5.5%] w-[22%] -translate-x-1/2 border-x-2 border-b-2 border-white/40" />
                  <div className="absolute left-1/2 top-[15.5%] h-2 w-2 -translate-x-1/2 rounded-full bg-white/70" />
                  <div className="absolute left-1/2 top-[19%] h-[6%] w-[20%] -translate-x-1/2 rounded-b-full border-x-2 border-b-2 border-white/30" />
                  {/* Bottom box */}
                  <div className="absolute bottom-[4%] left-1/2 h-[15%] w-[46%] -translate-x-1/2 border-x-2 border-t-2 border-white/40 bg-white/[0.02]" />
                  <div className="absolute bottom-[4%] left-1/2 h-[5.5%] w-[22%] -translate-x-1/2 border-x-2 border-t-2 border-white/40" />
                  <div className="absolute bottom-[15.5%] left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-white/70" />
                  <div className="absolute bottom-[19%] left-1/2 h-[6%] w-[20%] -translate-x-1/2 rounded-t-full border-x-2 border-t-2 border-white/30" />
                  {/* Corners */}
                  <div className="absolute left-[4%] top-[4%] h-7 w-7 rounded-br-full border-r-2 border-b-2 border-white/30" />
                  <div className="absolute right-[4%] top-[4%] h-7 w-7 rounded-bl-full border-l-2 border-b-2 border-white/30" />
                  <div className="absolute bottom-[4%] left-[4%] h-7 w-7 rounded-tr-full border-r-2 border-t-2 border-white/30" />
                  <div className="absolute bottom-[4%] right-[4%] h-7 w-7 rounded-tl-full border-l-2 border-t-2 border-white/30" />

                  {/* Players */}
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
                          <div className={`relative flex h-12 w-12 items-center justify-center rounded-full border-2 shadow-[0_8px_18px_rgba(0,0,0,0.4)] transition-all md:h-[54px] md:w-[54px] ${
                            isSelected ? "scale-110 ring-2 ring-[#b8ff3c] ring-offset-2 ring-offset-[#196c3f]" : "hover:scale-105"
                          }`}
                            style={{
                              backgroundColor: isGK ? (club.secondaryColor || "#e7c66a") : club.primaryColor,
                              color: isGK ? (club.primaryColor || "#111") : club.secondaryColor,
                              borderColor: isSelected ? "#b8ff3c" : "rgba(255,255,255,0.85)",
                            }}
                          >
                            <span className="font-display text-[13px] font-800 md:text-[15px]">{player ? player.ovr : "--"}</span>
                            <span className={`absolute -bottom-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-sm px-1 font-display text-[8px] font-800 tracking-[0.04em] ${
                              isGK ? "bg-[#e7c66a] text-[#1a1a10]" : "bg-[#0f1a16] text-[#eef5f1]"
                            }`} style={{ border: "1px solid rgba(255,255,255,0.25)" }}>
                              {slotDef.position}
                            </span>
                          </div>
                          <div className={`mt-2 min-w-[78px] max-w-[100px] rounded-sm px-1.5 py-1 text-center shadow-md backdrop-blur-[1px] ${
                            isSelected ? "bg-[#b8ff3c] text-[#10210f]" : "bg-black/70 text-white"
                          }`}>
                            <p className="truncate text-[9px] font-800 uppercase tracking-[0.03em] md:text-[10px]">
                              {player ? player.lastName : "Empty"}
                            </p>
                            <p className={`text-[8px] font-700 tracking-[0.08em] uppercase ${isSelected ? "text-[#173016]" : "text-[#d5e2da]"}`}>
                              {player ? player.mainPosition : slotDef.position}
                            </p>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-4">
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-[11px] tracking-[0.06em] text-[#8fa39a]">
                  <span><span className="text-[#b8ff3c]">Click</span> select / swap</span>
                  <span><span className="text-[#b8ff3c]">Drag</span> reposition</span>
                  <span><span className="text-[#b8ff3c]">Bench</span> substitute</span>
                </div>
                <p className="text-[11px] text-[#7f8f87]">Custom positions are saved with your lineup.</p>
              </div>
            </div>
          </section>

          {/* Right panel */}
          <section className="flex flex-col gap-5">
            {/* Bench */}
            <div className="panel p-4 md:p-5">
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Substitutes / Bench</p>
                  <p className="font-display mt-1 text-2xl font-800 uppercase text-[#f2f7f4]">{bench.length} players</p>
                </div>
                <button className="text-[11px] font-semibold tracking-[0.08em] text-[#8fa39a] uppercase hover:text-[#b8ff3c]" onClick={autoFillBenchOrder} type="button">
                  Sort bench
                </button>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 2xl:grid-cols-1">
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
                      className={`flex w-full items-center gap-3 border px-3 py-2.5 text-left transition-all ${
                        isSelected
                          ? "border-[#b8ff3c]/50 bg-[#b8ff3c]/10"
                          : "border-white/8 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]"
                      }`}
                    >
                      <div className={`flex h-10 w-10 flex-none items-center justify-center font-display text-sm font-800 ${
                        isGK ? "bg-[#e7c66a]/15 text-[#e7c66a]" : "bg-white/[0.06] text-[#eef5f1]"
                      }`}>
                        {p.ovr}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#eef5f1]">{p.name}</p>
                        <p className="text-[11px] tracking-[0.04em] text-[#8fa39a] uppercase">{p.mainPosition} · {p.secondaryPosition} · {p.nationality}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-display text-[10px] tracking-[0.12em] text-[#7f8f87] uppercase">SUB</p>
                        <p className="text-[11px] text-[#aab7b0]">Age {p.age}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected player */}
            <div className="panel p-4 md:p-5">
              <div className="border-b border-white/10 pb-4">
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Player details</p>
                {selectedPlayer ? (
                  <div className="mt-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="font-display text-2xl font-800 uppercase text-[#f2f7f4]">{selectedPlayer.name}</p>
                        <p className="mt-1 text-sm text-[#93a39a]">{selectedPlayer.nationality} · Age {selectedPlayer.age}</p>
                      </div>
                      <div className="border border-[#b8ff3c]/25 bg-[#b8ff3c]/10 px-3 py-2 text-center">
                        <p className="font-display text-[10px] tracking-[0.16em] text-[#9fb59e] uppercase">OVR</p>
                        <p className="font-display text-2xl font-800 text-[#b8ff3c]">{selectedPlayer.ovr}</p>
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                      <div className="border border-white/8 bg-black/15 px-3 py-2"><span className="text-[#8fa39a]">Main:</span> <span className="text-[#eef5f1]">{selectedPlayer.mainPosition}</span></div>
                      <div className="border border-white/8 bg-black/15 px-3 py-2"><span className="text-[#8fa39a]">Alt:</span> <span className="text-[#eef5f1]">{selectedPlayer.secondaryPosition}</span></div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-[12px]">
                      <Attr label="PAC" value={selectedPlayer.pace} />
                      <Attr label="SHO" value={selectedPlayer.shooting} />
                      <Attr label="PAS" value={selectedPlayer.passing} />
                      <Attr label="DRI" value={selectedPlayer.dribbling} />
                      <Attr label="DEF" value={selectedPlayer.defending} />
                      <Attr label="PHY" value={selectedPlayer.physical} />
                    </div>
                    <p className="mt-4 text-[12px] leading-6 text-[#8fa39a]">
                      Select another player or pitch slot to swap this player.
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 text-sm leading-6 text-[#93a39a]">
                    Select a player on the pitch or bench to view details and make substitutions.
                  </p>
                )}
              </div>

              <div className="mt-4">
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Lineup rules</p>
                <ul className="mt-3 space-y-2 text-[12px] leading-5 text-[#aab7b0]">
                  <li>• Exactly 11 starters and 14 bench players.</li>
                  <li>• Only one goalkeeper can be in the starting XI.</li>
                  <li>• The GK slot must be occupied by a goalkeeper.</li>
                  <li>• No player can appear twice.</li>
                  <li>• Formation, positions, and substitutes are saved together.</li>
                </ul>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

function Attr({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="font-display text-[10px] tracking-[0.14em] text-[#8fa39a] uppercase">{label}</span>
        <span className="font-display text-sm font-700 text-[#eef5f1]">{value}</span>
      </div>
      <div className="h-1.5 bg-white/8">
        <div className="h-full bg-[#b8ff3c]" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
    </div>
  );
}
