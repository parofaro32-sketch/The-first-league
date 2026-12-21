"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";

export type NavKey = "menu" | "dashboard" | "tactics" | "transfers" | "free-agents" | "scouting" | "chat" | "notifications" | "league" | "kits" | "youth-camp" | "squad" | "settings";

type NavState = {
  managerName: string;
  club: null | {
    name: string;
    abbreviation: string;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    badgeShape: string;
    serverName: string;
  };
  unreadNotifications: number;
  unreadChat: number;
};

export function AppShell({
  active,
  children,
  initialManagerName,
  initialClub,
}: {
  active: NavKey;
  children: React.ReactNode;
  initialManagerName?: string;
  initialClub?: NavState["club"];
}) {
  const router = useRouter();
  const [state, setState] = useState<NavState>({
    managerName: initialManagerName || "Manager",
    club: initialClub || null,
    unreadNotifications: 0,
    unreadChat: 0,
  });

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        // Defer non-critical badge/polling requests so the main page data loads first.
        const [notifRes, chatRes] = await Promise.all([
          fetch("/api/notifications?limit=1", { cache: "no-store" }).catch(() => null),
          fetch("/api/chat?limit=1", { cache: "no-store" }).catch(() => null),
        ]);
        let me: any = null;
        if (!initialManagerName && !initialClub) {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          me = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
        }
        if (!mounted) return;
        const notif = notifRes && notifRes.ok ? await notifRes.json().catch(() => null) : null;
        const chat = chatRes && chatRes.ok ? await chatRes.json().catch(() => null) : null;
        setState((prev) => ({
          managerName: me?.user?.managerName || me?.user?.username || prev.managerName,
          club: me?.user?.club
            ? {
                name: me.user.club.name,
                abbreviation: me.user.club.abbreviation,
                primaryColor: me.user.club.primaryColor,
                secondaryColor: me.user.club.secondaryColor,
                accentColor: me.user.club.accentColor,
                badgeShape: me.user.club.badgeShape,
                serverName: me.user.club.serverName,
              }
            : prev.club,
          unreadNotifications: Number(notif?.unreadCount ?? prev.unreadNotifications),
          unreadChat: Number(chat?.unreadCount ?? prev.unreadChat),
        }));
      } catch {
        // ignore
      }
    };
    const start = setTimeout(() => { void load(); }, 1500);
    const t = setInterval(load, 30000);
    return () => { mounted = false; clearTimeout(start); clearInterval(t); };
  }, [initialManagerName, initialClub]);

  const items: Array<{ key: NavKey; label: string; href: string; badge?: number }> = [
    { key: "menu", label: "Main Menu", href: "/menu" },
    { key: "dashboard", label: "Club", href: "/dashboard" },
    { key: "tactics", label: "Tactics", href: "/dashboard/lineup" },
    { key: "squad", label: "Squad", href: "/dashboard" },
    { key: "transfers", label: "Transfers", href: "/dashboard/transfers" },
    { key: "free-agents", label: "Free Agents", href: "/dashboard/free-agents" },
    { key: "scouting", label: "Scouting", href: "/dashboard/scouting" },
    { key: "chat", label: "Chat", href: "/dashboard/chat", badge: state.unreadChat },
    { key: "league", label: "League Table", href: "/dashboard/league" },
    { key: "kits", label: "Kits", href: "/dashboard/kits" },
    { key: "youth-camp", label: "Youth Camp", href: "/dashboard/youth-camp" },
    { key: "notifications", label: "Inbox", href: "/dashboard/notifications", badge: state.unreadNotifications },
    { key: "settings", label: "Settings", href: "/dashboard/settings" },
  ];

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-4 px-5 py-3 md:px-8">
          <div className="flex items-center gap-4 min-w-0">
            <button onClick={() => router.push("/menu")} className="flex items-center gap-3 shrink-0">
              <div className="app-brand-mark">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M9 12.2L11 14.2L15.2 9.8" stroke="currentColor" strokeWidth="1.5" />
                </svg>
              </div>
              <div className="hidden sm:block">
                <p className="font-display text-[10px] font-700 tracking-[0.28em] text-[#f5c86a] uppercase leading-none">Pitch Dominion</p>
                <p className="mt-1 text-[11px] text-[#8d99a5] leading-none">{state.club ? `${state.club.serverName} / ${state.club.name}` : "Manager Console"}</p>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden md:flex items-center gap-3">
              {state.club ? (
                <ClubBadge
                  abbreviation={state.club.abbreviation}
                  primaryColor={state.club.primaryColor}
                  secondaryColor={state.club.secondaryColor}
                  accentColor={state.club.accentColor}
                  shape={state.club.badgeShape}
                  size="sm"
                />
              ) : null}
              <div className="text-right">
                <p className="font-display text-sm font-700 uppercase tracking-[0.05em] text-[#f3f6f8]">{state.managerName}</p>
                <p className="text-[10px] tracking-[0.14em] text-[#8d99a5] uppercase">Manager</p>
              </div>
            </div>
            <button onClick={() => router.push("/dashboard/notifications")} className="relative flex h-10 w-10 items-center justify-center border border-white/10 bg-white/[0.03] text-[#d8e5dd] rounded-md">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4a4 4 0 0 0-4 4v2.5L6.5 13v1h11v-1L16 10.5V8a4 4 0 0 0-4-4Z" stroke="currentColor" strokeWidth="1.5"/><path d="M10 17a2 2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.5"/></svg>
              {state.unreadNotifications > 0 && <span className="absolute -top-1 -right-1 min-w-[16px] rounded-full bg-[#f5c86a] px-1 text-[9px] font-800 text-[#14110a]">{state.unreadNotifications}</span>}
            </button>
          </div>
        </div>
        <div className="border-t border-white/6 overflow-x-auto">
          <div className="mx-auto flex max-w-[1680px] items-center gap-1 px-4 py-2 min-w-max md:px-8">
            {items.map((item) => (
              <button
                key={item.key + item.href}
                onClick={() => router.push(item.href)}
                className={`nav-pill whitespace-nowrap ${active === item.key ? "nav-pill-active" : ""}`}
              >
                {item.label}
                {item.badge ? <span className="ml-1.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[#f5c86a] px-1 py-0.5 text-[9px] font-800 text-[#14110a]">{item.badge}</span> : null}
              </button>
            ))}
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
