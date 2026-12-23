"use client";

import { useEffect, useRef, useState } from "react";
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
  const [backupNotice, setBackupNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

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

  async function downloadBackup() {
    setBackupBusy("download");
    setBackupNotice(null);
    try {
      const mod = await import("@/lib/client-recovery");
      const snapshot = await mod.fetchAndStoreStateBackup();
      if (!snapshot) throw new Error("Could not create backup. Make sure you are logged in and own a club.");
      const blob = new Blob([JSON.stringify({ v: 1, exportedAt: new Date().toISOString(), snapshot }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pitch-dominion-backup-${Date.now()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupNotice({ type: "ok", text: "Backup downloaded. Keep this file safe - it can restore your lineup, tactics, kit, and accepted free-agent signings after a reset." });
    } catch (e: any) {
      setBackupNotice({ type: "err", text: e.message || "Failed to download backup." });
    } finally {
      setBackupBusy(null);
    }
  }

  async function saveSnapshotNow() {
    setBackupBusy("save");
    setBackupNotice(null);
    try {
      const mod = await import("@/lib/client-recovery");
      const snapshot = await mod.fetchAndStoreStateBackup();
      if (!snapshot) throw new Error("Could not save snapshot.");
      setBackupNotice({ type: "ok", text: "Local backup snapshot saved in this browser." });
    } catch (e: any) {
      setBackupNotice({ type: "err", text: e.message || "Failed to save snapshot." });
    } finally {
      setBackupBusy(null);
    }
  }

  async function restoreNow() {
    setBackupBusy("restore");
    setBackupNotice(null);
    try {
      const mod = await import("@/lib/client-recovery");
      const r = await mod.restoreStateVaultToServer();
      if (!r.ok) throw new Error("No local backup snapshot found (or restore failed). Download a backup first or play while logged in so one can be captured.");
      setBackupNotice({ type: "ok", text: "Restore attempted from local browser backup (lineup/tactics/kit/free-agent signings). Reload pages to confirm." });
    } catch (e: any) {
      setBackupNotice({ type: "err", text: e.message || "Failed to restore." });
    } finally {
      setBackupBusy(null);
    }
  }

  async function importBackupFile(file: File) {
    setBackupBusy("import");
    setBackupNotice(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const snapshot = parsed?.snapshot ?? parsed;
      if (!snapshot || typeof snapshot !== "object") throw new Error("Invalid backup file.");
      const mod = await import("@/lib/client-recovery");
      mod.saveStateVault(snapshot);
      // Also restore to server immediately.
      const res = await fetch("/api/state/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot }),
      });
      const json = await res.json().catch(() => ({}));
      // Reconcile free agents too.
      try { await mod.reconcileFreeAgentBackups(); } catch {}
      if (!res.ok) throw new Error(json.error || "Restore request failed.");
      setBackupNotice({ type: "ok", text: "Backup imported and restore attempted (lineup/tactics/kit + free-agent replay)." });
    } catch (e: any) {
      setBackupNotice({ type: "err", text: e.message || "Failed to import backup." });
    } finally {
      setBackupBusy(null);
      if (fileRef.current) fileRef.current.value = "";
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
          <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Data backup (no-DB protection)</p>
          <p className="mt-3 text-sm leading-7 text-[#98a6b3]">
            The game auto-saves a local recovery snapshot in this browser and auto-restores lineup, tactics, kit selection, and accepted free-agent signings after temporary resets. You can also download/import a backup file manually.
          </p>
          {backupNotice && (
            <div className={`mt-4 rounded-lg border px-4 py-3 text-sm ${backupNotice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"}`}>
              {backupNotice.text}
            </div>
          )}
          <div className="mt-5 flex flex-wrap gap-3">
            <button className="btn-primary px-5 py-3 text-[13px]" disabled={backupBusy !== null} onClick={downloadBackup}>
              {backupBusy === "download" ? "Preparing..." : "Download backup"}
            </button>
            <button className="btn-secondary px-5 py-3 text-[13px]" disabled={backupBusy !== null} onClick={saveSnapshotNow}>
              {backupBusy === "save" ? "Saving..." : "Save snapshot now"}
            </button>
            <button className="btn-secondary px-5 py-3 text-[13px]" disabled={backupBusy !== null} onClick={restoreNow}>
              {backupBusy === "restore" ? "Restoring..." : "Restore local backup"}
            </button>
            <label className="btn-secondary px-5 py-3 text-[13px] cursor-pointer">
              {backupBusy === "import" ? "Importing..." : "Import backup file"}
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                disabled={backupBusy !== null}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importBackupFile(f);
                }}
              />
            </label>
          </div>
          <p className="mt-4 text-[12px] leading-6 text-[#7f8c98]">
            Note: without a persistent Postgres <code>DATABASE_URL</code> on Vercel, server storage can reset on cold starts/redeploys. This backup system auto-restores your personal club state in the same browser and gives you a portable backup file.
          </p>
        </section>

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
