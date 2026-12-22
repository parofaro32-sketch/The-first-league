"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";

type Me = {
  id: string;
  email?: string | null;
  managerName?: string | null;
  username?: string | null;
  club?: {
    name: string;
    serverName: string;
    role: string;
  } | null;
};

export default function SettingsPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        const user = json.user || null;
        if (user) {
          setMe(user);
          try { localStorage.setItem("pd_profile_backup_v1", JSON.stringify({ managerName: user.managerName, username: user.username, email: user.email, club: user.club || null, savedAt: Date.now() })); } catch {}
        } else {
          try {
            const raw = localStorage.getItem("pd_profile_backup_v1");
            if (raw) { const p = JSON.parse(raw); if (p && (p.managerName || p.username)) setMe({ id: "local", ...p }); }
          } catch {}
        }
      } catch {
        try {
          const raw = localStorage.getItem("pd_profile_backup_v1");
          if (raw) { const p = JSON.parse(raw); if (p && (p.managerName || p.username)) setMe({ id: "local", ...p }); }
        } catch {}
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function signOut() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("Failed to sign out.");
      router.push("/");
      router.refresh();
    } catch (e: any) {
      setNotice(e.message || "Failed to sign out.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell active="settings">
      <div className="mx-auto max-w-[1100px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Account</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Settings</h1>
              <p className="page-sub mt-4 max-w-2xl">
                Manage your session and review your club connection. Club ownership and progress are saved to your account.
              </p>
            </div>
          </div>
        </div>

        {notice && <div className="mt-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{notice}</div>}

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="panel rounded-2xl p-6">
            <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Manager profile</p>
            {loading ? <p className="mt-4 text-[#98a6b3]">Loading...</p> : (
              <div className="mt-4 space-y-4">
                <div>
                  <p className="label">Manager name</p>
                  <p className="text-[#f3f6f8]">{me?.managerName || me?.username || "—"}</p>
                </div>
                <div>
                  <p className="label">Username</p>
                  <p className="text-[#f3f6f8]">{me?.username || "—"}</p>
                </div>
                <div>
                  <p className="label">Email</p>
                  <p className="text-[#f3f6f8]">{me?.email || "—"}</p>
                </div>
              </div>
            )}
          </section>

          <section className="panel rounded-2xl p-6">
            <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Club connection</p>
            {loading ? <p className="mt-4 text-[#98a6b3]">Loading...</p> : (
              <div className="mt-4 space-y-4">
                <div>
                  <p className="label">Club</p>
                  <p className="text-[#f3f6f8]">{me?.club?.name || "No club selected"}</p>
                </div>
                <div>
                  <p className="label">Server</p>
                  <p className="text-[#f3f6f8]">{me?.club?.serverName || "—"}</p>
                </div>
                <div>
                  <p className="label">Role</p>
                  <p className="text-[#f3f6f8]">{me?.club?.role || "—"}</p>
                </div>
                <p className="text-[12px] leading-6 text-[#8d99a6]">
                  Signing out does not delete your club ownership or progress. You can sign back in with the same Discord account.
                </p>
              </div>
            )}
          </section>
        </div>

        <section className="mt-6 panel rounded-2xl p-6">
          <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Session</p>
          <p className="mt-3 text-sm leading-7 text-[#98a6b3]">Sign out of this device. Your account, club, squad, budget, and history remain saved.</p>
          <div className="mt-5">
            <button className="btn-danger px-5 py-3 text-[13px]" disabled={busy} onClick={signOut}>
              {busy ? "Signing out..." : "Sign out"}
            </button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
