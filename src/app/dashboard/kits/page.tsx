"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import ClubBadge from "@/components/ClubBadge";

type Kit = {
  id: string;
  type: "HOME" | "AWAY" | "THIRD";
  name: string;
  style: string;
  pattern: string;
  collar: string;
  sleeveTrim: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  shortsColor: string;
  socksColor: string;
  numberColor: string;
  badgePosition: string;
};

type Club = {
  id: string;
  name: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  badgeShape: string;
};

function kitLabel(type: string) {
  return type === "HOME" ? "Home" : type === "AWAY" ? "Away" : "Third";
}

function patternFill(pattern: string, primary: string, secondary: string, accent: string): string {
  // returns a CSS background value
  switch (pattern) {
    case "hoops":
      return `repeating-linear-gradient(180deg, ${primary} 0px, ${primary} 26px, ${secondary} 26px, ${secondary} 52px)`;
    case "stripes":
      return `repeating-linear-gradient(90deg, ${primary} 0px, ${primary} 24px, ${secondary} 24px, ${secondary} 48px)`;
    case "sash":
      return `linear-gradient(135deg, transparent 0%, transparent 38%, ${secondary} 38%, ${secondary} 52%, transparent 52%, transparent 100%), ${primary}`;
    case "half":
      return `linear-gradient(90deg, ${primary} 0%, ${primary} 50%, ${secondary} 50%, ${secondary} 100%)`;
    case "gradient":
      return `linear-gradient(180deg, ${primary} 0%, ${secondary} 100%)`;
    case "quarters":
      return `conic-gradient(from 90deg at 50% 45%, ${primary} 0 25%, ${secondary} 25% 50%, ${primary} 50% 75%, ${secondary} 75% 100%)`;
    case "pinstripes":
      return `repeating-linear-gradient(90deg, ${primary} 0px, ${primary} 18px, ${secondary} 18px, ${secondary} 22px)`;
    case "solid":
    default:
      return `linear-gradient(180deg, ${primary} 0%, ${primary} 100%)`;
  }
}

function Kit3D({ kit, club, selected }: { kit: Kit; club: Club; selected: boolean }) {
  const [rotY, setRotY] = useState(-22);
  const [rotX, setRotX] = useState(-6);
  const [dragging, setDragging] = useState(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<number | null>(null);

  function onPointerDown(e: React.PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
    last.current = { x: e.clientX, y: e.clientY };
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!dragging || !last.current) return;
    const dx = e.clientX - last.current.x;
    const dy = e.clientY - last.current.y;
    last.current = { x: e.clientX, y: e.clientY };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setRotY((v) => Math.max(-70, Math.min(70, v + dx * 0.45)));
      setRotX((v) => Math.max(-20, Math.min(20, v - dy * 0.25)));
    });
  }
  function onPointerUp() { setDragging(false); last.current = null; }

  const shirtBg = patternFill(kit.pattern, kit.primaryColor, kit.secondaryColor, kit.accentColor);
  const collarBorder = kit.collar === "vneck" ? `2px solid ${kit.accentColor}` : kit.collar === "polo" ? `2px solid ${kit.secondaryColor}` : kit.collar === "mandarin" ? `2px solid ${kit.accentColor}` : `2px solid ${kit.secondaryColor}`;
  const sleeveAccent = kit.sleeveTrim === "cuff" ? kit.accentColor : kit.sleeveTrim === "striped" ? kit.secondaryColor : kit.sleeveTrim === "contrast" ? kit.accentColor : "transparent";

  return (
    <div className={`panel panel-accent-top rounded-2xl p-5 overflow-hidden ${selected ? "border-[#f5c86a]/40 shadow-[0_0_0_1px_rgba(245,200,106,0.18),0_24px_60px_rgba(0,0,0,0.32)]" : ""}`} style={{ background: "linear-gradient(180deg, rgba(245,200,106,0.05) 0%, rgba(255,255,255,0.015) 24%, rgba(0,0,0,0.08) 100%), #121920" }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">{kitLabel(kit.type)} Kit</p>
          <h3 className="font-display mt-2 text-2xl font-700 uppercase text-[#f3f6f8]">{kit.name}</h3>
          <p className="mt-1 text-[12px] text-[#98a6b3]">{kit.pattern} · {kit.collar} collar · {kit.sleeveTrim} sleeves</p>
        </div>
        {selected && <span className="rounded border border-[#f5c86a]/30 bg-[#f5c86a]/10 px-2 py-1 text-[10px] font-700 tracking-[0.12em] text-[#f5d37a] uppercase">Active</span>}
      </div>

      <div
        className="mt-5 relative mx-auto flex h-[440px] w-full max-w-[420px] items-center justify-center select-none rounded-xl"
        style={{ perspective: "1100px", cursor: dragging ? "grabbing" : "grab", background: "radial-gradient(ellipse 70% 50% at 50% 20%, rgba(245,200,106,0.08), transparent 60%), radial-gradient(ellipse 60% 40% at 50% 100%, rgba(255,255,255,0.04), transparent 70%)" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <div className="absolute inset-x-10 bottom-8 h-10 rounded-full bg-black/35 blur-xl" />
        <div
          style={{
            transformStyle: "preserve-3d",
            transform: `rotateX(${rotX}deg) rotateY(${rotY}deg)`,
            transition: dragging ? "none" : "transform 180ms ease-out",
            width: 280,
            height: 360,
            position: "relative",
          }}
        >
          {/* Shirt body (front) */}
          <div style={{ position: "absolute", left: 55, top: 35, width: 170, height: 185, background: shirtBg, borderRadius: "18px 18px 10px 10px", border: `2px solid rgba(255,255,255,0.12)`, boxShadow: "inset 0 -20px 30px rgba(0,0,0,0.18), inset 0 10px 20px rgba(255,255,255,0.05)", transform: "translateZ(24px)", backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}>
            {/* Collar */}
            <div style={{ position: "absolute", left: "50%", top: -2, width: 54, height: 28, transform: "translateX(-50%)", background: kit.primaryColor, borderBottom: collarBorder, borderLeft: collarBorder, borderRight: collarBorder, borderRadius: kit.collar === "vneck" ? "0 0 28px 28px" : "0 0 14px 14px" }} />
            {/* Badge */}
            <div style={{ position: "absolute", left: 16, top: 26, transform: "translateZ(6px)" }}>
              <ClubBadge abbreviation={club.abbreviation} primaryColor={club.primaryColor} secondaryColor={club.secondaryColor} accentColor={club.accentColor} shape={club.badgeShape} size="sm" />
            </div>
            {/* Sponsor placeholder stripe */}
            <div style={{ position: "absolute", left: "50%", top: 92, width: 78, height: 10, transform: "translateX(-50%)", borderRadius: 3, background: kit.accentColor, opacity: 0.85 }} />
            {/* Number */}
            <div style={{ position: "absolute", left: "50%", top: 108, transform: "translateX(-50%)", fontFamily: "var(--font-display), sans-serif", fontWeight: 800, fontSize: 64, lineHeight: 1, color: kit.numberColor, textShadow: "0 2px 10px rgba(0,0,0,0.25)" }}>10</div>
            {/* Hem accent */}
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 10, background: kit.accentColor, borderRadius: "0 0 8px 8px", opacity: 0.9 }} />
          </div>

          {/* Left sleeve */}
          <div style={{ position: "absolute", left: 8, top: 52, width: 58, height: 82, background: kit.primaryColor, borderRadius: "18px 6px 8px 10px", transform: "rotateZ(18deg) translateZ(16px)", border: "2px solid rgba(255,255,255,0.10)" }}>
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 10, background: sleeveAccent === "transparent" ? kit.secondaryColor : sleeveAccent, opacity: sleeveAccent === "transparent" ? 0.25 : 0.95, borderRadius: "0 0 6px 8px" }} />
          </div>
          {/* Right sleeve */}
          <div style={{ position: "absolute", right: 8, top: 52, width: 58, height: 82, background: kit.primaryColor, borderRadius: "6px 18px 10px 8px", transform: "rotateZ(-18deg) translateZ(16px)", border: "2px solid rgba(255,255,255,0.10)" }}>
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 10, background: sleeveAccent === "transparent" ? kit.secondaryColor : sleeveAccent, opacity: sleeveAccent === "transparent" ? 0.25 : 0.95, borderRadius: "0 0 8px 6px" }} />
          </div>

          {/* Shorts */}
          <div style={{ position: "absolute", left: 68, top: 214, width: 144, height: 78, background: `linear-gradient(180deg, ${kit.shortsColor}, ${kit.shortsColor}dd)`, borderRadius: "8px 8px 10px 10px", border: "2px solid rgba(255,255,255,0.10)", transform: "translateZ(18px)" }}>
            <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 2, transform: "translateX(-50%)", background: "rgba(255,255,255,0.08)" }} />
            <div style={{ position: "absolute", right: 14, top: 16, width: 18, height: 10, borderRadius: 2, background: kit.accentColor, opacity: 0.8 }} />
          </div>

          {/* Left sock */}
          <div style={{ position: "absolute", left: 92, top: 290, width: 34, height: 58, background: kit.socksColor, borderRadius: "6px 6px 4px 4px", border: "2px solid rgba(255,255,255,0.10)", transform: "translateZ(12px)" }}>
            <div style={{ position: "absolute", top: 10, left: 0, right: 0, height: 6, background: kit.accentColor }} />
            <div style={{ position: "absolute", top: 20, left: 0, right: 0, height: 4, background: kit.secondaryColor, opacity: 0.8 }} />
          </div>
          {/* Right sock */}
          <div style={{ position: "absolute", right: 92, top: 290, width: 34, height: 58, background: kit.socksColor, borderRadius: "6px 6px 4px 4px", border: "2px solid rgba(255,255,255,0.10)", transform: "translateZ(12px)" }}>
            <div style={{ position: "absolute", top: 10, left: 0, right: 0, height: 6, background: kit.accentColor }} />
            <div style={{ position: "absolute", top: 20, left: 0, right: 0, height: 4, background: kit.secondaryColor, opacity: 0.8 }} />
          </div>

          {/* Back name panel (visible when rotated) */}
          <div style={{ position: "absolute", left: 55, top: 35, width: 170, height: 185, background: shirtBg, borderRadius: "18px 18px 10px 10px", border: `2px solid rgba(255,255,255,0.08)`, transform: "rotateY(180deg) translateZ(24px)", backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}>
            <div style={{ position: "absolute", left: "50%", top: 34, transform: "translateX(-50%)", fontFamily: "var(--font-display), sans-serif", fontWeight: 700, fontSize: 14, letterSpacing: "0.18em", color: kit.numberColor, textTransform: "uppercase" as const }}>MANAGER</div>
            <div style={{ position: "absolute", left: "50%", top: 58, transform: "translateX(-50%)", fontFamily: "var(--font-display), sans-serif", fontWeight: 800, fontSize: 76, lineHeight: 1, color: kit.numberColor, textShadow: "0 2px 10px rgba(0,0,0,0.25)" }}>10</div>
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-[#8d99a6]">
        <span>Drag to rotate</span>
        <div className="flex gap-2">
          <button className="btn-secondary px-3 py-1.5 text-[10px]" onClick={() => { setRotX(-6); setRotY(-22); }}>Front</button>
          <button className="btn-secondary px-3 py-1.5 text-[10px]" onClick={() => { setRotX(-6); setRotY(158); }}>Back</button>
          <button className="btn-secondary px-3 py-1.5 text-[10px]" onClick={() => { setRotX(-6); setRotY(-22); }}>Reset</button>
        </div>
      </div>
    </div>
  );
}

export default function KitsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kits, setKits] = useState<Kit[]>([]);
  const [club, setClub] = useState<Club | null>(null);
  const [activeType, setActiveType] = useState<string>("HOME");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function kitBackupKey(clubId: string) { return `pd.v1.kits.active.${clubId}`; }
  function readKitBackup(clubId: string): string | null {
    try { const v = localStorage.getItem(kitBackupKey(clubId)); return v === "HOME" || v === "AWAY" || v === "THIRD" ? v : null; } catch { return null; }
  }
  function writeKitBackup(clubId: string, type: string) {
    try { localStorage.setItem(kitBackupKey(clubId), type); } catch {}
  }

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/kits", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load kits.");
      }
      const clubId = json.club?.id as string | undefined;
      let active = (json.activeType as string) || "HOME";
      const local = clubId ? readKitBackup(clubId) : null;
      if (clubId && local && local !== active) {
        // Best-effort reconcile: local selection was saved by this user but DB may have reset.
        try {
          const rr = await fetch("/api/kits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activeType: local }) });
          if (rr.ok) active = local;
        } catch {
          // keep server value; local will be re-applied on next attempt
        }
      }
      if (clubId && active) writeKitBackup(clubId, active);
      setKits(json.kits || []);
      setClub(json.club || null);
      setActiveType(active);
    } catch (e: any) {
      // Offline/fallback: try to show local selection hint if club known from previous render
      setError(e.message || "Failed to load kits.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  async function selectKit(type: string) {
    setBusy(type);
    setNotice(null);
    try {
      const res = await fetch("/api/kits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activeType: type }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to save kit selection.");
      setActiveType(type);
      if (club?.id) writeKitBackup(club.id, type);
      setNotice(`${kitLabel(type)} kit selected as your active season kit.`);
      void import("@/lib/client-recovery").then((m) => m.fetchAndStoreStateBackup()).catch(() => {});
    } catch (e: any) {
      setNotice(e.message || "Failed to save kit selection.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <AppShell active="kits">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Club Identity</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Kit Selector</h1>
              <p className="page-sub mt-4 max-w-2xl">
                Choose your club&apos;s active season kit. Each kit is a real 3D interactive preview — drag to rotate, inspect front/back, then select.
              </p>
            </div>
            {club && (
              <div className="flex items-center gap-4 panel rounded-2xl px-5 py-4">
                <ClubBadge abbreviation={club.abbreviation} primaryColor={club.primaryColor} secondaryColor={club.secondaryColor} accentColor={club.accentColor} shape={club.badgeShape} size="md" />
                <div>
                  <p className="font-display text-xl font-700 uppercase text-[#f3f6f8]">{club.name}</p>
                  <p className="text-[12px] text-[#98a6b3] mt-1">Season 2026/27 · Active: <span className="text-[#f5c86a]">{kitLabel(activeType)}</span></p>
                </div>
              </div>
            )}
          </div>
        </div>

        {notice && <div className="mt-5 rounded-lg border border-[#f5c86a]/20 bg-[#f5c86a]/[0.05] px-4 py-3 text-sm text-[#f5e3a8]">{notice}</div>}
        {error && <div className="mt-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{error}</div>}

        {loading ? (
          <div className="mt-10 panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading kits</p></div>
        ) : (
          <div className="mt-6">
            <div className="board-header">
              <div>
                <p className="section-kicker">Season Wardrobe</p>
                <h2 className="board-title mt-2">Match Kits</h2>
              </div>
              <span className="chip chip-gold">2026/27 Collection</span>
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              {kits.map((kit) => (
                <div key={kit.id} className="space-y-4">
                  <Kit3D kit={kit} club={club!} selected={activeType === kit.type} />
                  <button
                    className={activeType === kit.type ? "btn-secondary w-full px-5 py-3 text-[13px]" : "btn-primary w-full px-5 py-3 text-[13px]"}
                    disabled={busy === kit.type || activeType === kit.type}
                    onClick={() => selectKit(kit.type)}
                  >
                    {activeType === kit.type ? "Active kit" : busy === kit.type ? "Saving..." : `Select ${kitLabel(kit.type)} kit`}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
