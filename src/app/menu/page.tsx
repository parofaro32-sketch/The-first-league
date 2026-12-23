"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";
import { saveRecoveryToken, tryRestoreAuthFromLocalToken } from "@/lib/client-recovery";

type ClubInfo = {
  id: string; name: string; abbreviation: string; primaryColor: string; secondaryColor: string;
  accentColor: string; badgeShape: string; serverId: string; serverName: string;
};
type UserInfo = {
  id: string; email?: string | null; managerName?: string | null; username?: string | null; createdAt: string; club: ClubInfo | null;
};
function displayName(u: UserInfo | null | undefined) {
  return u?.managerName || u?.username || u?.email?.split("@")[0] || "Manager";
}

export default function MenuPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyLogout, setBusyLogout] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [nextFixture, setNextFixture] = useState<any>(null);
  const [nextFixtureLoading, setNextFixtureLoading] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      let me: any = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const res = await fetch("/api/auth/me", { cache: "no-store" });
          const data = await res.json().catch(() => ({ user: null }));
          if (res.ok) {
            me = data;
            break;
          }
          if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, 700 * (attempt + 1))); continue; }
          me = data;
          break;
        } catch {
          if (attempt < 3) { await new Promise((r) => setTimeout(r, 700 * (attempt + 1))); continue; }
        }
      }
      if (me?.recoveryToken) saveRecoveryToken(me.recoveryToken);
      if (!me?.user && !me?.transient) {
        const restored = await tryRestoreAuthFromLocalToken();
        if (restored?.user) me = restored;
      }
      if (mounted) setUser(me?.user ?? null);
      if (mounted) setLoading(false);
    })();
    return () => { mounted = false; };
  }, []);

  const club = user?.club ?? null;
  const name = displayName(user);

  useEffect(() => {
    if (!user?.club) { setNextFixture(null); return; }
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
  }, [user?.club?.id]);

  function requireAuth(next: string) {
    if (!user) { router.push(`/login?next=${encodeURIComponent(next)}`); return false; }
    return true;
  }
  function requireClub(next: string) {
    if (!user) { router.push(`/login?next=${encodeURIComponent(next)}`); return false; }
    if (!user.club) { setMessage("Join a club first to access this feature."); router.push("/servers"); return false; }
    return true;
  }

  async function handleLogout() {
    setBusyLogout(true);
    setMessage(null);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setMessage(data.error || "Failed to log out."); return; }
      setUser(null);
      setShowProfile(false);
      setShowSettings(false);
      setMessage("Signed out.");
      router.refresh();
    } catch { setMessage("Network error while signing out."); }
    finally { setBusyLogout(false); }
  }

  const navCards = [
    { label: "Continue Career", sub: club ? `Resume control of ${club.name}` : "Pick a club and start your story", icon: "▶", action: () => { if (!user) { router.push("/login?next=/servers"); return; } router.push(club ? "/dashboard" : "/servers"); }, primary: true, value: club ? "Ready" : "Start" },
    { label: "Next Match", sub: "Fixture, lobby and kickoff", icon: "⚽", action: () => { if (requireClub("/dashboard/fixtures")) router.push(nextFixture?.nextFixture?.id ? `/dashboard/league/match/${nextFixture.nextFixture.id}` : "/dashboard/fixtures"); }, value: "Match" },
    { label: "Tactics Board", sub: "Set your shape and starting XI", icon: "▦", action: () => { if (requireClub("/dashboard/lineup")) router.push("/dashboard/lineup"); }, value: "XI" },
    { label: "Transfer Market", sub: "Buy, sell and negotiate deals", icon: "⇄", action: () => { if (requireClub("/dashboard/transfers")) router.push("/dashboard/transfers"); }, value: "Live" },
    { label: "Free Agents", sub: "Find value in the open market", icon: "◎", action: () => { if (requireClub("/dashboard/free-agents")) router.push("/dashboard/free-agents"); }, value: "Pool" },
    { label: "Scouting", sub: "Reports and hidden talent", icon: "⌕", action: () => { if (requireClub("/dashboard/scouting")) router.push("/dashboard/scouting"); }, value: "Intel" },
    { label: "Fixtures", sub: "Schedule, results and reports", icon: "📅", action: () => { if (requireClub("/dashboard/fixtures")) router.push("/dashboard/fixtures"); }, value: "Cal" },
    { label: "League Table", sub: "Standings and season progress", icon: "▤", action: () => { if (requireClub("/dashboard/league")) router.push("/dashboard/league"); }, value: "Table" },
  ];

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#070a0e] text-[#f2f5f7]">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_1000px_560px_at_72%_-5%,rgba(245,200,106,0.16),transparent_55%),radial-gradient(ellipse_900px_520px_at_0%_90%,rgba(126,230,195,0.08),transparent_60%),linear-gradient(180deg,#0b1118_0%,#080c11_50%,#06080b_100%)]" />
        <div className="absolute right-[6%] top-[8%] h-[460px] w-[460px] rounded-full border border-white/[0.04]" />
        <div className="absolute right-[9%] top-[12%] h-[300px] w-[300px] rounded-full border border-[#f5c86a]/[0.08]" />
        <div className="absolute left-[-8%] bottom-[8%] h-[420px] w-[420px] rounded-full border border-white/[0.03]" />
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)", backgroundSize: "96px 96px" }} />
        <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#f5c86a]/40 to-transparent" />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-[1680px] flex-col px-5 md:px-8">
        <header className="flex items-center justify-between gap-4 border-b border-white/8 py-5">
          <div className="flex items-center gap-4">
            <div className="app-brand-mark" style={{ width: 48, height: 48 }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="currentColor" strokeWidth="1.5" />
                <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="currentColor" strokeWidth="1.1" />
              </svg>
            </div>
            <div>
              <p className="font-display text-[10px] font-700 tracking-[0.32em] text-[#f5c86a] uppercase">Football Manager</p>
              <p className="font-display text-xl font-700 tracking-[0.04em] text-[#f3f6f8] uppercase">Pitch Dominion</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <>
                <button className="btn-secondary hidden sm:inline-flex px-4 py-2.5 text-[12px]" onClick={() => setShowProfile((v) => !v)}>Profile</button>
                <button className="btn-secondary hidden sm:inline-flex px-4 py-2.5 text-[12px]" onClick={() => setShowSettings((v) => !v)}>Settings</button>
                <div className="flex items-center gap-3 border border-white/10 bg-white/[0.035] px-3 py-2 rounded-xl">
                  <div className="text-right">
                    <p className="font-display text-sm font-700 uppercase tracking-[0.04em] text-[#f3f6f8]">{name}</p>
                    <p className="text-[10px] tracking-[0.12em] text-[#8d99a6] uppercase">{club ? club.name : "No club"}</p>
                  </div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#f5c86a]/25 bg-[#f5c86a]/10 font-display text-xs font-700 text-[#f5c86a]">
                    {name.slice(0, 2).toUpperCase()}
                  </div>
                </div>
              </>
            ) : (
              <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/login")}>Sign in</button>
            )}
          </div>
        </header>

        <div className="grid flex-1 gap-8 py-8 lg:grid-cols-[minmax(0,1.0fr)_minmax(0,1.0fr)] lg:items-start lg:py-10">
          <div className="flex flex-col justify-center lg:pt-4">
            <div className="flex items-center gap-3 mb-6">
              <span className="broadcast-strip"><span className="inline-block h-1.5 w-1.5 rounded-full bg-[#7ee6c3]" /> Manager Headquarters</span>
              <span className="chip chip-muted">Live Career Mode</span>
            </div>
            <h1 className="font-display max-w-4xl text-5xl font-700 uppercase leading-[0.84] tracking-[0.01em] text-[#f3f6f8] sm:text-7xl md:text-[6rem] xl:text-[6.8rem]">
              Build your
              <span className="block text-[#f5c86a]">football</span>
              <span className="block text-[#f3f6f8]">dynasty</span>
            </h1>
            <p className="mt-7 max-w-xl text-[15px] leading-8 text-[#98a6b3] md:text-lg">
              Take control of your club, shape your tactics, work the transfer market, scout hidden talent, and compete against real managers in a living league.
            </p>

            {message && <div className="notice mt-6 max-w-xl">{message}</div>}

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button className="btn-primary px-7 py-4 text-[15px]" onClick={() => { if (!user) { router.push("/login?next=/servers"); return; } router.push(club ? "/dashboard" : "/servers"); }}>
                {club ? "Continue career" : user ? "Choose your club" : "Start your career"}
              </button>
              {club ? (
                <button className="btn-secondary px-6 py-4 text-[14px]" onClick={() => router.push("/dashboard/lineup")}>Open tactics</button>
              ) : (
                <button className="btn-secondary px-6 py-4 text-[14px]" onClick={() => router.push(user ? "/servers" : "/login")}>{user ? "Browse servers" : "Sign in"}</button>
              )}
            </div>

            {club ? (
              <div className="mt-10 panel panel-accent-top rounded-2xl p-6 max-w-2xl overflow-hidden" style={{ background: `linear-gradient(135deg, ${club.primaryColor}18 0%, rgba(255,255,255,0.02) 45%, rgba(0,0,0,0.1) 100%)` }}>
                <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                  <div className="shrink-0 rounded-xl border border-white/10 bg-black/20 p-2">
                    <ClubBadge abbreviation={club.abbreviation} primaryColor={club.primaryColor} secondaryColor={club.secondaryColor} accentColor={club.accentColor} shape={club.badgeShape} size="lg" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="stat-label">Current club</p>
                    <p className="font-display mt-2 text-3xl md:text-4xl font-700 uppercase tracking-[0.02em] text-[#f3f6f8]">{club.name}</p>
                    <p className="mt-2 text-sm text-[#98a6b3]">{club.serverName} <span className="text-white/20">•</span> Manager: <span className="text-[#eef3f7]">{name}</span></p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <span className="chip chip-green">Active career</span>
                      <span className="chip chip-gold">{club.abbreviation}</span>
                      <span className="chip chip-muted">{club.serverName}</span>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-10 panel rounded-2xl p-6 max-w-2xl">
                <p className="stat-label">Career status</p>
                <p className="font-display mt-3 text-2xl font-700 uppercase text-[#f3f6f8]">{loading ? "Loading profile..." : user ? "No club selected" : "Not signed in"}</p>
                <p className="mt-2 text-sm leading-7 text-[#98a6b3]">
                  {user ? "Choose a server and claim a club to unlock the full manager experience." : "Sign in with Discord to claim a club and start your career."}
                </p>
              </div>
            )}

            {club && (
              <div className="mt-6 panel rounded-2xl p-6 max-w-2xl">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <p className="stat-label">{nextFixture?.nextFixture?.status === "LIVE" ? "Match live" : nextFixture?.nextFixture?.status === "PLAYED" ? "Last result" : "Next match"}</p>
                    <p className="font-display mt-2 text-2xl font-700 uppercase text-[#f3f6f8]">
                      {nextFixtureLoading ? "Loading fixture..." : nextFixture?.nextFixture ? `${nextFixture.nextFixture.homeClub.abbreviation} vs ${nextFixture.nextFixture.awayClub.abbreviation}` : "No fixture scheduled"}
                    </p>
                  </div>
                  {nextFixture?.nextFixture?.status === "LIVE" && <span className="chip chip-gold">LIVE</span>}
                  {nextFixture?.nextFixture?.status === "SCHEDULED" && <span className="chip chip-muted">Upcoming</span>}
                  {nextFixture?.nextFixture?.status === "PLAYED" && <span className="chip chip-muted">FT</span>}
                </div>

                {nextFixture?.nextFixture ? (() => {
                  const fx = nextFixture.nextFixture;
                  const opp = fx.isHome ? fx.awayClub : fx.homeClub;
                  const kickoff = fx.scheduledKickoffAt ? new Date(fx.scheduledKickoffAt) : null;
                  const now = Date.now();
                  const ms = kickoff ? kickoff.getTime() - now : null;
                  const countdown = ms == null ? null : ms <= 0 ? (fx.status === "SCHEDULED" ? "Kickoff due" : "Started") : (() => { const h = Math.floor(ms/3600000); const m = Math.floor((ms%3600000)/60000); return h > 24 ? `${Math.floor(h/24)}d ${h%24}h` : `${h}h ${m}m`; })();
                  const myReady = fx.isHome ? fx.homeReady : fx.awayReady;
                  const oppReady = fx.isHome ? fx.awayReady : fx.homeReady;
                  const oppOnline = opp.isOnline;
                  return (
                    <div className="mt-5">
                      <div className="flex items-center justify-between gap-4 rounded-xl border border-white/8 bg-black/20 p-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <ClubBadge abbreviation={fx.homeClub.abbreviation} primaryColor={fx.homeClub.primaryColor} secondaryColor={fx.homeClub.secondaryColor} accentColor={fx.homeClub.accentColor} shape={fx.homeClub.badgeShape} size="sm" />
                          <div className="min-w-0">
                            <p className="font-display text-sm font-700 uppercase text-[#f3f6f8] truncate">{fx.homeClub.name}</p>
                            <p className="text-[10px] text-[#8d99a6] uppercase tracking-[0.1em]">Home</p>
                          </div>
                        </div>
                        <div className="text-center px-2">
                          {fx.status === "PLAYED" || fx.status === "LIVE" ? (
                            <p className="font-display text-2xl font-800 text-[#f5c86a] tabular-nums">{fx.homeGoals ?? 0} - {fx.awayGoals ?? 0}</p>
                          ) : (
                            <p className="font-display text-xl font-800 text-[#8d99a6]">VS</p>
                          )}
                          <p className="text-[10px] text-[#8d99a6] mt-1">MW {fx.matchweek ?? "-"}</p>
                        </div>
                        <div className="flex items-center gap-3 min-w-0 justify-end">
                          <div className="min-w-0 text-right">
                            <p className="font-display text-sm font-700 uppercase text-[#f3f6f8] truncate">{fx.awayClub.name}</p>
                            <p className="text-[10px] text-[#8d99a6] uppercase tracking-[0.1em]">Away</p>
                          </div>
                          <ClubBadge abbreviation={fx.awayClub.abbreviation} primaryColor={fx.awayClub.primaryColor} secondaryColor={fx.awayClub.secondaryColor} accentColor={fx.awayClub.accentColor} shape={fx.awayClub.badgeShape} size="sm" />
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
                        <div className="stat-block"><p className="stat-label">Competition</p><p className="mt-1 text-[#eef3f7] font-semibold">{nextFixture?.season?.name || "League"}</p></div>
                        <div className="stat-block"><p className="stat-label">Kickoff</p><p className="mt-1 text-[#eef3f7] font-semibold">{kickoff ? kickoff.toLocaleString() : "TBD"}</p></div>
                        <div className="stat-block"><p className="stat-label">Opponent manager</p><p className="mt-1 text-[#eef3f7] font-semibold">{opp.managerName || "No manager"} <span className={oppOnline ? "text-[#7ee6c3]" : "text-[#8d99a6]"}>· {oppOnline ? "Online" : "Offline"}</span></p></div>
                        <div className="stat-block"><p className="stat-label">Readiness</p><p className="mt-1 text-[#eef3f7] font-semibold">{myReady ? "You ready" : "You not ready"} <span className="text-[#8d99a6]">/ {oppReady ? "Opp ready" : "Opp not ready"}</span></p></div>
                        <div className="stat-block"><p className="stat-label">Lineup</p><p className="mt-1 text-[#eef3f7] font-semibold">{fx.myLineupValid ? "Submitted" : "Not submitted"} <span className="text-[#8d99a6]">/ { (fx.isHome ? fx.awayLineupValid : fx.homeLineupValid) ? "Opp submitted" : "Opp missing" }</span></p></div>
                      </div>

                      <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
                        <p className="text-[12px] text-[#98a6b3]">{fx.status === "LIVE" ? "Match is live now." : fx.status === "PLAYED" ? "Full time result recorded." : countdown ? `Countdown: ${countdown}` : "Awaiting schedule."}</p>
                        <div className="flex gap-2">
                          <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/fixtures")}>Fixtures</button>
                          <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push(`/dashboard/league/match/${fx.id}`)}>
                            {fx.status === "LIVE" ? "Return to match" : fx.status === "PLAYED" ? "View match report" : "View match"}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })() : (
                  <p className="mt-4 text-sm text-[#98a6b3]">{nextFixtureLoading ? "Checking your next fixture..." : "No upcoming fixture found yet. Open Fixtures to generate the schedule."}</p>
                )}
              </div>
            )}
          </div>


          <div className="grid gap-3 sm:grid-cols-2">
            {navCards.map((card, i) => (
              <button
                key={card.label}
                onClick={card.action}
                className={`group relative overflow-hidden rounded-2xl border p-5 text-left transition-all hover:-translate-y-0.5 ${card.primary ? "border-[#f5c86a]/30 bg-[linear-gradient(180deg,rgba(245,200,106,0.12),rgba(255,255,255,0.02))] shadow-[0_16px_40px_rgba(0,0,0,0.22)]" : "border-white/8 bg-[linear-gradient(180deg,rgba(255,255,255,0.045),rgba(255,255,255,0.015))] hover:border-[#f5c86a]/28"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl border font-display text-lg ${card.primary ? "border-[#f5c86a]/35 bg-[#f5c86a]/12 text-[#f5c86a]" : "border-white/10 bg-white/[0.04] text-[#d7e1ea]"}`}>
                    {card.icon}
                  </div>
                  <span className="chip chip-muted">{card.value}</span>
                </div>
                <p className="font-display mt-6 text-[1.7rem] font-700 uppercase tracking-[0.02em] text-[#f3f6f8] leading-none">{card.label}</p>
                <p className="mt-3 text-sm leading-6 text-[#95a3af]">{card.sub}</p>
                <div className="mt-5 flex items-center justify-between">
                  <span className="font-display text-[10px] font-700 tracking-[0.18em] text-[#7f8c98] uppercase">0{i + 1}</span>
                  <span className="font-display text-[11px] font-700 tracking-[0.18em] text-[#8d99a6] uppercase transition-colors group-hover:text-[#f5c86a]">Open →</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {(showProfile || showSettings) && (
          <div className="mb-8 grid gap-4 lg:grid-cols-2">
            {showProfile && (
              <div className="panel rounded-2xl p-6">
                <p className="page-kicker">Manager Profile</p>
                <div className="mt-6 grid gap-4 sm:grid-cols-2 text-sm">
                  <div className="stat-block"><p className="stat-label">Manager name</p><p className="mt-2 text-[#f3f6f8] font-semibold">{name}</p></div>
                  <div className="stat-block"><p className="stat-label">Email</p><p className="mt-2 text-[#f3f6f8] font-semibold break-all">{user?.email || "—"}</p></div>
                  <div className="stat-block"><p className="stat-label">Club</p><p className="mt-2 text-[#f3f6f8] font-semibold">{club?.name || "No club selected"}</p></div>
                  <div className="stat-block"><p className="stat-label">Server</p><p className="mt-2 text-[#f3f6f8] font-semibold">{club?.serverName || "—"}</p></div>
                </div>
                <div className="mt-6 flex gap-3">
                  {club ? <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard")}>Open club</button> : <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/servers")}>Choose club</button>}
                  <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => setShowProfile(false)}>Close</button>
                </div>
              </div>
            )}
            {showSettings && (
              <div className="panel rounded-2xl p-6">
                <p className="page-kicker">Settings</p>
                <div className="mt-6 space-y-4 text-sm text-[#cfd8e1]">
                  <div className="flex items-center justify-between gap-4 border border-white/8 bg-white/[0.02] p-4 rounded-xl">
                    <div>
                      <p className="font-semibold text-[#f3f6f8]">Account</p>
                      <p className="mt-1 text-[#8d99a6]">Signed in with Discord. Your club progress is saved automatically.</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 border border-white/8 bg-white/[0.02] p-4 rounded-xl">
                    <div>
                      <p className="font-semibold text-[#f3f6f8]">Session</p>
                      <p className="mt-1 text-[#8d99a6]">Sign out of this device. Your club and progress remain safe.</p>
                    </div>
                    <button className="btn-danger px-4 py-2.5 text-[12px]" onClick={handleLogout} disabled={busyLogout}>{busyLogout ? "Signing out..." : "Sign out"}</button>
                  </div>
                </div>
                <div className="mt-6">
                  <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => setShowSettings(false)}>Close</button>
                </div>
              </div>
            )}
          </div>
        )}

        <footer className="border-t border-white/8 py-5 text-[11px] tracking-[0.1em] text-[#6e7b87] uppercase">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Pitch Dominion © 2026</span>
            <span>Online football management</span>
          </div>
        </footer>
      </div>
    </main>
  );
}
