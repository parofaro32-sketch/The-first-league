"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";
import { AppShell } from "@/components/AppShell";
import { getFormation } from "@/lib/formations";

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
  playstyles?: string[];
};

type Slot = {
  playerId: string;
  slotType: "STARTER" | "BENCH";
  slotIndex: number;
  position: string;
  customX: number | null;
  customY: number | null;
};

type DashboardData = {
  user: { id: string; username: string | null; managerName?: string | null };
  club: {
    id: string;
    name: string;
    shortName: string;
    abbreviation: string;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    badgeShape: string;
    city: string;
    foundedYear: number;
    serverId: string;
    serverName: string;
    budget: number;
  };
  players: Player[];
  lineup: {
    formation: string;
    updatedAt: string;
    slots: Slot[];
  } | null;
};

function formatEuro(amount: number): string {
  return `€${Number(amount || 0).toLocaleString("en-US")}`;
}

type LoadState = "loading" | "ready" | "error";

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<"transient" | "no_session" | "no_club" | "other">("other");
  const [showResign, setShowResign] = useState(false);
  const [resignText, setResignText] = useState("");
  const [resigning, setResigning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasLoadedRef = useRef(false);

  const load = useCallback(async (attempt = 0) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const hasData = hasLoadedRef.current;
    if (!hasData) {
      setLoadState("loading");
      setError(null);
    }

    const scheduleRetry = (ms: number) => {
      if (!mountedRef.current) return;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(() => { void load(attempt + 1); }, ms);
    };

    try {
      const ac = new AbortController();
      const fetchTimeout = setTimeout(() => ac.abort(), 25000);
      let res: Response;
      try {
        res = await fetch("/api/dashboard", { cache: "no-store", signal: ac.signal });
      } finally {
        clearTimeout(fetchTimeout);
      }
      const json = await res.json().catch(() => ({} as any));

      if (!res.ok) {
        if (res.status >= 500 && attempt < 4) {
          inFlightRef.current = false;
          scheduleRetry(800 * (attempt + 1));
          return;
        }

        if (res.status === 401) {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes ? await meRes.json().catch(() => ({} as any)) : null;

          if (meRes && meRes.ok && !meJson?.user) {
            if (mountedRef.current) {
              setError("Your session is not active. Please sign in again to continue.");
              setErrorKind("no_session");
              setLoadState("error");
            }
            return;
          }
          if (meRes && meRes.ok && meJson?.user) {
            if (attempt < 4) { inFlightRef.current = false; scheduleRetry(700 * (attempt + 1)); return; }
            if (mountedRef.current) { setError("Temporary session check issue. Please retry."); setErrorKind("transient"); setLoadState("error"); }
            return;
          }
          if (attempt < 4) { inFlightRef.current = false; scheduleRetry(900 * (attempt + 1)); return; }
          if (mountedRef.current) { setError("Could not confirm your session right now. Please retry."); setErrorKind("transient"); setLoadState("error"); }
          return;
        }

        if (json?.error === "NO_CLUB") {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes && meRes.ok ? await meRes.json().catch(() => ({} as any)) : null;
          if (meRes && meRes.ok && meJson?.user?.club) {
            if (attempt < 4) { inFlightRef.current = false; scheduleRetry(800 * (attempt + 1)); return; }
          }
          if (meRes && meRes.ok && meJson?.user && !meJson?.user?.club) {
            if (mountedRef.current) { setError("No club is linked to this account. You can choose a club from the servers page."); setErrorKind("no_club"); setLoadState("error"); }
            return;
          }
          if (attempt < 4) { inFlightRef.current = false; scheduleRetry(900 * (attempt + 1)); return; }
          if (mountedRef.current) { setError("Your club could not be loaded right now. Please retry."); setErrorKind("transient"); setLoadState("error"); }
          return;
        }

        const detail = json?.detail ? ` (${json.detail})` : "";
        if (attempt < 3) { inFlightRef.current = false; scheduleRetry(900 * (attempt + 1)); return; }
        if (mountedRef.current) { setError((json?.error || "Failed to load dashboard.") + detail); setErrorKind("other"); setLoadState("error"); }
        return;
      }

      if (!mountedRef.current) return;
      setData(json as DashboardData);
      setError(null);
      setErrorKind("other");
      setLoadState("ready");
      hasLoadedRef.current = true;

      // No-DB fallback: re-apply lost free-agent signings after ephemeral /tmp reset.
      if (attempt === 0) {
        void (async () => {
          try {
            const { reconcileFreeAgentBackups } = await import("@/lib/client-recovery");
            const r = await reconcileFreeAgentBackups();
            if (r.restored > 0 && mountedRef.current) {
              const ac2 = new AbortController();
              const t2 = setTimeout(() => ac2.abort(), 15000);
              try {
                const res2 = await fetch("/api/dashboard", { cache: "no-store", signal: ac2.signal });
                const j2 = await res2.json().catch(() => null);
                if (res2.ok && j2 && mountedRef.current) setData(j2 as DashboardData);
              } finally { clearTimeout(t2); }
            }
          } catch {}
        })();
      }
    } catch (e) {
      if (!mountedRef.current) return;
      if (attempt < 4) { inFlightRef.current = false; scheduleRetry(900 * (attempt + 1)); return; }
      if (!hasLoadedRef.current) {
        setError(e instanceof Error ? e.message : "Failed to load dashboard.");
        setErrorKind("transient");
        setLoadState("error");
      }
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load(0);
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [load]);

  const derived = useMemo(() => {
    if (!data) return null;
    const playersById = new Map(data.players.map((p) => [p.id, p]));
    const formation = getFormation(data.lineup?.formation || "4-3-3");
    const slots = data.lineup?.slots ?? [];
    const starters = slots
      .filter((s) => s.slotType === "STARTER")
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((s) => ({ ...s, player: playersById.get(s.playerId) }))
      .filter((s): s is typeof s & { player: Player } => !!s.player);
    const bench = slots
      .filter((s) => s.slotType === "BENCH")
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((s) => ({ ...s, player: playersById.get(s.playerId) }))
      .filter((s): s is typeof s & { player: Player } => !!s.player);
    const avgOvr = data.players.length
      ? (data.players.reduce((sum, p) => sum + p.ovr, 0) / data.players.length).toFixed(1)
      : "0.0";
    const topPlayer = [...data.players].sort((a, b) => b.ovr - a.ovr)[0];
    return { playersById, formation, starters, bench, avgOvr, topPlayer };
  }, [data]);

  async function handleResign() {
    if (!data) return;
    setResigning(true);
    setNotice(null);
    try {
      const res = await fetch("/api/clubs/resign", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setNotice(json.error || "Failed to resign."); return; }
      if (typeof json?.recoveryToken === "string") {
        try { localStorage.setItem("pd_recovery_v1", json.recoveryToken); } catch {}
      }
      router.push("/servers");
      router.refresh();
    } catch {
      setNotice("Network error while resigning.");
    } finally {
      setResigning(false);
    }
  }

  if (loadState === "loading" || (!data && !error)) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="spinner mx-auto" />
          <p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading club dashboard</p>
          <p className="mt-2 text-sm text-[#7f8c98]">Preparing your squad and fixtures...</p>
        </div>
      </main>
    );
  }

  if (loadState === "error" || !data || !derived) {
    return (
      <main className="min-h-screen flex items-center justify-center px-5">
        <div className="panel max-w-lg w-full rounded-2xl p-8 text-center">
          <p className="page-kicker justify-center">Club Dashboard</p>
          <p className="font-display mt-4 text-3xl font-700 uppercase text-[#f3f6f8]">Dashboard unavailable</p>
          <p className="mt-3 text-sm leading-7 text-[#ffbfba]">{error || "Something went wrong."}</p>
          <div className="mt-6 flex justify-center gap-3 flex-wrap">
            <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => { setError(null); setLoadState("loading"); void load(0); }}>Retry</button>
            {errorKind === "no_session" ? (
              <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/login?next=/dashboard")}>Sign in</button>
            ) : errorKind === "no_club" ? (
              <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/servers")}>Choose a club</button>
            ) : (
              <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/menu")}>Menu</button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const { club, user, players } = data;
  const { starters, bench, avgOvr, formation, topPlayer } = derived;
  const managerName = user.managerName || user.username || "Manager";

  return (
    <AppShell
      active="dashboard"
      initialManagerName={data?.user?.managerName || undefined}
      initialClub={data?.club ? {
        name: data.club.name,
        abbreviation: data.club.abbreviation,
        primaryColor: data.club.primaryColor,
        secondaryColor: data.club.secondaryColor,
        accentColor: data.club.accentColor,
        badgeShape: data.club.badgeShape,
        serverName: data.club.serverName,
      } : undefined}
    >
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-white/8">
        <div className="absolute inset-0" style={{ background: `radial-gradient(ellipse 900px 400px at 15% 0%, ${club.primaryColor}33, transparent 60%), radial-gradient(ellipse 700px 400px at 85% 100%, ${club.secondaryColor}18, transparent 65%), linear-gradient(180deg, #0f151c 0%, #090c10 100%)` }} />
        <div className="absolute inset-y-0 right-0 w-1/2 opacity-[0.05]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)", backgroundSize: "56px 56px" }} />
        <div className="relative mx-auto grid max-w-[1680px] gap-8 px-5 py-8 md:px-8 lg:grid-cols-[auto_1fr_auto] lg:items-center lg:py-10">
          <div className="flex items-center gap-5">
            <div className="rounded-xl border border-white/10 bg-black/20 p-2">
              <ClubBadge abbreviation={club.abbreviation} primaryColor={club.primaryColor} secondaryColor={club.secondaryColor} accentColor={club.accentColor} shape={club.badgeShape} size="lg" />
            </div>
            <div>
              <p className="font-display text-[11px] font-700 tracking-[0.28em] text-[#f5c86a] uppercase">
                {club.serverName} <span className="text-[#6f7b87]">/</span> {club.city}
              </p>
              <h1 className="font-display mt-2 text-5xl font-700 uppercase leading-[0.9] tracking-[0.01em] text-[#f3f6f8] sm:text-6xl">
                {club.name}
              </h1>
              <p className="mt-3 text-sm text-[#98a6b3]">
                Manager: <span className="text-[#eef3f7]">{managerName}</span>
                <span className="mx-2 text-[#5f6d79]">·</span>
                Est. {club.foundedYear}
                <span className="mx-2 text-[#5f6d79]">·</span>
                {club.shortName}
              </p>
            </div>
          </div>

          <div className="hidden lg:block" />

          <div className="flex flex-wrap gap-3">
            <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/lineup")}>Edit tactics</button>
            <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/transfers")}>Transfer market</button>
            <button className="btn-danger px-5 py-3 text-[13px]" onClick={() => { setNotice(null); setResignText(""); setShowResign(true); }}>Resign</button>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        {notice && <div className="mb-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{notice}</div>}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Formation" value={formation.name} sub="Active tactical setup" />
          <StatCard label="Squad size" value={String(players.length)} sub="Registered players" />
          <StatCard label="Average OVR" value={avgOvr} sub={topPlayer ? `Top player: ${topPlayer.name} (${topPlayer.ovr})` : "Squad rating"} />
          <StatCard label="Budget" value={formatEuro(club.budget)} sub="Transfer funds available" accent />
          <StatCard label="Server" value={club.serverName} sub="League world" />
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <QuickAction title="Free agents" desc="Scout and sign players without transfer fees." onClick={() => router.push("/dashboard/free-agents")} icon="◎" />
          <QuickAction title="Scouting" desc="Track pending reports and unlocked attributes." onClick={() => router.push("/dashboard/scouting")} icon="⌕" />
          <QuickAction title="Server chat" desc="Talk with managers in your league." onClick={() => router.push("/dashboard/chat")} icon="◬" />
          <QuickAction title="Notifications" desc="Contracts, transfers, reports and messages." onClick={() => router.push("/dashboard/notifications")} icon="◔" />
        </div>

        <div className="mt-6 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
          {/* Starting XI */}
          <section className="panel rounded-xl p-5 md:p-6">
            <div className="flex items-end justify-between gap-4 border-b border-white/8 pb-4">
              <div>
                <p className="font-display text-[11px] tracking-[0.24em] text-[#f5c86a] uppercase">Team Management</p>
                <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">Starting XI</h2>
                <p className="mt-1 text-sm text-[#98a6b3]">{formation.name} · {starters.length} starters selected</p>
              </div>
              <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => router.push("/dashboard/lineup")}>Edit lineup</button>
            </div>

            <div className="mt-5 pitch-wrap">
              <div className="relative mx-auto aspect-[4/5] max-h-[600px] w-full max-w-[560px] overflow-hidden rounded-lg" style={{ background: "repeating-linear-gradient(180deg, #2f8a57 0px, #2f8a57 72px, #287c4e 72px, #287c4e 144px)" }}>
                <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_35%_at_50%_0%,rgba(255,255,255,0.10),transparent_70%)]" />
                <div className="absolute inset-[4%] border-2 border-white/30 rounded-sm" />
                <div className="absolute left-[4%] right-[4%] top-1/2 h-[2px] bg-white/30 -translate-y-1/2" />
                <div className="absolute left-1/2 top-1/2 h-[18%] w-[28%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/30" />
                <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/60" />
                <div className="absolute left-1/2 top-[4%] h-[12%] w-[38%] -translate-x-1/2 border-x-2 border-b-2 border-white/30" />
                <div className="absolute bottom-[4%] left-1/2 h-[12%] w-[38%] -translate-x-1/2 border-x-2 border-t-2 border-white/30" />
                <div className="absolute left-1/2 top-[4%] h-[4%] w-[16%] -translate-x-1/2 border-x-2 border-b-2 border-white/20" />
                <div className="absolute bottom-[4%] left-1/2 h-[4%] w-[16%] -translate-x-1/2 border-x-2 border-t-2 border-white/20" />
                {formation.slots.map((slot) => {
                  const starter = starters.find((s) => s.slotIndex === slot.slotIndex);
                  const p = starter?.player;
                  const x = starter?.customX ?? slot.x;
                  const y = starter?.customY ?? slot.y;
                  const isGK = slot.position === "GK";
                  return (
                    <div key={slot.slotIndex} className="absolute -translate-x-1/2 -translate-y-1/2 text-center" style={{ left: `${x}%`, top: `${y}%` }}>
                      <div
                        className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border-2 shadow-[0_8px_18px_rgba(0,0,0,0.42)] relative"
                        style={{ backgroundColor: isGK ? (club.secondaryColor || "#e7c66a") : club.primaryColor, color: isGK ? (club.primaryColor || "#111") : club.secondaryColor, borderColor: "rgba(255,255,255,0.9)" }}
                        title={p ? p.name : slot.position}
                      >
                        <span className="font-display text-[14px] font-800 leading-none">{p ? p.ovr : "—"}</span>
                        <span className="absolute -bottom-1 -right-1 flex h-[18px] min-w-[20px] items-center justify-center rounded-[4px] px-1 font-display text-[7px] font-800 tracking-[0.04em]" style={{ background: isGK ? "#e7c66a" : "#0f1a16", color: isGK ? "#1a1a10" : "#f3f6f8", border: "1px solid rgba(255,255,255,0.25)" }}>{slot.position}</span>
                      </div>
                      <div className="mt-1.5 min-w-[64px] max-w-[84px] rounded-md bg-black/72 border border-white/10 px-1.5 py-1 shadow-md backdrop-blur-[2px]">
                        <p className="truncate text-[8px] font-800 uppercase tracking-[0.04em] text-white">{p ? p.lastName : "Empty"}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Squad overview / list */}
          <section className="panel rounded-xl p-5 md:p-6" id="squad-section">
            <div className="flex items-end justify-between gap-4 border-b border-white/8 pb-4">
              <div>
                <p className="font-display text-[11px] tracking-[0.24em] text-[#f5c86a] uppercase">Squad Overview</p>
                <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">Full roster</h2>
                <p className="mt-1 text-sm text-[#98a6b3]">{players.length} players · {bench.length} on bench</p>
              </div>
              <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => router.push("/dashboard/transfers")}>Open market</button>
            </div>

            <div className="mt-4 space-y-2 max-h-[640px] overflow-auto pr-1">
              {[...starters.map((s) => ({ ...s.player, status: "Starter" as const })), ...bench.map((s) => ({ ...s.player, status: "Bench" as const }))].map((p) => {
                const ovrClass = p.ovr >= 82 ? "ovr-elite" : p.ovr >= 76 ? "ovr-great" : p.ovr >= 70 ? "ovr-good" : "ovr-mid";
                return (
                  <div key={`${p.status}-${p.id}`} className="player-card-row">
                    <div className={`ovr-badge ${ovrClass}`} style={{ width: 46, height: 46 }}>{p.ovr}</div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <p className="truncate font-semibold text-[#f3f6f8]">{p.name}</p>
                        <span className={`chip ${p.status === "Starter" ? "chip-gold" : "chip-muted"}`} style={{ padding: "2px 8px", fontSize: 9 }}>{p.status}</span>
                      </div>
                      <p className="mt-1 text-[11px] tracking-[0.02em] text-[#8d99a6]">{p.nationality} · Age {p.age} · {p.secondaryPosition}</p>
                    </div>
                    <div className="hidden sm:flex flex-wrap gap-1 justify-end max-w-[180px]">
                      {(p.playstyles || []).slice(0, 2).map((ps) => (
                        <span key={ps} className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 text-[9px] text-[#cfd8e1] whitespace-nowrap">{ps.replace(/_/g, " ")}</span>
                      ))}
                    </div>
                    <span className="pos-pill shrink-0">{p.mainPosition}</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {showResign && (
        <div className="modal-backdrop" onClick={() => !resigning && setShowResign(false)}>
          <div className="panel w-full max-w-lg rounded-xl p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#ff9a95] uppercase">Resign from club</p>
            <h2 className="font-display mt-3 text-4xl font-700 uppercase text-[#f3f6f8]">Leave {club.name}?</h2>
            <p className="mt-4 text-sm leading-7 text-[#a8b5c1]">
              This will remove you as manager of <span className="text-[#eef3f7]">{club.name}</span>. The club and its squad will remain, and the club will become available for another manager. Your account will <span className="text-[#eef3f7]">not</span> be deleted.
            </p>
            <p className="mt-4 text-sm leading-7 text-[#a8b5c1]">After resigning, you can join another club from any server.</p>
            <div className="mt-5 rounded-lg border border-[#ff6f6a]/20 bg-[#ff6f6a]/[0.05] p-4">
              <label className="label" htmlFor="resign-confirm">Type <span className="text-[#ffb2ae]">RESIGN</span> to confirm</label>
              <input id="resign-confirm" className="input-field" value={resignText} onChange={(e) => setResignText(e.target.value)} placeholder="RESIGN" autoComplete="off" />
            </div>
            {notice && <p className="mt-4 text-sm text-[#ffbfba]">{notice}</p>}
            <div className="mt-6 flex flex-wrap gap-3">
              <button className="btn-danger px-5 py-3 text-[13px]" onClick={handleResign} disabled={resigning || resignText !== "RESIGN"}>{resigning ? "Resigning..." : "Confirm resignation"}</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setShowResign(false)} disabled={resigning}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function StatCard({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="metric-card">
      <p className="metric-label">{label}</p>
      <p className={`metric-value ${accent ? "text-[#f5c86a]" : ""}`}>{value}</p>
      <p className="metric-sub">{sub}</p>
    </div>
  );
}

function QuickAction({ title, desc, onClick, icon }: { title: string; desc: string; onClick: () => void; icon: string }) {
  return (
    <button onClick={onClick} className="panel group rounded-xl p-5 text-left transition hover:-translate-y-0.5 hover:border-[#f5c86a]/25">
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] font-display text-lg text-[#d7e1ea]">{icon}</div>
        <span className="font-display text-[10px] tracking-[0.16em] text-[#7f8c98] uppercase group-hover:text-[#f5c86a]">Open →</span>
      </div>
      <p className="font-display mt-4 text-xl font-700 uppercase tracking-[0.02em] text-[#f3f6f8]">{title}</p>
      <p className="mt-2 text-sm leading-6 text-[#95a3af]">{desc}</p>
    </button>
  );
}
