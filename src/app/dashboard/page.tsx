"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";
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
  pace: number;
  shooting: number;
  passing: number;
  dribbling: number;
  defending: number;
  physical: number;
  goalkeeping: number;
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
  const [unreadCount, setUnreadCount] = useState(0);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasLoadedRef = useRef(false);
  const dataRef = useRef<DashboardData | null>(null);

  useEffect(() => { dataRef.current = data; }, [data]);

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
      const [res, notifRes] = await Promise.all([
        fetch("/api/dashboard", { cache: "no-store" }),
        fetch("/api/notifications?limit=1", { cache: "no-store" }).catch(() => null),
      ]);

      const json = await res.json().catch(() => ({} as any));

      if (!res.ok) {
        // Transient server error: retry automatically.
        if (res.status >= 500 && attempt < 4) {
          inFlightRef.current = false;
          scheduleRetry(800 * (attempt + 1));
          return;
        }

        if (res.status === 401) {
          // Distinguish genuine no-session from transient auth failure.
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes ? await meRes.json().catch(() => ({} as any)) : null;

          if (meRes && meRes.ok && !meJson?.user) {
            // Definitely not logged in. Do NOT auto-redirect (requirement).
            if (mountedRef.current) {
              setError("Your session is not active. Please sign in again to continue.");
              setErrorKind("no_session");
              setLoadState("error");
            }
            return;
          }

          if (meRes && meRes.ok && meJson?.user) {
            // Session is valid but dashboard call was unauthorized (race/transient). Retry.
            if (attempt < 4) {
              inFlightRef.current = false;
              scheduleRetry(700 * (attempt + 1));
              return;
            }
            if (mountedRef.current) {
              setError("Temporary session check issue. Please retry.");
              setErrorKind("transient");
              setLoadState("error");
            }
            return;
          }

          // /api/auth/me itself failed transiently or network issue.
          if (attempt < 4) {
            inFlightRef.current = false;
            scheduleRetry(900 * (attempt + 1));
            return;
          }
          if (mountedRef.current) {
            setError("Could not confirm your session right now. Please retry.");
            setErrorKind("transient");
            setLoadState("error");
          }
          return;
        }

        if (json?.error === "NO_CLUB") {
          // Could be transient (DB hiccup) or real. Recheck auth state.
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes && meRes.ok ? await meRes.json().catch(() => ({} as any)) : null;
          if (meRes && meRes.ok && meJson?.user?.club) {
            // Auth says club exists but dashboard said NO_CLUB: transient read issue.
            if (attempt < 4) {
              inFlightRef.current = false;
              scheduleRetry(800 * (attempt + 1));
              return;
            }
          }
          if (meRes && meRes.ok && meJson?.user && !meJson?.user?.club) {
            if (mountedRef.current) {
              setError("No club is linked to this account. You can choose a club from the servers page.");
              setErrorKind("no_club");
              setLoadState("error");
            }
            return;
          }
          // Transient or unknown - retry.
          if (attempt < 4) {
            inFlightRef.current = false;
            scheduleRetry(900 * (attempt + 1));
            return;
          }
          if (mountedRef.current) {
            setError("Your club could not be loaded right now. Please retry.");
            setErrorKind("transient");
            setLoadState("error");
          }
          return;
        }

        const detail = json?.detail ? ` (${json.detail})` : "";
        if (attempt < 3) {
          inFlightRef.current = false;
          scheduleRetry(900 * (attempt + 1));
          return;
        }
        if (mountedRef.current) {
          setError((json?.error || "Failed to load dashboard.") + detail);
          setErrorKind("other");
          setLoadState("error");
        }
        return;
      }

      if (!mountedRef.current) return;
      setData(json as DashboardData);
      setError(null);
      setErrorKind("other");
      setLoadState("ready");
      hasLoadedRef.current = true;

      if (notifRes && notifRes.ok) {
        const n = await notifRes.json().catch(() => ({} as any));
        if (mountedRef.current) setUnreadCount(Number(n.unreadCount || 0));
      }
    } catch (e) {
      if (!mountedRef.current) return;
      if (attempt < 4) {
        inFlightRef.current = false;
        scheduleRetry(900 * (attempt + 1));
        return;
      }
      if (!hasLoadedRef.current) {
        setError(e instanceof Error ? e.message : "Failed to load dashboard.");
        setErrorKind("transient");
        setLoadState("error");
      }
      // If we already have data, keep showing it (background refresh failure).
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
      if (!res.ok) {
        setNotice(json.error || "Failed to resign.");
        return;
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
    return <main className="page-shell min-h-screen flex items-center justify-center"><p className="text-[#98a8a0]">Loading club dashboard...</p></main>;
  }

  if (loadState === "error" || !data || !derived) {
    return (
      <main className="page-shell min-h-screen flex items-center justify-center">
        <div className="panel max-w-lg p-8 text-center">
          <p className="font-display text-2xl font-800 uppercase text-[#f2f7f4]">Dashboard unavailable</p>
          <p className="mt-3 text-sm text-[#ffb0aa]">{error || "Something went wrong."}</p>
          <div className="mt-5 flex justify-center gap-3">
            <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => { setError(null); setLoadState("loading"); void load(0); }}>Retry</button>
            {errorKind === "no_session" ? (
              <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => router.push("/login?next=/dashboard")}>Sign in</button>
            ) : errorKind === "no_club" ? (
              <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => router.push("/servers")}>Choose a club</button>
            ) : (
              <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => router.push("/menu")}>Menu</button>
            )}
          </div>
        </div>
      </main>
    );
  }

  const { club, user, players } = data;
  const { starters, bench, avgOvr, formation, topPlayer } = derived;

  return (
    <main className="min-h-screen bg-[#070b09]">
      {/* Top bar */}
      <div className="border-b border-white/10 bg-[#0b1110]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-5 py-4 md:px-8">
          <div className="flex items-center gap-4">
            <button onClick={() => router.push("/menu")} className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center border border-[#b8ff3c]/35 bg-[#b8ff3c]/10">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#B8FF3C" strokeWidth="1.4" />
                  <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#B8FF3C" strokeWidth="1.1" />
                </svg>
              </div>
              <span className="font-display hidden text-sm font-800 tracking-[0.06em] text-[#f2f7f4] uppercase sm:block">Pitch Dominion</span>
            </button>
            <div className="hidden h-5 w-px bg-white/10 md:block" />
            <nav className="hidden items-center gap-1 md:flex">
              <button onClick={() => router.push("/menu")} className="px-3 py-2 font-display text-[11px] font-700 tracking-[0.12em] text-[#9aaaa1] uppercase hover:text-white">Home</button>
              <button onClick={() => router.push("/dashboard")} className="px-3 py-2 font-display text-[11px] font-700 tracking-[0.12em] text-[#b8ff3c] uppercase">My Club</button>
              <button onClick={() => router.push("/dashboard/lineup")} className="px-3 py-2 font-display text-[11px] font-700 tracking-[0.12em] text-[#9aaaa1] uppercase hover:text-white">Tactics</button>
              <button onClick={() => router.push("/dashboard/transfers")} className="px-3 py-2 font-display text-[11px] font-700 tracking-[0.12em] text-[#9aaaa1] uppercase hover:text-white">Transfers</button>
              <button onClick={() => router.push("/dashboard/notifications")} className="relative px-3 py-2 font-display text-[11px] font-700 tracking-[0.12em] text-[#9aaaa1] uppercase hover:text-white">
                Notifications
                {unreadCount > 0 && <span className="ml-2 inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#b8ff3c] px-1.5 py-0.5 text-[9px] font-800 text-[#0a1208]">{unreadCount}</span>}
              </button>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => router.push("/dashboard/notifications")} className="relative md:hidden flex h-9 w-9 items-center justify-center border border-white/10 bg-white/[0.03] text-[#d8e5dd]">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4a4 4 0 0 0-4 4v2.5L6.5 13v1h11v-1L16 10.5V8a4 4 0 0 0-4-4Z" stroke="currentColor" strokeWidth="1.5"/><path d="M10 17a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.5"/></svg>
              {unreadCount > 0 && <span className="absolute -top-1 -right-1 min-w-[16px] rounded-full bg-[#b8ff3c] px-1 text-[9px] font-800 text-[#0a1208]">{unreadCount}</span>}
            </button>
            <div className="text-right">
              <p className="font-display text-sm font-700 uppercase tracking-[0.06em] text-[#f2f7f4]">{user.managerName || user.username || "Manager"}</p>
              <p className="text-[10px] tracking-[0.12em] text-[#82938a] uppercase">Manager</p>
            </div>
            <div className="flex h-9 w-9 items-center justify-center border border-white/15 bg-white/5 font-display text-xs font-700 text-[#b8ff3c]">
              {(user.managerName || user.username || "M").slice(0, 2).toUpperCase()}
            </div>
          </div>
        </div>
      </div>

      {/* Hero */}
      <section className="relative overflow-hidden border-b border-white/10">
        <div className="absolute inset-0" style={{ background: `linear-gradient(120deg, ${club.primaryColor}22 0%, transparent 35%, transparent 65%, #0a100d 100%), linear-gradient(180deg, #101916 0%, #090d0c 100%)` }} />
        <div className="absolute inset-y-0 right-0 w-1/2 opacity-[0.07]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)", backgroundSize: "48px 48px" }} />
        <div className="relative mx-auto grid max-w-[1600px] gap-8 px-5 py-8 md:px-8 lg:grid-cols-[auto_1fr_auto] lg:items-center lg:py-10">
          <div className="flex items-center gap-5">
            <div className="pulse-glow rounded-sm">
              <ClubBadge
                abbreviation={club.abbreviation}
                primaryColor={club.primaryColor}
                secondaryColor={club.secondaryColor}
                accentColor={club.accentColor}
                shape={club.badgeShape}
                size="lg"
              />
            </div>
            <div>
              <p className="font-display text-[12px] font-semibold tracking-[0.28em] text-[#b8ff3c] uppercase">
                {club.serverName} <span className="text-[#6f8078]">/</span> {club.city}
              </p>
              <h1 className="font-display mt-2 text-5xl font-800 uppercase leading-[0.9] tracking-[0.02em] text-[#f2f7f4] sm:text-6xl">
                {club.name}
              </h1>
              <p className="mt-3 text-sm text-[#98a8a0]">
                Manager: <span className="text-[#eef5f1]">{user.managerName || user.username || "Manager"}</span>
                <span className="mx-2 text-[#56645d]">·</span>
                Est. {club.foundedYear}
              </p>
            </div>
          </div>

          <div className="hidden lg:block" />

          <div className="flex flex-wrap gap-3">
            <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/lineup")}>
              Edit lineup
            </button>
            <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/transfers")}>
              Transfer market
            </button>
            <button className="btn-danger px-5 py-3 text-[13px]" onClick={() => { setNotice(null); setResignText(""); setShowResign(true); }}>
              Resign
            </button>
          </div>
        </div>
      </section>

      {/* Stats */}
      <div className="mx-auto max-w-[1600px] px-5 py-6 md:px-8">
        {notice && (
          <div className="mb-5 border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 px-4 py-3 text-sm text-[#ffb0aa]">{notice}</div>
        )}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Formation" value={formation.name} sub="Active tactical setup" />
          <StatCard label="Squad size" value={String(players.length)} sub="Registered players" />
          <StatCard label="Average OVR" value={avgOvr} sub={topPlayer ? `Top player: ${topPlayer.name} (${topPlayer.ovr})` : "Squad rating"} />
          <StatCard label="Budget" value={formatEuro(club.budget)} sub="Transfer funds available" accent />
          <StatCard label="Server" value={club.serverName} sub="League world" />
        </div>

        <div className="mt-6 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
          {/* Starting XI */}
          <section className="panel p-5 md:p-6">
            <div className="flex items-end justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <p className="font-display text-[11px] tracking-[0.24em] text-[#b8ff3c] uppercase">Team Management</p>
                <h2 className="font-display mt-2 text-3xl font-800 uppercase text-[#f2f7f4]">Starting XI</h2>
                <p className="mt-1 text-sm text-[#93a39a]">{formation.name} · {starters.length} starters selected</p>
              </div>
              <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => router.push("/dashboard/lineup")}>
                Edit lineup
              </button>
            </div>

            {/* Mini pitch */}
            <div className="mt-5 overflow-hidden border border-white/10 bg-[#145a35]">
              <div className="relative mx-auto aspect-[4/5] max-h-[560px] w-full max-w-[520px]">
                <div className="absolute inset-0 pitch-surface opacity-90" />
                <div className="absolute inset-[4%] border border-white/25" />
                <div className="absolute left-[4%] right-[4%] top-1/2 h-px bg-white/25" />
                <div className="absolute left-1/2 top-1/2 h-[18%] w-[28%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
                <div className="absolute left-1/2 top-[4%] h-[12%] w-[38%] -translate-x-1/2 border-x border-b border-white/25" />
                <div className="absolute bottom-[4%] left-1/2 h-[12%] w-[38%] -translate-x-1/2 border-x border-t border-white/25" />
                <div className="absolute left-1/2 top-[4%] h-[4%] w-[16%] -translate-x-1/2 border-x border-b border-white/20" />
                <div className="absolute bottom-[4%] left-1/2 h-[4%] w-[16%] -translate-x-1/2 border-x border-t border-white/20" />
                {formation.slots.map((slot) => {
                  const starter = starters.find((s) => s.slotIndex === slot.slotIndex);
                  const p = starter?.player;
                  const x = starter?.customX ?? slot.x;
                  const y = starter?.customY ?? slot.y;
                  return (
                    <div
                      key={slot.slotIndex}
                      className="absolute -translate-x-1/2 -translate-y-1/2 text-center"
                      style={{ left: `${x}%`, top: `${y}%`, width: "84px" }}
                    >
                      <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full border-2 border-white/80 bg-[#0f1a16] text-[10px] font-800 text-white shadow-lg"
                        style={{ backgroundColor: club.primaryColor, color: club.secondaryColor, borderColor: club.secondaryColor }}
                        title={p ? p.name : slot.position}
                      >
                        {p ? p.ovr : "—"}
                      </div>
                      <div className="mt-1 rounded-sm bg-black/55 px-1 py-0.5">
                        <p className="truncate text-[9px] font-700 uppercase tracking-[0.03em] text-white">
                          {p ? p.lastName : slot.position}
                        </p>
                        <p className="text-[8px] tracking-[0.08em] text-[#d6e2db] uppercase">{slot.position}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Squad overview / list */}
          <section className="panel p-5 md:p-6" id="squad-section">
            <div className="flex items-end justify-between gap-4 border-b border-white/10 pb-4">
              <div>
                <p className="font-display text-[11px] tracking-[0.24em] text-[#b8ff3c] uppercase">Squad Overview</p>
                <h2 className="font-display mt-2 text-3xl font-800 uppercase text-[#f2f7f4]">Full roster</h2>
                <p className="mt-1 text-sm text-[#93a39a]">{players.length} players · {bench.length} on bench</p>
              </div>
              <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => router.push("/dashboard/transfers")}>
                Open market
              </button>
            </div>

            <div className="mt-4 overflow-auto">
              <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-[10px] tracking-[0.14em] text-[#8fa39a] uppercase">
                    <th className="py-3 pr-3 font-semibold">Player</th>
                    <th className="py-3 pr-3 font-semibold">Pos</th>
                    <th className="py-3 pr-3 font-semibold">Age</th>
                    <th className="py-3 pr-3 font-semibold">Nat</th>
                    <th className="py-3 pr-3 font-semibold">OVR</th>
                    <th className="py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {[...starters.map((s) => ({ ...s.player, status: "Starter", slotPos: s.position })), ...bench.map((s) => ({ ...s.player, status: "Bench", slotPos: s.position }))].map((p) => (
                    <tr key={p.id} className="border-b border-white/6 hover:bg-white/[0.02]">
                      <td className="py-3 pr-3">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-7 w-7 items-center justify-center bg-white/[0.05] font-display text-[10px] font-700 text-[#cfe0d7]">
                            {p.mainPosition}
                          </span>
                          <div>
                            <p className="font-medium text-[#eef5f1]">{p.name}</p>
                            <p className="text-[11px] text-[#7f8f87]">{p.secondaryPosition} secondary</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-[#d5e2da]">{p.mainPosition}</td>
                      <td className="py-3 pr-3 text-[#c9d6cf]">{p.age}</td>
                      <td className="py-3 pr-3 text-[#c9d6cf]">{p.nationality}</td>
                      <td className="py-3 pr-3">
                        <span className={`font-display text-base font-800 ${p.ovr >= 80 ? "text-[#b8ff3c]" : p.ovr >= 72 ? "text-[#e7c66a]" : "text-[#d7e2db]"}`}>
                          {p.ovr}
                        </span>
                      </td>
                      <td className="py-3">
                        <span className={`inline-flex border px-2 py-1 text-[10px] font-700 tracking-[0.1em] uppercase ${
                          p.status === "Starter"
                            ? "border-[#b8ff3c]/25 bg-[#b8ff3c]/10 text-[#b8ff3c]"
                            : "border-white/10 bg-white/[0.03] text-[#aab7b0]"
                        }`}>
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      {/* Resign modal */}
      {showResign && (
        <div className="modal-backdrop" onClick={() => !resigning && setShowResign(false)}>
          <div className="panel w-full max-w-lg p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#ff8a82] uppercase">Resign from club</p>
            <h2 className="font-display mt-3 text-4xl font-800 uppercase text-[#f2f7f4]">Leave {club.name}?</h2>
            <p className="mt-4 text-sm leading-7 text-[#a8b7af]">
              This will remove you as manager of <span className="text-[#eef5f1]">{club.name}</span>. 
              The club and its squad will remain, and the club will become available for another manager.
              Your account will <span className="text-[#eef5f1]">not</span> be deleted.
            </p>
            <p className="mt-4 text-sm leading-7 text-[#a8b7af]">
              After resigning, you can join another club from any server.
            </p>
            <div className="mt-5 border border-[#ff6a5f]/20 bg-[#ff6a5f]/[0.05] p-4">
              <label className="label" htmlFor="resign-confirm">Type <span className="text-[#ffb0aa]">RESIGN</span> to confirm</label>
              <input
                id="resign-confirm"
                className="input-field"
                value={resignText}
                onChange={(e) => setResignText(e.target.value)}
                placeholder="RESIGN"
                autoComplete="off"
              />
            </div>
            {notice && <p className="mt-4 text-sm text-[#ffb0aa]">{notice}</p>}
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                className="btn-danger px-5 py-3 text-[13px]"
                onClick={handleResign}
                disabled={resigning || resignText !== "RESIGN"}
              >
                {resigning ? "Resigning..." : "Confirm resignation"}
              </button>
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setShowResign(false)} disabled={resigning}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function StatCard({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="panel p-5">
      <p className="font-display text-[10px] tracking-[0.22em] text-[#8fa39a] uppercase">{label}</p>
      <p className={`font-display mt-2 text-3xl font-800 uppercase ${accent ? "text-[#b8ff3c]" : "text-[#f2f7f4]"}`}>{value}</p>
      <p className="mt-2 text-sm text-[#93a39a]">{sub}</p>
    </div>
  );
}
