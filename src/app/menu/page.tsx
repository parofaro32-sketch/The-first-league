"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";

type ClubInfo = {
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

type UserInfo = {
  id: string;
  email?: string | null;
  managerName?: string | null;
  username?: string | null;
  createdAt: string;
  club: ClubInfo | null;
};

type MeResponse = { user: UserInfo | null; configured?: boolean };

function displayName(u: UserInfo | null | undefined) {
  return u?.managerName || u?.username || u?.email?.split("@")[0] || "Manager";
}

export default function MenuPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [panel, setPanel] = useState<"none" | "profile" | "settings" | "club">("none");
  const [busyLogout, setBusyLogout] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmResignSetting, setConfirmResignSetting] = useState(true);
  const [compactMode, setCompactMode] = useState(false);

  useEffect(() => {
    const savedConfirm = localStorage.getItem("fm_confirm_resign");
    const savedCompact = localStorage.getItem("fm_compact_mode");
    if (savedConfirm !== null) setConfirmResignSetting(savedConfirm === "1");
    if (savedCompact !== null) setCompactMode(savedCompact === "1");
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const res = await fetch("/api/auth/me", { cache: "no-store" });
          if (res.ok) {
            const data: MeResponse = await res.json().catch(() => ({ user: null }));
            if (mounted) setUser(data.user ?? null);
            break;
          }
          // 5xx or transient: retry. Do not clear user state.
          if (res.status >= 500 && attempt < 3) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
          // Non-OK (non-5xx): keep previous state to avoid transient logout.
          break;
        } catch {
          // Network error: retry, keep previous state.
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
        }
      }
      if (mounted) setLoading(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  function goPlay() {
    if (!user) {
      router.push("/login?next=/servers");
      return;
    }
    if (user.club) {
      router.push("/dashboard");
    } else {
      router.push("/servers");
    }
  }

  function goTeamManagement() {
    if (!user) {
      setMessage("Sign in to access team management.");
      return;
    }
    if (!user.club) {
      setMessage("Join a club first to access team management.");
      router.push("/servers");
      return;
    }
    router.push("/dashboard");
  }

  function goLineup() {
    if (!user) { setMessage("Sign in to edit your lineup."); return; }
    if (!user.club) { setMessage("Join a club first to edit a lineup."); router.push("/servers"); return; }
    router.push("/dashboard/lineup");
  }

  function goSquad() {
    if (!user) { setMessage("Sign in to view your squad."); return; }
    if (!user.club) { setMessage("Join a club first to view your squad."); router.push("/servers"); return; }
    router.push("/dashboard#squad-section");
  }

  function goTransfers() {
    if (!user) { setMessage("Sign in to access the transfer market."); return; }
    if (!user.club) { setMessage("Join a club first to access the transfer market."); router.push("/servers"); return; }
    router.push("/dashboard/transfers");
  }

  function goNotifications() {
    if (!user) { setMessage("Sign in to view notifications."); return; }
    router.push("/dashboard/notifications");
  }

  async function handleLogout() {
    setBusyLogout(true);
    setMessage(null);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage(data.error || "Failed to log out.");
        return;
      }
      setUser(null);
      setPanel("none");
      setMessage("You have been signed out.");
      router.refresh();
    } catch {
      setMessage("Network error while signing out.");
    } finally {
      setBusyLogout(false);
    }
  }

  function saveSettings() {
    localStorage.setItem("fm_confirm_resign", confirmResignSetting ? "1" : "0");
    localStorage.setItem("fm_compact_mode", compactMode ? "1" : "0");
    setMessage("Settings saved.");
    setPanel("none");
  }

  const club = user?.club ?? null;
  const name = displayName(user);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#070b09] text-[#eef5f1]">
      {/* Background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_900px_500px_at_15%_10%,rgba(184,255,60,0.12),transparent_60%),radial-gradient(ellipse_700px_500px_at_85%_75%,rgba(31,122,69,0.20),transparent_65%),linear-gradient(180deg,#0a100d_0%,#070b09_45%,#060a08_100%)]" />
        <div className="absolute inset-0 opacity-[0.045]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)", backgroundSize: "72px 72px" }} />
        <div className="absolute -top-24 right-[-6%] h-[420px] w-[420px] rounded-full border border-white/[0.04]" />
        <div className="absolute -top-10 right-[-2%] h-[280px] w-[280px] rounded-full border border-white/[0.04]" />
        <div className="absolute bottom-[-120px] left-[-80px] h-[360px] w-[360px] rounded-full border border-[#b8ff3c]/[0.07]" />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-[1600px] flex-col px-5 md:px-8">
        {/* Top nav */}
        <header className="flex items-center justify-between gap-4 border-b border-white/10 py-5">
          <div className="flex items-center gap-4">
            <button className="flex items-center gap-3" onClick={() => { setPanel("none"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
              <div className="flex h-11 w-11 items-center justify-center border border-[#b8ff3c]/35 bg-[#b8ff3c]/10">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#B8FF3C" strokeWidth="1.4" />
                  <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#B8FF3C" strokeWidth="1.1" />
                </svg>
              </div>
              <div className="hidden sm:block">
                <p className="font-display text-[10px] font-semibold tracking-[0.3em] text-[#b8ff3c] uppercase">Football Management</p>
                <p className="font-display text-xl font-800 tracking-[0.04em] text-[#f2f7f4] uppercase">Pitch Dominion</p>
              </div>
            </button>

            <nav className="ml-4 hidden items-center gap-1 lg:flex" aria-label="Primary">
              <NavBtn label="Home" active={panel === "none"} onClick={() => setPanel("none")} />
              <NavBtn label="My Club" onClick={() => club ? router.push("/dashboard") : (user ? router.push("/servers") : router.push("/login?next=/servers"))} />
              <NavBtn label="Team Management" onClick={goTeamManagement} />
              <NavBtn label="Profile" active={panel === "profile"} onClick={() => setPanel("profile")} />
              <NavBtn label="Settings" active={panel === "settings"} onClick={() => setPanel("settings")} />
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {loading ? (
              <span className="text-sm text-[#8fa39a]">Loading...</span>
            ) : user ? (
              <div className="flex items-center gap-3">
                <div className="hidden text-right md:block">
                  <p className="font-display text-sm font-700 tracking-[0.06em] text-[#f2f7f4] uppercase">{name}</p>
                  <p className="text-[11px] tracking-[0.08em] text-[#8fa39a] uppercase">{club ? club.name : "No club"}</p>
                </div>
                <button onClick={() => setPanel("profile")} className="flex h-10 w-10 items-center justify-center rounded-sm border border-white/15 bg-white/5 font-display text-sm font-700 text-[#b8ff3c] hover:border-[#b8ff3c]/40">
                  {name.slice(0, 2).toUpperCase()}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button className="btn-secondary px-4 py-2 text-[13px]" onClick={() => router.push("/login")}>Sign in</button>
              </div>
            )}
          </div>
        </header>

        {/* Mobile nav */}
        <div className="flex gap-1 overflow-x-auto border-b border-white/6 py-2 lg:hidden">
          <NavBtn label="Home" active={panel === "none"} onClick={() => setPanel("none")} />
          <NavBtn label="My Club" onClick={() => club ? router.push("/dashboard") : router.push(user ? "/servers" : "/login?next=/servers")} />
          <NavBtn label="Team" onClick={goTeamManagement} />
          <NavBtn label="Profile" active={panel === "profile"} onClick={() => setPanel("profile")} />
          <NavBtn label="Settings" active={panel === "settings"} onClick={() => setPanel("settings")} />
        </div>

        {message && (
          <div className="mt-5 flex items-start justify-between gap-4 border border-[#b8ff3c]/20 bg-[#b8ff3c]/6 px-4 py-3 text-sm text-[#dcead8]">
            <span>{message}</span>
            <button onClick={() => setMessage(null)} className="text-[#8fa39a] hover:text-white">✕</button>
          </div>
        )}

        {/* Main content */}
        <div className="grid flex-1 gap-8 py-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:py-10">
          {/* Left: hero */}
          <div className="flex flex-col justify-center">
            <p className="font-display mb-3 text-[13px] font-semibold tracking-[0.35em] text-[#b8ff3c] uppercase">
              {user ? "Manager Office" : "Football Management"}
            </p>
            <h1 className="font-display max-w-4xl text-5xl leading-[0.9] font-800 tracking-[0.02em] uppercase sm:text-7xl md:text-[5.5rem]">
              {user ? (
                <>
                  <span className="text-[#f2f7f4]">Welcome back,</span>
                  <br />
                  <span className="text-[#b8ff3c]">{name}</span>
                </>
              ) : (
                <>
                  <span className="text-[#f2f7f4]">Build your</span>
                  <br />
                  <span className="text-[#b8ff3c]">football legacy</span>
                </>
              )}
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-[#98a8a0]">
              {user && club
                ? `${club.name} is waiting. Set your tactics, shape your squad, and take control on matchday.`
                : user
                  ? "Your manager profile is ready. Choose a server, claim a club, and start building your legacy."
                  : "Take charge of a real club, build your squad, and make the tactical decisions that define your era."}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button className="btn-primary px-7 py-4 text-[15px]" onClick={goPlay}>
                {user?.club ? "Continue" : user ? "Choose your club" : "Play"}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="ml-1">
                  <path d="M5 12H19M19 12L13 6M19 12L13 18" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              </button>
              {!user && (
                <button className="btn-secondary px-6 py-4 text-[14px]" onClick={() => router.push("/login")}>
                  Sign in with Discord
                </button>
              )}
              {user && !club && (
                <button className="btn-secondary px-6 py-4 text-[14px]" onClick={() => router.push("/servers")}>
                  Browse servers
                </button>
              )}
            </div>

            {/* Quick access cards */}
            <div className="mt-10">
              <p className="font-display mb-4 text-[11px] tracking-[0.24em] text-[#8fa39a] uppercase">Quick access</p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <QuickCard
                  title="Team Management"
                  desc="Squad overview and club control"
                  onClick={goTeamManagement}
                  icon={<IconSquad />}
                />
                <QuickCard
                  title="Edit Lineup"
                  desc="Formation, tactics and starters"
                  onClick={goLineup}
                  icon={<IconTactics />}
                />
                <QuickCard
                  title="My Squad"
                  desc="View your full 25-man roster"
                  onClick={goSquad}
                  icon={<IconPlayers />}
                />
                <QuickCard
                  title="Club Information"
                  desc="Identity, server and club details"
                  onClick={() => { if (!user) { router.push("/login"); return; } if (!club) { setMessage("Join a club to view club information."); return; } setPanel("club"); }}
                  icon={<IconClub />}
                />
                <QuickCard
                  title="Settings"
                  desc="Preferences and game options"
                  onClick={() => setPanel("settings")}
                  icon={<IconSettings />}
                />
                <QuickCard
                  title={user ? "Profile" : "Sign in"}
                  desc={user ? "Manager account details" : "Access your manager career"}
                  onClick={() => user ? setPanel("profile") : router.push("/login")}
                  icon={<IconProfile />}
                />
              </div>
            </div>
          </div>

          {/* Right: club card */}
          <div className="flex flex-col gap-4">
            <div className="panel-strong relative overflow-hidden p-6 md:p-7">
              <div className="absolute top-0 right-0 h-40 w-40 translate-x-10 -translate-y-10 rounded-full bg-[#b8ff3c]/6 blur-2xl" />
              <div className="flex items-start justify-between gap-4">
                <p className="font-display text-[11px] font-semibold tracking-[0.28em] text-[#9ab09d] uppercase">Current club</p>
                {user && (
                  <span className="border border-white/10 bg-black/20 px-2.5 py-1 font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">
                    {club ? "Active" : "Unassigned"}
                  </span>
                )}
              </div>

              {loading ? (
                <p className="mt-6 text-[#9aaaa1]">Loading manager profile...</p>
              ) : !user ? (
                <div className="mt-6">
                  <p className="font-display text-3xl font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">No manager signed in</p>
                  <p className="mt-3 max-w-md text-sm leading-7 text-[#93a39a]">
                    Sign in with your email to claim a club, build your lineup, and save your progress.
                  </p>
                  <button className="btn-primary mt-5 px-5 py-3 text-[13px]" onClick={() => router.push("/login")}>
                    Sign in
                  </button>
                </div>
              ) : club ? (
                <div className="mt-5">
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
                    <div className="min-w-0">
                      <p className="font-display text-3xl font-800 tracking-[0.02em] text-[#f2f7f4] uppercase sm:text-4xl">{club.name}</p>
                      <p className="mt-1 text-sm text-[#9aaaa1]">
                        Server: <span className="text-[#d7e5dc]">{club.serverName}</span>
                      </p>
                      <p className="mt-1 text-sm text-[#93a39a]">
                        Manager: <span className="text-[#d7e5dc]">{name}</span>
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-5">
                    <MiniStat label="Server" value={club.serverName} />
                    <MiniStat label="Club code" value={club.abbreviation} />
                    <MiniStat label="Status" value="Active" accent />
                  </div>

                  <div className="mt-5 flex flex-wrap gap-3">
                    <button className="btn-primary px-5 py-3 text-[12px]" onClick={() => router.push("/dashboard")}>Open club</button>
                    <button className="btn-secondary px-5 py-3 text-[12px]" onClick={() => router.push("/dashboard/lineup")}>Edit lineup</button>
                  </div>
                </div>
              ) : (
                <div className="mt-6 border border-dashed border-white/15 bg-black/15 px-5 py-6">
                  <p className="font-display text-lg font-700 tracking-[0.04em] text-[#f2f7f4] uppercase">No club assigned</p>
                  <p className="mt-2 text-sm leading-6 text-[#93a39a]">
                    You&apos;re signed in as <span className="text-[#eef5f1]">{name}</span>. Choose a server and claim a club to begin.
                  </p>
                  <button className="btn-primary mt-4 px-5 py-3 text-[13px]" onClick={() => router.push("/servers")}>
                    Find a club
                  </button>
                </div>
              )}
            </div>

            <div className="panel p-6">
              <p className="font-display text-[11px] tracking-[0.22em] text-[#8fa39a] uppercase">Career snapshot</p>
              <div className="mt-4 space-y-4">
                <SnapshotRow label="Manager" value={user ? name : "—"} />
                <SnapshotRow label="Email" value={user?.email || "—"} />
                <SnapshotRow label="Club" value={club?.name || "No club"} />
                <SnapshotRow label="Server" value={club?.serverName || "—"} />
              </div>
            </div>
          </div>
        </div>

        <footer className="border-t border-white/8 py-5 text-[11px] tracking-[0.1em] text-[#6e7d76] uppercase">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Pitch Dominion © 2026</span>
            <span>Football management simulation</span>
          </div>
        </footer>
      </div>

      {/* Profile panel */}
      {panel === "profile" && (
        <Overlay title="Manager profile" onClose={() => setPanel("none")}>
          {user ? (
            <div className="space-y-5">
              <div className="flex items-center gap-4 border border-white/10 bg-black/20 p-4">
                <div className="flex h-14 w-14 items-center justify-center border border-[#b8ff3c]/25 bg-[#b8ff3c]/10 font-display text-xl font-800 text-[#b8ff3c]">
                  {name.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <p className="font-display text-2xl font-800 uppercase text-[#f2f7f4]">{name}</p>
                  <p className="text-sm text-[#93a39a]">{user.email}</p>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <InfoBlock label="Manager name" value={name} />
                <InfoBlock label="Email" value={user.email || "—"} />
                <InfoBlock label="Club" value={club?.name || "No club"} />
                <InfoBlock label="Server" value={club?.serverName || "—"} />
              </div>
              <p className="text-xs leading-6 text-[#7f8f87]">
                Account access is secured by email verification. Your club, squad, and lineup are saved to your manager profile.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setPanel("none")}>Close</button>
                <button className="btn-danger px-5 py-3 text-[13px]" onClick={handleLogout} disabled={busyLogout}>
                  {busyLogout ? "Signing out..." : "Sign out"}
                </button>
              </div>
            </div>
          ) : (
            <div>
              <p className="text-sm leading-7 text-[#a8b7af]">You are not signed in. Sign in with Discord to create or continue your manager career.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/login")}>Sign in</button>
                <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setPanel("none")}>Close</button>
              </div>
            </div>
          )}
        </Overlay>
      )}

      {/* Settings panel */}
      {panel === "settings" && (
        <Overlay title="Settings" onClose={() => setPanel("none")}>
          <div className="space-y-5">
            <SettingRow
              label="Confirm before resigning"
              description="Show a confirmation prompt when leaving a club."
              checked={confirmResignSetting}
              onChange={setConfirmResignSetting}
            />
            <SettingRow
              label="Compact interface"
              description="Use tighter spacing on some screens (preference saved on this device)."
              checked={compactMode}
              onChange={setCompactMode}
            />
            <div className="border border-white/10 bg-black/20 p-4">
              <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Account</p>
              <p className="mt-2 text-sm text-[#cddad3]">
                {user ? `Signed in as ${name} (${user.email}).` : "Not signed in."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button className="btn-primary px-5 py-3 text-[13px]" onClick={saveSettings}>Save settings</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setPanel("none")}>Cancel</button>
            </div>
          </div>
        </Overlay>
      )}

      {/* Club info panel */}
      {panel === "club" && club && (
        <Overlay title="Club information" onClose={() => setPanel("none")}>
          <div className="space-y-5">
            <div className="flex items-center gap-4 border border-white/10 bg-black/20 p-4">
              <ClubBadge
                abbreviation={club.abbreviation}
                primaryColor={club.primaryColor}
                secondaryColor={club.secondaryColor}
                accentColor={club.accentColor}
                shape={club.badgeShape}
                size="lg"
              />
              <div>
                <p className="font-display text-3xl font-800 uppercase text-[#f2f7f4]">{club.name}</p>
                <p className="text-sm text-[#93a39a]">{club.serverName}</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <InfoBlock label="Club name" value={club.name} />
              <InfoBlock label="Abbreviation" value={club.abbreviation} />
              <InfoBlock label="Server" value={club.serverName} />
              <InfoBlock label="Manager" value={name} />
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard")}>Open dashboard</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setPanel("none")}>Close</button>
            </div>
          </div>
        </Overlay>
      )}
    </main>
  );
}

function NavBtn({ label, active, onClick }: { label: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-2 font-display text-[12px] font-700 tracking-[0.12em] uppercase transition-colors ${
        active ? "text-[#b8ff3c]" : "text-[#9aaaa1] hover:text-[#f2f7f4]"
      }`}
    >
      {label}
    </button>
  );
}

function QuickCard({ title, desc, onClick, icon }: { title: string; desc: string; onClick: () => void; icon: React.ReactNode }) {
  return (
    <button onClick={onClick} className="panel group flex items-start gap-4 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#b8ff3c]/25 hover:bg-[#15201b]">
      <div className="flex h-10 w-10 flex-none items-center justify-center border border-white/10 bg-white/[0.03] text-[#b8ff3c] group-hover:border-[#b8ff3c]/25">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="font-display text-base font-800 uppercase tracking-[0.03em] text-[#f2f7f4]">{title}</p>
        <p className="mt-1 text-[12px] leading-5 text-[#8fa39a]">{desc}</p>
      </div>
    </button>
  );
}

function MiniStat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <p className="font-display text-[10px] tracking-[0.16em] text-[#7f8f87] uppercase">{label}</p>
      <p className={`font-display mt-1 text-lg font-800 uppercase ${accent ? "text-[#b8ff3c]" : "text-[#eef5f1]"}`}>{value}</p>
    </div>
  );
}

function SnapshotRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-white/6 pb-3 last:border-0 last:pb-0">
      <span className="text-sm text-[#8fa39a]">{label}</span>
      <span className="text-sm font-medium text-[#eef5f1]">{value}</span>
    </div>
  );
}

function InfoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-white/10 bg-black/20 p-4">
      <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">{label}</p>
      <p className="mt-2 text-sm text-[#eef5f1]">{value}</p>
    </div>
  );
}

function SettingRow({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 border border-white/10 bg-black/20 p-4">
      <div>
        <p className="font-medium text-[#eef5f1]">{label}</p>
        <p className="mt-1 text-sm leading-6 text-[#93a39a]">{description}</p>
      </div>
      <span className="relative mt-1 inline-flex h-6 w-11 flex-none items-center">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-6 w-11 rounded-full bg-white/15 transition peer-checked:bg-[#7fbf2a]" />
        <span className="absolute left-1 h-4 w-4 rounded-full bg-white transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}

function Overlay({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="panel w-full max-w-2xl p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
        <div className="mb-6 flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#b8ff3c] uppercase">Pitch Dominion</p>
            <h2 className="font-display mt-2 text-3xl font-800 uppercase text-[#f2f7f4]">{title}</h2>
          </div>
          <button onClick={onClose} className="border border-white/10 px-3 py-2 text-sm text-[#9aaaa1] hover:text-white">Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function IconSquad() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20c0-2.8 2.2-5 5-5s5 2.2 5 5M11 20c0-2.8 2.2-5 5-5s5 2.2 5 5" stroke="currentColor" strokeWidth="1.5"/></svg>);
}
function IconTactics() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3" stroke="currentColor" strokeWidth="1.5"/></svg>);
}
function IconPlayers() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 7h10M7 12h10M7 17h6" stroke="currentColor" strokeWidth="1.5"/><rect x="3" y="4" width="18" height="16" rx="1" stroke="currentColor" strokeWidth="1.5"/></svg>);
}
function IconClub() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 20 7v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-4Z" stroke="currentColor" strokeWidth="1.5"/></svg>);
}
function IconSettings() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" stroke="currentColor" strokeWidth="1.5"/><path d="M4 12h2M18 12h2M12 4v2M12 18v2" stroke="currentColor" strokeWidth="1.5"/></svg>);
}
function IconProfile() {
  return (<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9c0-4 3-6 7-6s7 2 7 6" stroke="currentColor" strokeWidth="1.5"/></svg>);
}
