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
  username: string;
  createdAt: string;
  club: ClubInfo | null;
};

type MeResponse = { user: UserInfo | null };

export default function MenuPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [panel, setPanel] = useState<"none" | "profile" | "settings">("none");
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
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data: MeResponse = await res.json();
        if (mounted) setUser(data.user);
      } catch {
        if (mounted) setUser(null);
      } finally {
        if (mounted) setLoading(false);
      }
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
      return;
    }
    router.push("/dashboard");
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
      setMessage("You have been logged out.");
      router.refresh();
    } catch {
      setMessage("Network error while logging out.");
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

  return (
    <main className="page-shell relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_700px_420px_at_15%_10%,rgba(184,255,60,0.10),transparent_60%),radial-gradient(ellipse_600px_500px_at_85%_80%,rgba(31,122,69,0.16),transparent_65%)]" />
      <div className="relative mx-auto flex min-h-[calc(100vh-64px)] max-w-7xl flex-col">
        {/* Header */}
        <header className="flex items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 items-center justify-center border border-[#b8ff3c]/35 bg-[#b8ff3c]/10">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#B8FF3C" strokeWidth="1.4" />
                <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#B8FF3C" strokeWidth="1.1" />
              </svg>
            </div>
            <div>
              <p className="font-display text-[11px] font-semibold tracking-[0.3em] text-[#b8ff3c] uppercase">Football Management</p>
              <p className="font-display text-2xl font-800 tracking-[0.04em] text-[#f2f7f4] uppercase">Pitch Dominion</p>
            </div>
          </div>
          <div className="flex items-center gap-3 text-right">
            {loading ? (
              <span className="text-sm text-[#8fa39a]">Loading...</span>
            ) : user ? (
              <div className="flex items-center gap-3">
                <div className="hidden sm:block">
                  <p className="font-display text-sm font-700 tracking-[0.08em] text-[#f2f7f4] uppercase">{user.username}</p>
                  <p className="text-[11px] tracking-[0.08em] text-[#8fa39a] uppercase">{club ? club.name : "No club"}</p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-sm border border-white/15 bg-white/5 font-display text-sm font-700 text-[#b8ff3c]">
                  {user.username.slice(0, 2).toUpperCase()}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button className="btn-secondary px-4 py-2 text-[13px]" onClick={() => router.push("/login")}>Sign in</button>
                <button className="btn-primary px-4 py-2 text-[13px]" onClick={() => router.push("/register")}>Create account</button>
              </div>
            )}
          </div>
        </header>

        <div className="grid flex-1 gap-8 py-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:py-10">
          {/* Left: menu */}
          <div className="flex flex-col justify-center">
            <p className="font-display mb-3 text-[13px] font-semibold tracking-[0.35em] text-[#b8ff3c] uppercase">Main Menu</p>
            <h1 className="font-display max-w-3xl text-5xl leading-[0.9] font-800 tracking-[0.02em] uppercase sm:text-7xl md:text-[5.5rem]">
              <span className="text-[#f2f7f4]">Build your</span>
              <br />
              <span className="text-[#b8ff3c]">football legacy</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-[#98a8a0]">
              Manage your club, shape your squad, and set the tactics that define your team.
            </p>

            {message && (
              <div className="mt-6 max-w-xl border border-[#b8ff3c]/20 bg-[#b8ff3c]/6 px-4 py-3 text-sm text-[#dcead8]">
                {message}
              </div>
            )}

            <nav className="mt-10 flex max-w-xl flex-col gap-3" aria-label="Main menu">
              <MenuButton
                index="01"
                title="Play"
                subtitle={user?.club ? `Continue with ${user.club.name}` : "Choose a server and claim your club"}
                onClick={goPlay}
                accent
              />
              <MenuButton
                index="02"
                title="Team Management"
                subtitle={club ? "Squad, tactics, and lineup" : "Join a club to unlock"}
                onClick={goTeamManagement}
                disabled={!club}
              />
              <MenuButton
                index="03"
                title="Account / Profile"
                subtitle={user ? `Signed in as ${user.username}` : "Sign in or create an account"}
                onClick={() => setPanel("profile")}
              />
              <MenuButton
                index="04"
                title="Settings"
                subtitle="Game preferences"
                onClick={() => setPanel("settings")}
              />
              <MenuButton
                index="05"
                title="Logout"
                subtitle={user ? "End your current session" : "No active session"}
                onClick={handleLogout}
                disabled={!user || busyLogout}
                danger
              />
            </nav>
          </div>

          {/* Right: club/status card */}
          <div className="flex flex-col gap-4">
            <div className="panel-strong relative overflow-hidden p-6 md:p-7">
              <div className="absolute top-0 right-0 h-40 w-40 translate-x-10 -translate-y-10 rounded-full bg-[#b8ff3c]/6 blur-2xl" />
              <p className="font-display text-[11px] font-semibold tracking-[0.28em] text-[#9ab09d] uppercase">Manager Status</p>
              {loading ? (
                <p className="mt-6 text-[#9aaaa1]">Loading manager profile...</p>
              ) : user ? (
                <div className="mt-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-display text-4xl font-800 tracking-[0.02em] text-[#f2f7f4] uppercase">{user.username}</p>
                      <p className="mt-1 text-sm text-[#93a39a]">Manager ID: {user.id.slice(0, 8).toUpperCase()}</p>
                    </div>
                    <div className="border border-white/10 bg-black/20 px-3 py-2 text-right">
                      <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Status</p>
                      <p className="font-display text-sm font-700 tracking-[0.08em] text-[#b8ff3c] uppercase">Active</p>
                    </div>
                  </div>

                  <div className="mt-6 border-t border-white/10 pt-5">
                    {club ? (
                      <div className="flex items-center gap-4">
                        <ClubBadge
                          abbreviation={club.abbreviation}
                          primaryColor={club.primaryColor}
                          secondaryColor={club.secondaryColor}
                          accentColor={club.accentColor}
                          shape={club.badgeShape}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <p className="font-display text-[11px] tracking-[0.24em] text-[#8fa39a] uppercase">Current Club</p>
                          <p className="font-display mt-1 text-2xl font-800 tracking-[0.02em] text-[#f2f7f4] uppercase">{club.name}</p>
                          <p className="mt-1 text-sm text-[#9aaaa1]">Server: <span className="text-[#d7e5dc]">{club.serverName}</span></p>
                        </div>
                      </div>
                    ) : (
                      <div className="border border-dashed border-white/15 bg-black/15 px-5 py-6">
                        <p className="font-display text-lg font-700 tracking-[0.04em] text-[#f2f7f4] uppercase">No club assigned</p>
                        <p className="mt-2 text-sm leading-6 text-[#93a39a]">
                          You&apos;re signed in, but you haven&apos;t claimed a club yet. Press Play to choose a server and join a team.
                        </p>
                        <button className="btn-primary mt-4 px-5 py-3 text-[13px]" onClick={() => router.push("/servers")}>
                          Find a club
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="mt-5">
                  <p className="font-display text-3xl font-800 tracking-[0.02em] text-[#f2f7f4] uppercase">No manager signed in</p>
                  <p className="mt-3 max-w-md text-sm leading-6 text-[#93a39a]">
                    Create an account or sign in to claim a club, manage your squad, and save your tactics.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-3">
                    <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/register")}>Create account</button>
                    <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/login")}>Sign in</button>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="panel p-5">
                <p className="font-display text-[10px] tracking-[0.22em] text-[#8fa39a] uppercase">Game World</p>
                <p className="font-display mt-2 text-3xl font-800 text-[#f2f7f4]">30</p>
                <p className="mt-1 text-sm text-[#93a39a]">Live servers</p>
              </div>
              <div className="panel p-5">
                <p className="font-display text-[10px] tracking-[0.22em] text-[#8fa39a] uppercase">Per Server</p>
                <p className="font-display mt-2 text-3xl font-800 text-[#f2f7f4]">10</p>
                <p className="mt-1 text-sm text-[#93a39a]">Clubs available</p>
              </div>
            </div>
          </div>
        </div>

        <footer className="border-t border-white/10 pt-4 text-[10px] tracking-[0.18em] text-[#6e7f77] uppercase">
          <div className="flex items-center justify-between gap-4">
            <span>Pitch Dominion / Phase 1</span>
            <span>{user ? "Session active" : "Guest mode"}</span>
          </div>
        </footer>
      </div>

      {/* Profile panel */}
      {panel === "profile" && (
        <div className="modal-backdrop" onClick={() => setPanel("none")}>
          <div className="panel w-full max-w-lg p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-display text-[11px] tracking-[0.26em] text-[#b8ff3c] uppercase">Account / Profile</p>
                <h2 className="font-display mt-2 text-3xl font-800 uppercase text-[#f2f7f4]">Manager profile</h2>
              </div>
              <button className="text-[#8fa39a] hover:text-white" onClick={() => setPanel("none")} aria-label="Close">✕</button>
            </div>
            {user ? (
              <div className="mt-6 space-y-4">
                <InfoRow label="Username" value={user.username} />
                <InfoRow label="Manager ID" value={user.id} mono />
                <InfoRow label="Account created" value={new Date(user.createdAt).toLocaleString()} />
                <InfoRow label="Club" value={user.club ? user.club.name : "No club claimed"} />
                <InfoRow label="Server" value={user.club ? user.club.serverName : "—"} />
                <div className="mt-6 flex flex-wrap gap-3 border-t border-white/10 pt-5">
                  {!user.club ? (
                    <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => { setPanel("none"); router.push("/servers"); }}>Join a club</button>
                  ) : (
                    <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => { setPanel("none"); router.push("/dashboard"); }}>Go to dashboard</button>
                  )}
                  <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setPanel("none")}>Close</button>
                </div>
              </div>
            ) : (
              <div className="mt-6">
                <p className="text-sm leading-6 text-[#98a8a0]">You are not signed in. Sign in to view your manager profile and club ownership.</p>
                <div className="mt-5 flex gap-3">
                  <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => router.push("/login")}>Sign in</button>
                  <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/register")}>Create account</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Settings panel */}
      {panel === "settings" && (
        <div className="modal-backdrop" onClick={() => setPanel("none")}>
          <div className="panel w-full max-w-lg p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-display text-[11px] tracking-[0.26em] text-[#b8ff3c] uppercase">Settings</p>
                <h2 className="font-display mt-2 text-3xl font-800 uppercase text-[#f2f7f4]">Preferences</h2>
              </div>
              <button className="text-[#8fa39a] hover:text-white" onClick={() => setPanel("none")} aria-label="Close">✕</button>
            </div>
            <div className="mt-6 space-y-5">
              <label className="flex cursor-pointer items-start justify-between gap-4 border border-white/8 bg-black/15 p-4">
                <div>
                  <p className="font-display text-base font-700 uppercase tracking-[0.04em] text-[#f2f7f4]">Confirm before resigning</p>
                  <p className="mt-1 text-sm leading-6 text-[#93a39a]">Show a confirmation warning before you leave your current club.</p>
                </div>
                <input
                  type="checkbox"
                  checked={confirmResignSetting}
                  onChange={(e) => setConfirmResignSetting(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-[#b8ff3c]"
                />
              </label>
              <label className="flex cursor-pointer items-start justify-between gap-4 border border-white/8 bg-black/15 p-4">
                <div>
                  <p className="font-display text-base font-700 uppercase tracking-[0.04em] text-[#f2f7f4]">Compact interface mode</p>
                  <p className="mt-1 text-sm leading-6 text-[#93a39a]">Reduce spacing on dense screens like the tactical board. (Saved for this browser.)</p>
                </div>
                <input
                  type="checkbox"
                  checked={compactMode}
                  onChange={(e) => setCompactMode(e.target.checked)}
                  className="mt-1 h-5 w-5 accent-[#b8ff3c]"
                />
              </label>
              <div className="border border-white/8 bg-black/15 p-4">
                <p className="font-display text-base font-700 uppercase tracking-[0.04em] text-[#f2f7f4]">Session</p>
                <p className="mt-1 text-sm leading-6 text-[#93a39a]">
                  {user ? `Signed in as ${user.username}. Your session is stored securely and can be ended with Logout.` : "No active session."}
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap gap-3 border-t border-white/10 pt-5">
              <button className="btn-primary px-5 py-3 text-[13px]" onClick={saveSettings}>Save settings</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setPanel("none")}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function MenuButton({
  index,
  title,
  subtitle,
  onClick,
  accent,
  disabled,
  danger,
}: {
  index: string;
  title: string;
  subtitle: string;
  onClick: () => void;
  accent?: boolean;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={[
        "group flex w-full items-center gap-4 border px-5 py-4 text-left transition-all duration-150",
        accent
          ? "border-[#b8ff3c]/35 bg-[#b8ff3c]/10 hover:bg-[#b8ff3c]/14 hover:border-[#b8ff3c]/55"
          : "border-white/10 bg-white/[0.02] hover:bg-white/[0.05] hover:border-white/22",
        danger ? "hover:border-[#ff6a5f]/30 hover:bg-[#ff6a5f]/[0.05]" : "",
        disabled ? "opacity-45 cursor-not-allowed hover:bg-white/[0.02] hover:border-white/10" : "",
      ].join(" ")}
    >
      <span className={`font-display w-8 text-sm font-700 tracking-[0.1em] ${accent ? "text-[#b8ff3c]" : "text-[#7f9088]"}`}>
        {index}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`font-display block text-xl font-700 tracking-[0.05em] uppercase ${danger ? "text-[#f2d6d4]" : "text-[#f2f7f4]"}`}>
          {title}
        </span>
        <span className="mt-0.5 block text-sm text-[#93a39a]">{subtitle}</span>
      </span>
      <span className={`font-display text-lg transition-transform duration-150 group-hover:translate-x-1 ${accent ? "text-[#b8ff3c]" : "text-[#6f8078]"}`}>
        →
      </span>
    </button>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-3">
      <span className="text-[11px] font-semibold tracking-[0.14em] text-[#8fa39a] uppercase">{label}</span>
      <span className={`text-right text-sm text-[#eef5f1] ${mono ? "font-mono text-[12px] break-all text-[#c9d7d0]" : ""}`}>{value}</span>
    </div>
  );
}
