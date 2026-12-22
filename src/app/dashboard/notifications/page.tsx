"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";

type Notification = {
  id: string;
  type: string;
  title: string;
  message: string;
  data: any;
  read: boolean;
  createdAt: string;
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function typeLabel(type: string) {
  return type.replace(/_/g, " ");
}
function typeIcon(type: string) {
  const t = type.toLowerCase();
  if (t.includes("transfer") || t.includes("offer")) return "⇄";
  if (t.includes("contract") || t.includes("sign")) return "✎";
  if (t.includes("scout")) return "⌕";
  if (t.includes("chat") || t.includes("message")) return "◬";
  if (t.includes("match") || t.includes("league")) return "◈";
  return "●";
}

export default function NotificationsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/notifications?limit=100", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB" || json.error === "Unauthorized") {
          // still allow viewing? notifications are user-scoped; but API requires auth
        }
        if (res.status === 401) { router.push("/login?next=/dashboard/notifications"); return; }
        throw new Error(json.error || "Failed to load notifications.");
      }
      setItems(json.notifications || []);
      setUnreadCount(Number(json.unreadCount || 0));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  async function markRead(id: string) {
    await fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
    setItems((prev) => prev.map((n) => n.id === id ? { ...n, read: true } : n));
    setUnreadCount((c) => Math.max(0, c - 1));
  }

  async function markAllRead() {
    await fetch("/api/notifications/read-all", { method: "POST" }).catch(() => {});
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
  }

  function openNotification(n: Notification) {
    if (!n.read) void markRead(n.id);
    const href = n?.data?.href;
    if (typeof href === "string" && href.startsWith("/")) {
      router.push(href);
    }
  }

  return (
    <AppShell active="notifications">
      <div className="mx-auto max-w-[1200px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Inbox</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Notifications</h1>
              <p className="page-sub mt-4 max-w-2xl">Transfer updates, contract decisions, scouting reports and club activity.</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="stat-block min-w-[120px]">
                <p className="stat-label">Unread</p>
                <p className="stat-value stat-value-gold mt-2">{unreadCount}</p>
              </div>
              <button className="btn-secondary px-4 py-3 text-[12px]" onClick={markAllRead} disabled={unreadCount === 0}>Mark all read</button>
            </div>
          </div>
        </div>

        {error && <div className="mt-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{error}</div>}

        {loading ? (
          <div className="mt-10 panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading notifications</p></div>
        ) : items.length === 0 ? (
          <div className="mt-8 panel rounded-2xl p-10 text-center">
            <p className="font-display text-2xl font-700 uppercase text-[#f3f6f8]">All caught up</p>
            <p className="mt-3 text-sm text-[#98a6b3]">New transfer, scouting and contract events will appear here.</p>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <div className="flex items-center justify-between gap-3 mb-2">
              <p className="section-kicker">Club Feed</p>
              <span className="text-[11px] text-[#8d99a6]">{items.length} total</span>
            </div>
            {items.map((n) => {
              const hasLink = typeof n?.data?.href === "string" && n.data.href.startsWith("/");
              return (
                <button
                  key={n.id}
                  onClick={() => openNotification(n)}
                  className={`w-full rounded-xl border p-5 text-left transition ${n.read ? "border-white/8 bg-white/[0.02] hover:border-white/14" : "border-[#f5c86a]/20 bg-[#f5c86a]/[0.05] hover:border-[#f5c86a]/30"}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className={`mt-0.5 flex h-10 w-10 flex-none items-center justify-center rounded-xl border ${n.read ? "border-white/10 bg-white/[0.03] text-[#9aa7b3]" : "border-[#f5c86a]/20 bg-[#f5c86a]/10 text-[#f5c86a]"}`}>
                        <span className="font-display text-base">{typeIcon(n.type)}</span>
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-lg font-700 uppercase tracking-[0.01em] text-[#f3f6f8]">{n.title}</p>
                          <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[9px] font-700 tracking-[0.12em] text-[#9aa7b3] uppercase">{typeLabel(n.type)}</span>
                        </div>
                        <p className="mt-2 text-sm leading-7 text-[#cfd8e1]">{n.message}</p>
                        <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-[#7f8c98]">
                          <span>{fmtDate(n.createdAt)}</span>
                          {hasLink && <span className="text-[#f5c86a]">Open →</span>}
                        </div>
                      </div>
                    </div>
                    {!n.read && (
                      <span className="rounded bg-[#f5c86a]/10 px-2 py-1 text-[10px] font-700 tracking-[0.1em] text-[#f5c86a] uppercase">New</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
