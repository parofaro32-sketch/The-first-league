"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import ClubBadge from "@/components/ClubBadge";

type Fixture = {
  id: string;
  matchweek: number | null;
  status: string;
  scheduledKickoffAt: string | null;
  kickoffAt: string | null;
  playedAt: string | null;
  homeGoals: number | null;
  awayGoals: number | null;
  homeReady: boolean;
  awayReady: boolean;
  isMine: boolean;
  isHome: boolean;
  homeClub: any;
  awayClub: any;
};

type Payload = {
  server: { id: string; name: string };
  season: { id: string; name: string; status: string; startsAt: string | null } | null;
  fixtures: Fixture[];
  nextFixture: Fixture | null;
  myClubId: string;
};

function fmtDate(iso: string | null) {
  if (!iso) return "TBD";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "TBD";
  return d.toLocaleString();
}

export default function FixturesPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [tab, setTab] = useState<"upcoming" | "results" | "mine">("upcoming");

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/league/fixtures", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load fixtures.");
      }
      setData(json as Payload);
    } catch (e: any) {
      setError(e.message || "Failed to load fixtures.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!data?.fixtures?.some((f) => f.status === "LIVE" || f.status === "SCHEDULED")) return;
    const t = setInterval(() => { void load(); }, 10000);
    return () => clearInterval(t);
  }, [data?.fixtures, load]);

  const fixtures = data?.fixtures || [];
  const upcoming = useMemo(() => fixtures.filter((f) => f.status === "SCHEDULED" || f.status === "LIVE"), [fixtures]);
  const results = useMemo(() => fixtures.filter((f) => f.status === "PLAYED").slice().reverse(), [fixtures]);
  const mine = useMemo(() => fixtures.filter((f) => f.isMine), [fixtures]);

  const shown = tab === "upcoming" ? upcoming : tab === "results" ? results : mine;
  const grouped = useMemo(() => {
    const map = new Map<number, Fixture[]>();
    for (const f of shown) {
      const mw = f.matchweek ?? 0;
      if (!map.has(mw)) map.set(mw, []);
      map.get(mw)!.push(f);
    }
    return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
  }, [shown]);

  return (
    <AppShell active="fixtures">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">League Calendar</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Fixtures &amp; Results</h1>
              <p className="page-sub mt-4 max-w-3xl">Your server schedule. Every club plays 18 league matches (home and away). One matchday per day.</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="chip chip-green">{data?.server?.name || "Server"}</span>
                <span className="chip chip-muted">{data?.season?.name || "Season"}</span>
                <span className="chip chip-muted">{data?.season?.status || "—"}</span>
              </div>
            </div>
            <div className="flex gap-3 flex-wrap">
              <button className="btn-secondary px-4 py-3 text-[12px]" onClick={() => router.push("/dashboard/league")}>League table</button>
              <button className="btn-secondary px-4 py-3 text-[12px]" onClick={() => void load()}>Refresh</button>
            </div>
          </div>
        </div>

        {error && <div className="notice notice-error mb-5">{error}</div>}

        {loading ? (
          <div className="panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="mt-5 font-display text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading fixtures</p></div>
        ) : (
          <>
            <div className="mb-5 flex gap-2 flex-wrap">
              {(["upcoming", "results", "mine"] as const).map((t) => (
                <button key={t} className={`px-4 py-2.5 rounded-lg text-[12px] font-display tracking-[0.08em] uppercase border transition ${tab===t?"bg-[#f5c86a]/15 border-[#f5c86a]/35 text-[#f5d37a]":"bg-white/[0.03] border-white/10 text-[#aab6c3] hover:text-[#f3f6f8]"}`} onClick={() => setTab(t)}>
                  {t === "mine" ? "My fixtures" : t}
                </button>
              ))}
            </div>

            {grouped.length === 0 ? (
              <div className="panel rounded-2xl p-6 text-sm text-[#98a6b3]">No fixtures to show.</div>
            ) : grouped.map(([mw, rows]) => (
              <div key={mw} className="panel rounded-2xl overflow-hidden mb-5">
                <div className="surface-header">
                  <div>
                    <p className="section-kicker">Matchday {mw || "-"}</p>
                    <p className="mt-1 text-sm text-[#98a6b3]">{rows[0]?.scheduledKickoffAt ? fmtDate(rows[0].scheduledKickoffAt) : "Schedule TBD"}</p>
                  </div>
                  <span className="chip chip-muted">{rows.length} matches</span>
                </div>
                <div className="divide-y divide-white/6">
                  {rows.map((f) => {
                    const live = f.status === "LIVE";
                    const played = f.status === "PLAYED";
                    return (
                      <button key={f.id} className={`w-full text-left px-5 py-4 flex items-center gap-4 hover:bg-white/[0.02] transition ${f.isMine ? "bg-[#f5c86a]/[0.03]" : ""}`} onClick={() => router.push(`/dashboard/league/match/${f.id}`)}>
                        <div className="w-20 shrink-0 text-[11px] uppercase tracking-[0.12em] text-[#8d99a6]">
                          {live ? <span className="text-[#f5c86a] font-semibold">Live</span> : played ? "FT" : "Sched"}
                        </div>
                        <div className="flex-1 min-w-0 flex items-center gap-3 justify-end">
                          <span className={`truncate text-sm font-semibold ${f.isMine && f.isHome ? "text-[#f5d37a]" : "text-[#eef3f7]"}`}>{f.homeClub.name}</span>
                          <ClubBadge abbreviation={f.homeClub.abbreviation} primaryColor={f.homeClub.primaryColor} secondaryColor={f.homeClub.secondaryColor} accentColor={f.homeClub.accentColor} shape={f.homeClub.badgeShape} size="sm" />
                        </div>
                        <div className="w-20 text-center shrink-0">
                          {played || live ? (
                            <span className="font-display text-xl font-800 text-[#f5c86a] tabular-nums">{f.homeGoals ?? 0} - {f.awayGoals ?? 0}</span>
                          ) : (
                            <span className="font-display text-sm font-700 text-[#8d99a6]">VS</span>
                          )}
                        </div>
                        <div className="flex-1 min-w-0 flex items-center gap-3">
                          <ClubBadge abbreviation={f.awayClub.abbreviation} primaryColor={f.awayClub.primaryColor} secondaryColor={f.awayClub.secondaryColor} accentColor={f.awayClub.accentColor} shape={f.awayClub.badgeShape} size="sm" />
                          <span className={`truncate text-sm font-semibold ${f.isMine && !f.isHome ? "text-[#f5d37a]" : "text-[#eef3f7]"}`}>{f.awayClub.name}</span>
                        </div>
                        <div className="hidden md:block w-48 shrink-0 text-right text-[12px] text-[#8d99a6]">
                          {played ? (f.playedAt ? fmtDate(f.playedAt) : "Played") : fmtDate(f.scheduledKickoffAt)}
                        </div>
                        <div className="hidden lg:block w-28 shrink-0 text-right">
                          <span className={`text-[11px] uppercase tracking-[0.1em] ${f.isMine ? "text-[#f5d37a]" : "text-[#7f8b97]"}`}>{f.isMine ? (f.isHome ? "Home" : "Away") : ""}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </AppShell>
  );
}
