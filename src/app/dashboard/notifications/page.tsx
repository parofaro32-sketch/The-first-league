"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Notification = {
  id: string;
  type: string;
  title: string;
  message: string;
  data: any;
  read: boolean;
  createdAt: string;
};

export default function NotificationsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (attempt = 0): Promise<void> => {
    if (attempt === 0) setError(null);
    try {
      const res = await fetch("/api/notifications?limit=100", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes ? await meRes.json().catch(() => null) : null;
          if (meRes && meRes.ok && !meJson?.user) {
            throw new Error("Your session is not active. Please sign in again.");
          }
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
            return load(attempt + 1);
          }
          throw new Error("Could not confirm your session. Please retry.");
        }
        if (res.status >= 500 && attempt < 3) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          return load(attempt + 1);
        }
        throw new Error(json.error || "Failed to load notifications.");
      }
      setItems(json.notifications || []);
      setUnreadCount(Number(json.unreadCount || 0));
    } catch (e) {
      if (attempt < 3 && !(e instanceof Error && e.message.includes("not active"))) {
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        return load(attempt + 1);
      }
      setError(e instanceof Error ? e.message : "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Light polling for "real-time" feel
  useEffect(() => {
    const t = setInterval(() => { load(); }, 15000);
    return () => clearInterval(t);
  }, [load]);

  async function markRead(id: string) {
    setBusy(id);
    try {
      await fetch("/api/notifications/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      setItems((prev) => prev.map((n) => n.id === id ? { ...n, read: true } : n));
      setUnreadCount((c) => Math.max(0, c - 1));
    } finally {
      setBusy(null);
    }
  }

  async function markAllRead() {
    setBusy("all");
    try {
      await fetch("/api/notifications/read-all", { method: "POST" });
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
    } finally {
      setBusy(null);
    }
  }

  function actionFor(n: Notification): { label: string; href: string } | null {
    const t = n.type;
    if (t === "OFFER_RECEIVED" || t === "OFFER_WITHDRAWN") return { label: "View offers", href: "/dashboard/transfers" };
    if (t === "OFFER_ACCEPTED" || t === "OFFER_REJECTED" || t === "CONTRACT_REJECTED" || t === "OFFER_CANCELLED") return { label: "View my offers", href: "/dashboard/transfers" };
    if (t === "TRANSFER_COMPLETED" || t === "PLAYER_SOLD") return { label: "View transfers", href: "/dashboard/transfers" };
    if (t === "LISTED") return { label: "Open market", href: "/dashboard/transfers" };
    return { label: "Open transfers", href: "/dashboard/transfers" };
  }

  if (loading) {
    return <main className="page-shell min-h-screen flex items-center justify-center"><p className="text-[#98a8a0]">Loading notifications...</p></main>;
  }

  return (
    <main className="min-h-screen bg-[#070b09] text-[#eef5f1]">
      <div className="border-b border-white/10 bg-[#0b1110]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-5 py-4 md:px-8">
          <div className="flex items-center gap-4">
            <button onClick={() => router.push("/dashboard")} className="font-display text-[12px] font-semibold tracking-[0.18em] text-[#8fa39a] uppercase hover:text-white">← Dashboard</button>
            <div className="hidden h-5 w-px bg-white/10 md:block" />
            <p className="font-display hidden text-sm font-800 tracking-[0.06em] text-[#f2f7f4] uppercase sm:block">Notifications</p>
          </div>
          <div className="flex items-center gap-3">
            {unreadCount > 0 && <span className="font-display text-[11px] tracking-[0.14em] text-[#b8ff3c] uppercase">{unreadCount} unread</span>}
            <button className="btn-secondary px-4 py-2 text-[12px]" onClick={markAllRead} disabled={busy === "all" || unreadCount === 0}>
              {busy === "all" ? "Marking..." : "Mark all read"}
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1100px] px-5 py-6 md:px-8">
        <div className="border-b border-white/10 pb-6">
          <p className="font-display text-[11px] tracking-[0.28em] text-[#b8ff3c] uppercase">Inbox</p>
          <h1 className="font-display mt-2 text-5xl font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">Notifications</h1>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-[#98a8a0]">
            Transfer offers, contract decisions and club updates. Notifications stay here after you log out.
          </p>
        </div>

        {error && (
          <div className="mt-5 border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 px-4 py-3 text-sm text-[#ffb0aa] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
            <div className="flex gap-2">
              <button className="btn-secondary px-3 py-2 text-[11px]" onClick={() => { setLoading(true); void load(0); }}>Retry</button>
              {error.toLowerCase().includes("sign in") && <button className="btn-primary px-3 py-2 text-[11px]" onClick={() => router.push("/login?next=/dashboard/notifications")}>Sign in</button>}
            </div>
          </div>
        )}

        <div className="mt-6 space-y-3">
          {items.length === 0 ? (
            <div className="panel p-8 text-center text-[#98a8a0]">No notifications yet.</div>
          ) : items.map((n) => {
            const action = actionFor(n);
            return (
              <div key={n.id} className={`panel p-5 ${n.read ? "opacity-75" : "border-[#b8ff3c]/15"}`}>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.read && <span className="inline-block h-2 w-2 rounded-full bg-[#b8ff3c]" aria-label="Unread" />}
                      <p className="font-display text-lg font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">{n.title}</p>
                      <span className="border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] font-700 tracking-[0.1em] text-[#9aaaa1] uppercase">{n.type.replace(/_/g, " ")}</span>
                    </div>
                    <p className="mt-2 text-sm leading-7 text-[#c9d6cf]">{n.message}</p>
                    <p className="mt-2 text-[11px] tracking-[0.08em] text-[#7f8f87] uppercase">{new Date(n.createdAt).toLocaleString()}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:flex-none">
                    {action && <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => { if (!n.read) markRead(n.id); router.push(action.href); }}>{action.label}</button>}
                    {!n.read && <button className="btn-secondary px-4 py-2 text-[12px]" disabled={busy === n.id} onClick={() => markRead(n.id)}>{busy === n.id ? "..." : "Mark read"}</button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
