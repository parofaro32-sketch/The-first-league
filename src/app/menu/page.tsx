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
    { label: "Continue Career", sub: club ? `Resume as ${club.name}` : "Pick a club and start", icon: "▶", action: () => { if (!user) { router.push("/login?next=/servers"); return; } router.push(club ? "/dashboard" : "/servers"); }, primary: true },
    { label: "Transfer Market", sub: "Buy and sell players", icon: "⇄", action: () => { if (requireClub("/dashboard/transfers")) router.push("/dashboard/transfers"); } },
    { label: "Free Agents", sub: "Scout and sign available players", icon: "◎", action: () => { if (requireClub("/dashboard/free-agents")) router.push("/dashboard/free-agents"); } },
    { label: "Scouting", sub: "Reports and player intelligence", icon: "⌕", action: () => { if (requireClub("/dashboard/scouting")) router.push("/dashboard/scouting"); } },
    { label: "Server Chat", sub: "Talk with managers in your league", icon: "◬", action: () => { if (requireClub("/dashboard/chat")) router.push("/dashboard/chat"); } },
    { label: "Notifications", sub: "Offers, reports and club updates", icon: "◔", action: () => { if (requireAuth("/dashboard/notifications")) router.push("/dashboard/notifications"); } },
  ];

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#07090d] text-[#f1f4f7]">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_1000px_520px_at_70%_0%,rgba(245,200,106,0.14),transparent_55%),radial-gradient(ellipse_800px_500px_at_0%_90%,rgba(126,230,195,0.08),transparent_60%),linear-gradient(180deg,#0b1118_0%,#080b10_50%,#06080b_100%)]" />
        <div className="absolute right-[8%] top-[6%] h-[420px] w-[420px] rounded-full border border-white/[0.04]" />
        <div className="absolute right-[10%] top-[10%] h-[280px] w-[280px] rounded-full border border-[#f5c86a]/[0.08]" />
        <div className="absolute left-[-6%] bottom-[10%] h-[360px] w-[360px] rounded-full border border-white/[0.03]" />
        <div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)", backgroundSize: "88px 88px" }} />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-[1680px] flex-col px-5 md:px-8">
        <header className="flex items-center justify-between gap-4 border-b border-white/8 py-5">
          <div className="flex items-center gap-4">
            <div className="app-brand-mark" style={{ width: 46, height: 46 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
                <div className="flex items-center gap-3 border border-white/10 bg-white/[0.03] px-3 py-2 rounded-md">
                  <div className="text-right">
                    <p className="font-display text-sm font-700 uppercase tracking-[0.04em] text-[#f3f6f8]">{name}</p>
                    <p className="text-[10px] tracking-[0.12em] text-[#8d99a6] uppercase">{club ? club.name : "No club"}</p>
                  </div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-md border border-[#f5c86a]/25 bg-[#f5c86a]/10 font-display text-xs font-700 text-[#f5c86a]">
                    {name.slice(0, 2).toUpperCase()}
                  </div>
                </div>
              </>
            ) : (
              <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/login")}>Sign in</button>
            )}
          </div>
        </header>

        <div className="grid flex-1 gap-8 py-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-end lg:py-10">
          <div className="flex flex-col justify-center">
            <p className="font-display text-[12px] font-700 tracking-[0.36em] text-[#f5c86a] uppercase">Manager Headquarters</p>
            <h1 className="font-display mt-4 max-w-4xl text-5xl font-700 uppercase leading-[0.88] tracking-[0.01em] text-[#f3f6f8] sm:text-7xl md:text-[5.8rem]">
              Build your
              <span className="block text-[#f5c86a]">football dynasty</span>
            </h1>
            <p className="mt-6 max-w-xl text-[15px] leading-7 text-[#98a6b3]">
              Take control of your club, shape your tactics, work the transfer market, scout hidden talent, and compete against real managers in your league.
            </p>

            {message && <div className="mt-5 max-w-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-[#dce5ee] rounded-md">{message}</div>}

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

            {club && (
              <div className="mt-10 flex max-w-xl items-center gap-5 border border-white/10 bg-white/[0.03] p-5 rounded-xl">
                <ClubBadge abbreviation={club.abbreviation} primaryColor={club.primaryColor} secondaryColor={club.secondaryColor} accentColor={club.accentColor} shape={club.badgeShape} size="lg" />
                <div className="min-w-0">
                  <p className="font-display text-[10px] tracking-[0.24em] text-[#8d99a6] uppercase">Current club</p>
                  <p className="font-display mt-1 text-3xl font-700 uppercase tracking-[0.02em] text-[#f3f6f8]">{club.name}</p>
                  <p className="mt-1 text-sm text-[#98a6b3]">{club.serverName} · Manager: <span className="text-[#eef3f7]">{name}</span></p>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {navCards.map((card, i) => (
              <button
                key={card.label}
                onClick={card.action}
                className={`group relative overflow-hidden rounded-xl border p-5 text-left transition-all hover:-translate-y-0.5 ${card.primary ? "border-[#f5c86a]/25 bg-[linear-gradient(180deg,rgba(245,200,106,0.10),rgba(255,255,255,0.02))]" : "border-white/8 bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.015))] hover:border-[#f5c86a]/25"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className={`flex h-10 w-10 items-center justify-center rounded-lg border font-display text-lg ${card.primary ? "border-[#f5c86a]/30 bg-[#f5c86a]/10 text-[#f5c86a]" : "border-white/10 bg-white/[0.04] text-[#d7e1ea]"}`}>
                    {card.icon}
                  </div>
                  <span className="font-display text-[10px] tracking-[0.2em] text-[#7f8c98] uppercase">0{i + 1}</span>
                </div>
                <p className="font-display mt-5 text-2xl font-700 uppercase tracking-[0.02em] text-[#f3f6f8]">{card.label}</p>
                <p className="mt-2 text-sm leading-6 text-[#95a3af]">{card.sub}</p>
                <div className="mt-5 font-display text-[11px] font-700 tracking-[0.18em] text-[#8d99a6] uppercase transition-colors group-hover:text-[#f5c86a]">Open →</div>
              </button>
            ))}
          </div>
        </div>

        {/* Profile / settings drawers */}
        {(showProfile || showSettings) && (
          <div className="mb-8 grid gap-4 lg:grid-cols-2">
            {showProfile && (
              <div className="panel rounded-xl p-6">
                <p className="font-display text-[11px] tracking-[0.24em] text-[#f5c86a] uppercase">Manager Profile</p>
                <div className="mt-5 grid gap-4 sm:grid-cols-2 text-sm">
                  <div><p className="text-[#8d99a6]">Manager name</p><p className="mt-1 text-[#f3f6f8] font-medium">{name}</p></div>
                  <div><p className="text-[#8d99a6]">Email</p><p className="mt-1 text-[#f3f6f8] font-medium">{user?.email || "—"}</p></div>
                  <div><p className="text-[#8d99a6]">Club</p><p className="mt-1 text-[#f3f6f8] font-medium">{club?.name || "No club selected"}</p></div>
                  <div><p className="text-[#8d99a6]">Server</p><p className="mt-1 text-[#f3f6f8] font-medium">{club?.serverName || "—"}</p></div>
                </div>
                <div className="mt-6 flex gap-3">
                  {club ? <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard")}>Open club</button> : <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/servers")}>Choose club</button>}
                  <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => setShowProfile(false)}>Close</button>
                </div>
              </div>
            )}
            {showSettings && (
              <div className="panel rounded-xl p-6">
                <p className="font-display text-[11px] tracking-[0.24em] text-[#f5c86a] uppercase">Settings</p>
                <div className="mt-5 space-y-4 text-sm text-[#cfd8e1]">
                  <div className="flex items-center justify-between gap-4 border border-white/8 bg-white/[0.02] p-4 rounded-lg">
                    <div>
                      <p className="font-medium text-[#f3f6f8]">Account</p>
                      <p className="mt-1 text-[#8d99a6]">Signed in with Discord. Your club progress is saved automatically.</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 border border-white/8 bg-white/[0.02] p-4 rounded-lg">
                    <div>
                      <p className="font-medium text-[#f3f6f8]">Session</p>
                      <p className="mt-1 text-[#8d99a6]">Sign out of this device. Your club and progress remain safe.</p>
                    </div>
                    <button className="btn-danger px-4 py-2 text-[12px]" onClick={handleLogout} disabled={busyLogout}>{busyLogout ? "Signing out..." : "Sign out"}</button>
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
