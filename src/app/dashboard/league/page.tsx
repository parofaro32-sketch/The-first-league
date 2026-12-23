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
  status?: string;
  currentMinute?: number;
  scheduledKickoffAt?: string | null;
};

type LeaguePayload = {
  server: { id: string; name: string };
  season: { id: string; name: string; status: string } | null;
  standings: Standing[];
  liveMatches: MatchRow[];
  recentMatches: MatchRow[];
  nextMatches: MatchRow[];
  myClubId: string;
};

export default function LeaguePage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<LeaguePayload | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/league", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load league.");
      }
      setData(json as LeaguePayload);
      try { localStorage.setItem("pd_league_backup_v1", JSON.stringify({ savedAt: Date.now(), payload: json })); } catch {}
    } catch (e: any) {
      try {
        const raw = localStorage.getItem("pd_league_backup_v1");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.payload?.server) {
            setData(parsed.payload as LeaguePayload);
            setError(null);
            setNotice({ type: "err", text: "Live connection unavailable - showing last saved league snapshot from this browser." });
            return;
          }
        }
      } catch {}
      setError(e.message || "Failed to load league.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  // Poll while live matches exist
  useEffect(() => {
    if (!data?.liveMatches?.length) return;
    const t = setInterval(() => { void load(); }, 5000);
    return () => clearInterval(t);
  }, [data?.liveMatches?.length, load]);

  async function simulate(finishLive = false) {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/league/simulate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ finishLive }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to simulate.");
      if (json.mode === "started_live") {
        setNotice({ type: "ok", text: `Matchweek ${json.matchweek ?? ""} is now LIVE. Open a match to watch the full simulation and adjust tactics mid-match.` });
      } else if (json.mode === "live_advanced") {
        setNotice({ type: "ok", text: "Live matches advanced. Open a match to watch it." });
      } else if (json.mode === "live_finished_now") {
        setNotice({ type: "ok", text: `Matchweek finished (${json.played ?? 0} match${(json.played ?? 0) === 1 ? "" : "es"}). Standings updated.` });
      } else if (json.played > 0) {
        setNotice({ type: "ok", text: `Simulated ${json.played} match${json.played === 1 ? "" : "es"}. Standings updated.` });
      } else {
        setNotice({ type: "ok", text: "No scheduled matches remaining." });
      }
      await load();
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to simulate." });
    } finally { setBusy(false); }
  }

  const season = data?.season;
  const standings = data?.standings || [];
  const liveMatches = data?.liveMatches || [];
  const recent = data?.recentMatches || [];
  const upcoming = data?.nextMatches || [];

  return (
    <AppShell active="league">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">League Competition</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">League Table</h1>
              <p className="page-sub mt-4 max-w-2xl">
                {data?.server?.name ? `${data.server.name} official standings.` : "Server standings."}{" "}
                {season ? `${season.name} · ${season.status}` : "Season not initialized."}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button className="btn-secondary px-4 py-3 text-[12px]" onClick={() => void load()} disabled={loading}>{loading ? "Refreshing..." : "Refresh"}</button>
              {liveMatches.length > 0 && (
                <button className="btn-secondary px-4 py-3 text-[12px]" onClick={() => void simulate(false)} disabled={busy || !season}>
                  {busy ? "Working..." : "Advance live matches"}
                </button>
              )}
              <button className="btn-primary px-5 py-3 text-[12px]" onClick={() => void simulate(liveMatches.length > 0)} disabled={busy || !season}>
                {busy ? "Working..." : liveMatches.length > 0 ? "Finish matchweek now" : "Start next matchweek"}
              </button>
            </div>
          </div>
        </div>

        {notice && <div className={`mb-5 border px-4 py-3 text-sm rounded-lg ${notice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"}`}>{notice.text}</div>}
        {error && <div className="mb-5 border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 px-4 py-3 text-sm text-[#ffb0aa] rounded-lg">{error}</div>}

        {loading ? (
          <div className="panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="mt-5 font-display text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading league</p></div>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.25fr)_420px]">
            <div className="space-y-6">
              <div className="panel panel-accent-top rounded-2xl overflow-hidden">
                <div className="surface-header">
                  <div>
                    <p className="section-kicker">Standings</p>
                    <p className="mt-1 text-sm text-[#98a6b3]">{season ? `${season.name} · ${season.status}` : "No season"}</p>
                  </div>
                  <span className="chip chip-muted">{standings.length} clubs</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead>
                      <tr className="border-b border-white/8 text-[#8d99a6] text-[11px] uppercase tracking-[0.14em]">
                        <th className="px-4 py-3 text-left font-semibold">#</th>
                        <th className="px-4 py-3 text-left font-semibold">Club</th>
                        <th className="px-4 py-3 text-left font-semibold">Manager</th>
                        <th className="px-3 py-3 text-center font-semibold">P</th>
                        <th className="px-3 py-3 text-center font-semibold">W</th>
                        <th className="px-3 py-3 text-center font-semibold">D</th>
                        <th className="px-3 py-3 text-center font-semibold">L</th>
                        <th className="px-3 py-3 text-center font-semibold">GF</th>
                        <th className="px-3 py-3 text-center font-semibold">GA</th>
                        <th className="px-3 py-3 text-center font-semibold">GD</th>
                        <th className="px-4 py-3 text-center font-semibold">Pts</th>
                      </tr>
                    </thead>
                    <tbody>
                      {standings.map((row) => (
                        <tr key={row.clubId} className={`border-b border-white/6 ${row.isMine ? "bg-[#f5c86a]/[0.06]" : "hover:bg-white/[0.02]"}`}>
                          <td className="px-4 py-3 font-display text-base font-700 text-[#f3f6f8]">{row.position}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <ClubBadge abbreviation={row.abbreviation} primaryColor={row.primaryColor} secondaryColor={row.secondaryColor} accentColor={row.accentColor} shape={row.badgeShape} size="sm" />
                              <div>
                                <p className={`font-semibold ${row.isMine ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{row.clubName}</p>
                                {row.isMine && <p className="text-[10px] uppercase tracking-[0.12em] text-[#d6b15a]">Your club</p>}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-[#b9c5d1]">{row.managerName}</td>
                          <td className="px-3 py-3 text-center text-[#d8e1ea]">{row.played}</td>
                          <td className="px-3 py-3 text-center text-[#d8e1ea]">{row.won}</td>
                          <td className="px-3 py-3 text-center text-[#d8e1ea]">{row.drawn}</td>
                          <td className="px-3 py-3 text-center text-[#d8e1ea]">{row.lost}</td>
                          <td className="px-3 py-3 text-center text-[#d8e1ea]">{row.goalsFor}</td>
                          <td className="px-3 py-3 text-center text-[#d8e1ea]">{row.goalsAgainst}</td>
                          <td className="px-3 py-3 text-center text-[#d8e1ea]">{row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}</td>
                          <td className="px-4 py-3 text-center font-display text-lg font-700 text-[#f5c86a]">{row.points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {liveMatches.length > 0 && (
                <div className="panel panel-accent-top rounded-2xl overflow-hidden">
                  <div className="surface-header">
                    <div>
                      <p className="section-kicker">Live Matches</p>
                      <p className="mt-1 text-sm text-[#98a6b3]">Matches in progress. Open a match to watch full commentary and change tactics mid-match.</p>
                    </div>
                    <span className="chip chip-gold">{liveMatches.length} live</span>
                  </div>
                  <div className="divide-y divide-white/6">
                    {liveMatches.map((m) => (
                      <button key={m.id} onClick={() => router.push(`/dashboard/league/match/${m.id}`)} className="w-full px-5 py-4 flex items-center gap-4 hover:bg-white/[0.03] text-left transition">
                        <div className="w-16 text-[11px] uppercase tracking-[0.12em] text-[#f5c86a]">Live {m.currentMinute ?? 0}'</div>
                        <div className="flex-1 flex items-center justify-between gap-3">
                          <span className="font-semibold text-[#f3f6f8] w-[38%] truncate">{m.homeClub.name}</span>
                          <span className="font-display text-xl font-700 text-[#f5c86a] tabular-nums">{m.homeGoals ?? 0} - {m.awayGoals ?? 0}</span>
                          <span className="font-semibold text-[#f3f6f8] w-[38%] truncate text-right">{m.awayClub.name}</span>
                        </div>
                        <span className="text-[11px] text-[#8d99a6]">Watch</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-6">
              <div className="panel rounded-2xl overflow-hidden">
                <div className="surface-header">
                  <div>
                    <p className="section-kicker">Recent Results</p>
                    <p className="mt-1 text-sm text-[#98a6b3]">Completed matches.</p>
                  </div>
                </div>
                <div className="divide-y divide-white/6">
                  {recent.length === 0 ? (
                    <div className="p-5 text-sm text-[#8d99a6]">No matches played yet. Start a matchweek to simulate live matches.</div>
                  ) : recent.slice(0, 12).map((m) => (
                    <button key={m.id} onClick={() => router.push(`/dashboard/league/match/${m.id}`)} className="w-full px-5 py-4 flex items-center gap-4 hover:bg-white/[0.03] text-left transition">
                      <div className="w-14 text-[11px] uppercase tracking-[0.12em] text-[#8d99a6]">MW {m.matchweek ?? "-"}</div>
                      <div className="flex-1 flex items-center justify-between gap-3">
                        <span className="font-semibold text-[#f3f6f8] w-[36%] truncate">{m.homeClub.abbreviation}</span>
                        <span className="font-display text-lg font-700 text-[#f5c86a] tabular-nums">{m.homeGoals} - {m.awayGoals}</span>
                        <span className="font-semibold text-[#f3f6f8] w-[36%] truncate text-right">{m.awayClub.abbreviation}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="panel rounded-2xl overflow-hidden">
                <div className="surface-header">
                  <div>
                    <p className="section-kicker">Upcoming Fixtures</p>
                    <p className="mt-1 text-sm text-[#98a6b3]">Next scheduled matches.</p>
                  </div>
                </div>
                <div className="divide-y divide-white/6">
                  {upcoming.length === 0 ? (
                    <div className="p-5 text-sm text-[#8d99a6]">No upcoming fixtures.</div>
                  ) : upcoming.slice(0, 12).map((m) => (
                    <div key={m.id} className="px-5 py-4 flex items-center gap-4">
                      <div className="w-14 text-[11px] uppercase tracking-[0.12em] text-[#8d99a6]">MW {m.matchweek ?? "-"}</div>
                      <div className="flex-1 flex items-center justify-between gap-3">
                        <span className="font-semibold text-[#d8e1ea] w-[36%] truncate">{m.homeClub.abbreviation}</span>
                        <span className="font-display text-sm font-700 text-[#8d99a6]">vs</span>
                        <span className="font-semibold text-[#d8e1ea] w-[36%] truncate text-right">{m.awayClub.abbreviation}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
