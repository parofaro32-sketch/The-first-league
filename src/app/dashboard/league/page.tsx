"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import ClubBadge from "@/components/ClubBadge";

type Standing = {
  position: number;
  clubId: string;
  clubName: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  badgeShape: string;
  managerName: string;
  isMine: boolean;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
};

type MatchRow = {
  id: string;
  matchweek: number | null;
  homeClub: { id: string; name: string; abbreviation: string };
  awayClub: { id: string; name: string; abbreviation: string };
  homeGoals?: number | null;
  awayGoals?: number | null;
  playedAt?: string | null;
};

export default function LeaguePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [serverName, setServerName] = useState("");
  const [season, setSeason] = useState<{ id: string; name: string; status: string } | null>(null);
  const [standings, setStandings] = useState<Standing[]>([]);
  const [recentMatches, setRecentMatches] = useState<MatchRow[]>([]);
  const [nextMatches, setNextMatches] = useState<MatchRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/league", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load league table.");
      }
      setServerName(json.server?.name || "");
      setSeason(json.season || null);
      setStandings(json.standings || []);
      setRecentMatches(json.recentMatches || []);
      setNextMatches(json.nextMatches || []);
    } catch (e: any) {
      setError(e.message || "Failed to load league table.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  async function simulate() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/league/simulate", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to simulate matchweek.");
      setNotice(json.played > 0 ? `Simulated ${json.played} match(es). Table updated from real match results.` : "No scheduled matches remaining.");
      await load();
    } catch (e: any) {
      setNotice(e.message || "Failed to simulate matchweek.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell active="league">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Competition</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">League Table</h1>
              <p className="page-sub mt-4 max-w-2xl">
                {serverName ? `${serverName} · ` : ""}{season ? `${season.name} · ${season.status}` : "No season"}.
                Standings update from recorded match results. Preseason starts at zero across all clubs.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="stat-block">
                <p className="stat-label">Season status</p>
                <p className="stat-value mt-2 text-[1.6rem]">{season?.status || "—"}</p>
              </div>
              <button className="btn-primary px-5 py-3.5 text-[13px]" disabled={busy || !season} onClick={simulate}>
                {busy ? "Simulating..." : "Simulate next matchweek"}
              </button>
            </div>
          </div>
        </div>

        {notice && <div className="mt-5 rounded-lg border border-[#f5c86a]/20 bg-[#f5c86a]/[0.05] px-4 py-3 text-sm text-[#f5e3a8]">{notice}</div>}
        {error && <div className="mt-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{error}</div>}

        {loading ? (
          <div className="mt-10 panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading league table</p></div>
        ) : (
          <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.8fr)_minmax(320px,0.8fr)]">
            <section className="panel panel-accent-top rounded-2xl overflow-hidden">
              <div className="border-b border-white/8 px-5 py-5 flex items-center justify-between gap-4 bg-[linear-gradient(180deg,rgba(245,200,106,0.05),transparent)]">
                <div>
                  <p className="section-kicker">Standings</p>
                  <p className="mt-2 text-sm text-[#98a6b3]">Sorted by points, goal difference, goals for, then club name.</p>
                </div>
                <span className="chip chip-muted">{standings.length} clubs</span>
              </div>
              <div className="overflow-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] tracking-[0.14em] text-[#8d99a6] uppercase bg-white/[0.02]">
                      <th className="px-4 py-4 font-semibold">#</th>
                      <th className="px-4 py-4 font-semibold">Club</th>
                      <th className="px-4 py-4 font-semibold">Manager</th>
                      <th className="px-4 py-4 text-center font-semibold">P</th>
                      <th className="px-4 py-4 text-center font-semibold">W</th>
                      <th className="px-4 py-4 text-center font-semibold">D</th>
                      <th className="px-4 py-4 text-center font-semibold">L</th>
                      <th className="px-4 py-4 text-center font-semibold">GF</th>
                      <th className="px-4 py-4 text-center font-semibold">GA</th>
                      <th className="px-4 py-4 text-center font-semibold">GD</th>
                      <th className="px-4 py-4 text-center font-semibold">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {standings.map((row) => (
                      <tr key={row.clubId} className={`border-b border-white/6 transition-colors hover:bg-white/[0.02] ${row.isMine ? "bg-[#f5c86a]/[0.06]" : ""}`}>
                        <td className="px-4 py-3">
                          <span className={`inline-flex h-8 w-8 items-center justify-center rounded-md font-display text-sm font-700 ${row.position === 1 ? "bg-[#f5c86a] text-[#14110a]" : row.position <= 3 ? "bg-[#f5c86a]/15 text-[#f5c86a] border border-[#f5c86a]/20" : "text-[#c9d4de]"}`}>{row.position}</span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <ClubBadge abbreviation={row.abbreviation} primaryColor={row.primaryColor} secondaryColor={row.secondaryColor} accentColor={row.accentColor} shape={row.badgeShape} size="sm" />
                            <div>
                              <p className={`font-medium ${row.isMine ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{row.clubName}</p>
                              <p className="text-[11px] text-[#8d99a6]">{row.abbreviation}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#c9d4de]">{row.managerName}</td>
                        <td className="px-4 py-3 text-center text-[#c9d4de]">{row.played}</td>
                        <td className="px-4 py-3 text-center text-[#c9d4de]">{row.won}</td>
                        <td className="px-4 py-3 text-center text-[#c9d4de]">{row.drawn}</td>
                        <td className="px-4 py-3 text-center text-[#c9d4de]">{row.lost}</td>
                        <td className="px-4 py-3 text-center text-[#c9d4de]">{row.goalsFor}</td>
                        <td className="px-4 py-3 text-center text-[#c9d4de]">{row.goalsAgainst}</td>
                        <td className="px-4 py-3 text-center text-[#c9d4de]">{row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}</td>
                        <td className="px-4 py-3 text-center font-display text-lg font-800 text-[#f5c86a]">{row.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <div className="space-y-6">
              <section className="panel rounded-2xl p-5">
                <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Recent results</p>
                {recentMatches.length === 0 ? (
                  <p className="mt-4 text-sm leading-7 text-[#98a6b3]">No matches played yet. The season is in preseason.</p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {recentMatches.slice(0, 10).map((m) => (
                      <div key={m.id} className="rounded-lg border border-white/8 bg-black/20 px-3 py-3">
                        <p className="text-[10px] tracking-[0.12em] text-[#8d99a6] uppercase">Matchweek {m.matchweek ?? "—"}</p>
                        <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                          <span className="text-[#dce5ee]">{m.homeClub.abbreviation}</span>
                          <span className="font-display text-lg font-800 text-[#f5c86a]">{m.homeGoals} - {m.awayGoals}</span>
                          <span className="text-[#dce5ee]">{m.awayClub.abbreviation}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-[#8d99a6]">{m.homeClub.name} vs {m.awayClub.name}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel rounded-2xl p-5">
                <p className="font-display text-[11px] tracking-[0.2em] text-[#8d99a6] uppercase">Upcoming fixtures</p>
                {nextMatches.length === 0 ? (
                  <p className="mt-4 text-sm leading-7 text-[#98a6b3]">No scheduled fixtures.</p>
                ) : (
                  <div className="mt-4 space-y-2">
                    {nextMatches.slice(0, 10).map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-3 border-b border-white/6 py-2 text-sm">
                        <span className="text-[#8d99a6]">MW {m.matchweek ?? "—"}</span>
                        <span className="text-[#dce5ee] text-right">{m.homeClub.name} <span className="text-[#8d99a6]">vs</span> {m.awayClub.name}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
