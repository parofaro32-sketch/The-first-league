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
  const [nextFixture, setNextFixture] = useState<any>(null);
  const [nextFixtureLoading, setNextFixtureLoading] = useState(false);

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

      // No-DB fallback: re-apply lost free-agent signings / lineup after ephemeral /tmp reset.
      if (attempt === 0) {
        void (async () => {
          try {
            const { reconcileFreeAgentBackups, reconcileLineupBackup } = await import("@/lib/client-recovery");
            const [fa, lu] = await Promise.all([
              reconcileFreeAgentBackups().catch(() => ({ restored: 0 })),
              reconcileLineupBackup((json as DashboardData)?.club?.id).catch(() => ({ restored: false })),
            ]);
            if ((fa.restored > 0 || lu.restored) && mountedRef.current) {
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setNextFixtureLoading(true);
      try {
        const res = await fetch("/api/league/next", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) setNextFixture(json);
      } catch {}
      if (!cancelled) setNextFixtureLoading(false);
    })();
    return () => { cancelled = true; };
  }, [data?.club?.id]);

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
      <section className="hero-banner">
        <div className="absolute inset-0" style={{ background: `radial-gradient(ellipse 1000px 460px at 10% 10%, ${club.primaryColor}44, transparent 58%), radial-gradient(ellipse 700px 420px at 90% 85%, ${club.secondaryColor}22, transparent 62%), linear-gradient(180deg, rgba(10,15,20,0.15) 0%, rgba(7,10,14,0.55) 100%)` }} />
        <div className="absolute inset-y-0 right-0 w-[45%] opacity-[0.06]" style={{ backgroundImage: `repeating-linear-gradient(135deg, ${club.secondaryColor} 0px, ${club.secondaryColor} 2px, transparent 2px, transparent 18px)` }} />
        <div className="relative mx-auto max-w-[1680px] px-5 py-8 md:px-8 lg:py-10">
          <div className="flex flex-wrap items-center gap-3 mb-6">
            <span className="broadcast-strip"><span className="inline-block h-1.5 w-1.5 rounded-full bg-[#7ee6c3]" /> Club Command Centre</span>
            <span className="chip chip-muted">{club.serverName}</span>
            <span className="chip chip-muted">Season 2026/27</span>
          </div>

          <div className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:items-end">
            <div className="flex items-start gap-5 md:gap-7">
              <div className="rounded-2xl border border-white/10 bg-black/25 p-3 shadow-[0_20px_50px_rgba(0,0,0,0.35)]">
                <ClubBadge abbreviation={club.abbreviation} primaryColor={club.primaryColor} secondaryColor={club.secondaryColor} accentColor={club.accentColor} shape={club.badgeShape} size="lg" />
              </div>
              <div className="min-w-0">
                <p className="font-display text-[12px] font-700 tracking-[0.30em] text-[#f5c86a] uppercase">
                  {club.city} <span className="text-[#7f8c98]">/</span> Est. {club.foundedYear}
                </p>
                <h1 className="font-display mt-3 text-5xl font-700 uppercase leading-[0.86] tracking-[0.01em] text-[#f3f6f8] sm:text-6xl md:text-7xl">
                  {club.name}
                </h1>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#a8b6c2]">
                  <span>Manager <span className="text-[#eef3f7] font-semibold">{managerName}</span></span>
                  <span className="text-white/15">|</span>
                  <span>Club <span className="text-[#eef3f7] font-semibold">{club.shortName}</span></span>
                  <span className="text-white/15">|</span>
                  <span>Formation <span className="text-[#f5c86a] font-semibold">{formation.name}</span></span>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="panel rounded-2xl p-5 bg-black/20">
                <p className="stat-label">Transfer budget</p>
                <p className="font-display mt-3 text-4xl font-700 text-[#f5c86a]">{formatEuro(club.budget)}</p>
                <p className="mt-2 text-xs text-[#8d99a6]">Available for fees and deals</p>
              </div>
              <div className="panel rounded-2xl p-5 bg-black/20">
                <p className="stat-label">Squad status</p>
                <p className="font-display mt-3 text-4xl font-700 text-[#f3f6f8]">{players.length} <span className="text-xl text-[#8d99a6]">players</span></p>
                <p className="mt-2 text-xs text-[#8d99a6]">Avg OVR {avgOvr} · {starters.length} starters set</p>
              </div>
              <div className="sm:col-span-2 flex flex-wrap gap-3 pt-1">
                <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/lineup")}>Edit tactics</button>
                <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/transfers")}>Transfer market</button>
                <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard/free-agents")}>Free agents</button>
                <button className="btn-danger px-5 py-3 text-[13px] ml-auto" onClick={() => { setNotice(null); setResignText(""); setShowResign(true); }}>Resign</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        {notice && <div className="mb-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{notice}</div>}

        <div className="mb-6 panel panel-accent-top rounded-2xl p-6">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <p className="section-kicker">Next Match</p>
              <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">
                {nextFixture?.nextFixture?.status === "LIVE" ? "Match Live" : nextFixture?.nextFixture?.status === "PLAYED" ? "Last Result" : "Next Fixture"}
              </h2>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {nextFixture?.nextFixture?.status === "LIVE" && <span className="chip chip-gold">LIVE</span>}
              {nextFixture?.nextFixture?.status === "SCHEDULED" && <span className="chip chip-muted">Upcoming</span>}
              {nextFixture?.nextFixture?.status === "PLAYED" && <span className="chip chip-muted">FT</span>}
              <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/fixtures")}>Fixtures</button>
            </div>
          </div>

          {nextFixtureLoading ? (
            <p className="mt-5 text-sm text-[#98a6b3]">Loading next fixture...</p>
          ) : nextFixture?.nextFixture ? (() => {
            const fx = nextFixture.nextFixture;
            const opp = fx.isHome ? fx.awayClub : fx.homeClub;
            const kickoff = fx.scheduledKickoffAt ? new Date(fx.scheduledKickoffAt) : null;
            const now = Date.now();
            const ms = kickoff ? kickoff.getTime() - now : null;
            const countdown = ms == null ? null : ms <= 0 ? (fx.status === "SCHEDULED" ? "Kickoff due" : "Started") : (() => { const h = Math.floor(ms/3600000); const m = Math.floor((ms%3600000)/60000); return h > 24 ? `${Math.floor(h/24)}d ${h%24}h` : `${h}h ${m}m`; })();
            const myReady = fx.isHome ? fx.homeReady : fx.awayReady;
            const oppReady = fx.isHome ? fx.awayReady : fx.homeReady;
            return (
              <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
                <div className="rounded-xl border border-white/8 bg-black/20 p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <ClubBadge abbreviation={fx.homeClub.abbreviation} primaryColor={fx.homeClub.primaryColor} secondaryColor={fx.homeClub.secondaryColor} accentColor={fx.homeClub.accentColor} shape={fx.homeClub.badgeShape} size="sm" />
                      <div className="min-w-0">
                        <p className={`font-display text-sm font-700 uppercase truncate ${fx.isHome ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{fx.homeClub.name}</p>
                        <p className="text-[10px] text-[#8d99a6] uppercase tracking-[0.1em]">Home</p>
                      </div>
                    </div>
                    <div className="text-center px-3">
                      {fx.status === "PLAYED" || fx.status === "LIVE" ? (
                        <p className="font-display text-3xl font-800 text-[#f5c86a] tabular-nums">{fx.homeGoals ?? 0} - {fx.awayGoals ?? 0}</p>
                      ) : (
                        <p className="font-display text-2xl font-800 text-[#8d99a6]">VS</p>
                      )}
                      <p className="text-[10px] text-[#8d99a6] mt-1">MW {fx.matchweek ?? "-"}</p>
                    </div>
                    <div className="flex items-center gap-3 min-w-0 justify-end">
                      <div className="min-w-0 text-right">
                        <p className={`font-display text-sm font-700 uppercase truncate ${!fx.isHome ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{fx.awayClub.name}</p>
                        <p className="text-[10px] text-[#8d99a6] uppercase tracking-[0.1em]">Away</p>
                      </div>
                      <ClubBadge abbreviation={fx.awayClub.abbreviation} primaryColor={fx.awayClub.primaryColor} secondaryColor={fx.awayClub.secondaryColor} accentColor={fx.awayClub.accentColor} shape={fx.awayClub.badgeShape} size="sm" />
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
                    <p className="text-[12px] text-[#98a6b3]">{fx.status === "LIVE" ? "Match is live now." : fx.status === "PLAYED" ? "Full time result recorded." : countdown ? `Countdown: ${countdown}` : "Awaiting schedule."}</p>
                    <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push(`/dashboard/league/match/${fx.id}`)}>
                      {fx.status === "LIVE" ? "Return to match" : fx.status === "PLAYED" ? "View match report" : "View match"}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-[12px]">
                  <div className="stat-block"><p className="stat-label">Competition</p><p className="mt-1 text-[#eef3f7] font-semibold">{nextFixture?.season?.name || "League"}</p></div>
                  <div className="stat-block"><p className="stat-label">Kickoff</p><p className="mt-1 text-[#eef3f7] font-semibold">{kickoff ? kickoff.toLocaleString() : "TBD"}</p></div>
                  <div className="stat-block"><p className="stat-label">Opponent</p><p className="mt-1 text-[#eef3f7] font-semibold">{opp.managerName || "No manager"} <span className={opp.isOnline ? "text-[#7ee6c3]" : "text-[#8d99a6]"}>· {opp.isOnline ? "Online" : "Offline"}</span></p></div>
                  <div className="stat-block"><p className="stat-label">Readiness</p><p className="mt-1 text-[#eef3f7] font-semibold">{myReady ? "You ready" : "You not ready"} <span className="text-[#8d99a6]">/ {oppReady ? "Opp ready" : "Opp not ready"}</span></p></div>
                  <div className="stat-block"><p className="stat-label">Your lineup</p><p className="mt-1 text-[#eef3f7] font-semibold">{fx.myLineupValid ? "Submitted" : "Not submitted"}</p></div>
                  <div className="stat-block"><p className="stat-label">Venue</p><p className="mt-1 text-[#eef3f7] font-semibold">{fx.isHome ? "Home" : "Away"}</p></div>
                </div>
              </div>
            );
          })() : (
            <p className="mt-5 text-sm text-[#98a6b3]">No fixture found yet. Open Fixtures to view the schedule.</p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="Formation" value={formation.name} sub="Active tactical setup" />
          <StatCard label="Squad size" value={String(players.length)} sub="Registered players" />
          <StatCard label="Average OVR" value={avgOvr} sub={topPlayer ? `Top player: ${topPlayer.name} (${topPlayer.ovr})` : "Squad rating"} />
          <StatCard label="Budget" value={formatEuro(club.budget)} sub="Transfer funds available" accent />
          <StatCard label="Server" value={club.serverName} sub="League world" />
        </div>

        <div className="mt-8">
          <div className="flex items-end justify-between gap-4 mb-4">
            <div>
              <p className="section-kicker">Manager Briefing</p>
              <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">Control Room</h2>
            </div>
            <p className="text-sm text-[#8d99a6] hidden md:block">Jump into the areas that move your club forward.</p>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            <QuickAction title="Fixtures" desc="Your match schedule, results and match lobby." onClick={() => router.push("/dashboard/fixtures")} icon="📅" />
            <QuickAction title="Free agents" desc="Scout and sign players without transfer fees." onClick={() => router.push("/dashboard/free-agents")} icon="◎" />
            <QuickAction title="Scouting" desc="Track pending reports and unlocked attributes." onClick={() => router.push("/dashboard/scouting")} icon="⌕" />
            <QuickAction title="Server chat" desc="Talk with managers in your league." onClick={() => router.push("/dashboard/chat")} icon="◬" />
            <QuickAction title="Notifications" desc="Contracts, transfers, reports and messages." onClick={() => router.push("/dashboard/notifications")} icon="◔" />
          </div>
        </div>

        <div className="mt-8 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
          {/* Starting XI */}
          <section className="panel panel-accent-top rounded-2xl p-5 md:p-6">
            <div className="flex items-end justify-between gap-4 border-b border-white/8 pb-4">
              <div>
                <p className="section-kicker">Matchday Setup</p>
                <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">Starting XI</h2>
                <p className="mt-1 text-sm text-[#98a6b3]">{formation.name} · {starters.length} starters selected</p>
              </div>
              <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/lineup")}>Edit lineup</button>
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
          <section className="panel panel-accent-top rounded-2xl p-5 md:p-6" id="squad-section">
            <div className="flex items-end justify-between gap-4 border-b border-white/8 pb-4">
              <div>
                <p className="section-kicker">Squad Overview</p>
                <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">Full Roster</h2>
                <p className="mt-1 text-sm text-[#98a6b3]">{players.length} players · {bench.length} on bench</p>
              </div>
              <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/transfers")}>Open market</button>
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
    <div className="metric-card rounded-2xl">
      <p className="metric-label">{label}</p>
      <p className={`metric-value ${accent ? "text-[#f5c86a]" : ""}`} style={{ fontSize: "2.1rem" }}>{value}</p>
      <p className="metric-sub">{sub}</p>
    </div>
  );
}

function QuickAction({ title, desc, onClick, icon }: { title: string; desc: string; onClick: () => void; icon: string }) {
  return (
    <button onClick={onClick} className="panel group rounded-2xl p-5 text-left transition-all hover:-translate-y-1 hover:border-[#f5c86a]/28 hover:shadow-[0_18px_40px_rgba(0,0,0,0.28)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.06),rgba(255,255,255,0.02))] font-display text-lg text-[#f0d78a] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">{icon}</div>
        <span className="font-display text-[10px] tracking-[0.16em] text-[#7f8c98] uppercase group-hover:text-[#f5c86a]">Open →</span>
      </div>
      <p className="font-display mt-5 text-[1.45rem] font-700 uppercase tracking-[0.02em] text-[#f3f6f8] leading-none">{title}</p>
      <p className="mt-3 text-sm leading-6 text-[#95a3af]">{desc}</p>
    </button>
  );
}
