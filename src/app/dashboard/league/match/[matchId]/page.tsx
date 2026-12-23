"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import ClubBadge from "@/components/ClubBadge";
import { DEFAULT_TACTICS, TACTIC_GROUPS, TACTIC_OPTIONS, normalizeTactics, type TacticsConfig } from "@/lib/tactics";

type MatchEvent = {
  minute: number;
  type: string;
  club: "home" | "away" | "neutral";
  teamName?: string;
  playerName?: string;
  secondaryPlayerName?: string;
  text: string;
  scoreAfter?: { home: number; away: number };
  tag?: string;
};

type PlayerStat = { playerId: string; playerName: string; clubId: string; position: string; minutes: number; goals: number; assists: number; shots: number; shotsOnTarget: number; passesCompleted: number; passesAttempted: number; tackles: number; interceptions: number; saves: number; yellowCards: number; redCards: number; rating: number; };
type SquadPlayer = { playerId: string; playerName: string; clubId: string; isStarter: boolean; startSlotIndex: number | null; position: string; ovr: number; };
type MatchPayload = {
  match: {
    id: string;
    matchweek: number | null;
    status: string;
    kickoffAt: string | null;
    currentMinute: number;
    homeGoals: number;
    awayGoals: number;
    homeShots: number;
    awayShots: number;
    homeOnTarget: number;
    awayOnTarget: number;
    homePossession: number;
    awayPossession: number;
    playedAt: string | null;
    lastEventSeq?: number;
  };
  season: { id: string; name: string; status: string };
  homeClub: any;
  awayClub: any;
  role: "home" | "away" | "spectator";
  myClubId: string;
  report: null | {
    events: MatchEvent[];
    keyStats?: any;
    summary?: string;
    manOfMatch?: { name: string; clubName: string; reason: string; rating?: number } | null;
    status?: string;
    playerStats?: any[];
  };
  events?: MatchEvent[];
  playerStats?: PlayerStat[];
  squads?: SquadPlayer[];
  pendingCommands?: any[];
};

function eventIcon(type: string) {
  switch (type) {
    case "goal": return "⚽";
    case "save": return "🧤";
    case "miss": return "◌";
    case "shot": return "◉";
    case "yellow_card": return "🟨";
    case "injury": return "✚";
    case "half_time": return "HT";
    case "full_time": return "FT";
    case "kickoff": return "KO";
    case "tactic_change": return "⚙";
    case "chance": return "•";
    default: return "•";
  }
}

export default function MatchPage() {
  const params = useParams<{ matchId: string }>();
  const matchId = params?.matchId as string;
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MatchPayload | null>(null);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [tactics, setTactics] = useState<TacticsConfig>({ ...DEFAULT_TACTICS });
  const [tacticsDirty, setTacticsDirty] = useState(false);
  const [savingTactics, setSavingTactics] = useState(false);
  const [showTactics, setShowTactics] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<"commentary" | "stats" | "lineups" | "ratings">("commentary");
  const [subOut, setSubOut] = useState("");
  const [subIn, setSubIn] = useState("");
  const [subBusy, setSubBusy] = useState(false);
  const [lobby, setLobby] = useState<any>(null);
  const [readyBusy, setReadyBusy] = useState(false);

  const loadLobby = useCallback(async () => {
    try {
      const res = await fetch(`/api/league/match/${matchId}/lobby`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setLobby(json);
    } catch {}
  }, [matchId]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setError(null);
    try {
      const res = await fetch(`/api/league/match/${matchId}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load match.");
      }
      const payload = json as MatchPayload;
      setData(payload);
      try { localStorage.setItem(`pd_match_backup_v1_${matchId}`, JSON.stringify({ savedAt: Date.now(), payload })); } catch {}
      // Initialize tactics from my club (only when not dirty locally)
      const myTactics = payload.role === "home" ? payload.homeClub?.tactics : payload.role === "away" ? payload.awayClub?.tactics : null;
      if (myTactics && !tacticsDirty) setTactics(normalizeTactics(myTactics));
      if ((payload.match as any)?.status === "SCHEDULED") void loadLobby();
    } catch (e: any) {
      // No-DB / transient fallback: show last known match snapshot for this browser.
      if (!silent) {
        try {
          const raw = localStorage.getItem(`pd_match_backup_v1_${matchId}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.payload?.match?.id === matchId) {
              setData(parsed.payload as MatchPayload);
              setError(null);
              setNotice({ type: "err", text: "Live connection unavailable - showing last saved match snapshot from this browser." });
              return;
            }
          }
        } catch {}
        setError(e.message || "Failed to load match.");
      }
    } finally {
      setLoading(false);
    }
  }, [matchId, router, tacticsDirty]);

  useEffect(() => { if (matchId) void load(); }, [matchId, load]);

  useEffect(() => {
    if (!data || (data.match.status !== "LIVE" && data.match.status !== "SCHEDULED")) return;
    const t = setInterval(() => { void load(true); if (data.match.status === "SCHEDULED") void loadLobby(); }, 4000);
    return () => clearInterval(t);
  }, [data?.match?.status, load, loadLobby]);

  async function saveTactics() {
    if (!data || data.role === "spectator") return;
    setSavingTactics(true);
    setNotice(null);
    try {
      // Load current lineup, then save with updated tactics (preserve lineup/slots).
      const lr = await fetch("/api/lineup", { cache: "no-store" });
      const lj = await lr.json().catch(() => ({}));
      if (!lr.ok) throw new Error(lj.error || "Failed to load current lineup.");
      const formation = lj?.lineup?.formation || "4-3-3";
      const slots = Array.isArray(lj?.lineup?.slots) ? lj.lineup.slots : [];
      const starters = slots.filter((s: any) => s.slotType === "STARTER").map((s: any) => ({ slotIndex: s.slotIndex, playerId: s.playerId, customX: s.customX ?? null, customY: s.customY ?? null }));
      const bench = slots.filter((s: any) => s.slotType === "BENCH").map((s: any) => ({ slotIndex: s.slotIndex, playerId: s.playerId }));
      const res = await fetch("/api/lineup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formation, tactics, starters, bench }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to save tactics.");
      // Best-effort local no-DB backup: keep tactics in lineup backup for this browser.
      try {
        const clubId = data.role === "home" ? data.homeClub?.id : data.awayClub?.id;
        if (clubId && typeof window !== "undefined") {
          const raw = localStorage.getItem("pd_lineup_backup_v1");
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.v === 1 && parsed.clubId === clubId) {
              parsed.tactics = tactics;
              parsed.savedAt = Date.now();
              localStorage.setItem("pd_lineup_backup_v1", JSON.stringify(parsed));
            }
          }
        }
      } catch {}
      setTacticsDirty(false);
      setNotice({ type: "ok", text: data.match.status === "LIVE" ? "Tactics saved. Changes apply to the next simulated minutes." : "Tactics saved." });
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to save tactics." });
    } finally {
      setSavingTactics(false);
    }
  }

  async function matchAction(action: "advance" | "finish") {
    setBusy(action);
    setNotice(null);
    try {
      const res = await fetch(`/api/league/match/${matchId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Action failed.");
      await load(true);
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Action failed." });
    } finally {
      setBusy(null);
    }
  }

  async function submitSubstitution() {
    if (!data || data.role === "spectator" || !subOut || !subIn) return;
    setSubBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/league/match/${matchId}/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "SUBSTITUTION", outPlayerId: subOut, inPlayerId: subIn }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to submit substitution.");
      setNotice({ type: "ok", text: "Substitution queued. It will apply on the next simulated minute." });
      setSubOut("");
      setSubIn("");
      await load(true);
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to submit substitution." });
    } finally {
      setSubBusy(false);
    }
  }

  async function setReady(ready: boolean) {
    if (!data || data.role === "spectator") return;
    setReadyBusy(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/league/match/${matchId}/lobby`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: ready ? "ready" : "unready" }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to update readiness.");
      if (json.lobby) setLobby(json.lobby);
      await load(true);
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to update readiness." });
    } finally {
      setReadyBusy(false);
    }
  }

  const events = useMemo(() => {
    const list = ((data?.events && data.events.length > 0 ? data.events : data?.report?.events) || []) as MatchEvent[];
    return [...list].sort((a: any, b: any) => (b.seq ?? b.minute) - (a.seq ?? a.minute) || b.minute - a.minute);
  }, [data?.events, data?.report?.events]);

  const match = data?.match;
  const home = data?.homeClub;
  const away = data?.awayClub;

  return (
    <AppShell active="league">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/league")}>Back to league</button>
          {match?.status === "LIVE" && <span className="chip chip-gold">LIVE {match.currentMinute}'</span>}
          {match?.status === "PLAYED" && <span className="chip chip-muted">Full time</span>}
          {match?.status === "SCHEDULED" && <span className="chip chip-muted">Scheduled</span>}
        </div>

        {notice && <div className={`mb-5 border px-4 py-3 text-sm rounded-lg ${notice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"}`}>{notice.text}</div>}
        {error && <div className="mb-5 border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 px-4 py-3 text-sm text-[#ffb0aa] rounded-lg">{error}</div>}

        {loading || !data || !match ? (
          <div className="panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="mt-5 font-display text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading match</p></div>
        ) : match.status === "SCHEDULED" ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.05fr)_460px]">
            <div className="space-y-6">
              <div className="panel panel-accent-top rounded-2xl p-6 md:p-8">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <ClubBadge abbreviation={home.abbreviation} primaryColor={home.primaryColor} secondaryColor={home.secondaryColor} accentColor={home.accentColor} shape={home.badgeShape} size="md" />
                    <div className="min-w-0">
                      <p className={`font-display text-xl md:text-2xl font-700 uppercase truncate ${data.role === "home" ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{home.name}</p>
                      <p className="text-[12px] text-[#8d99a6]">{lobby?.home?.managerName || "No manager"}{data.role === "home" ? " · Your club" : ""}</p>
                    </div>
                  </div>
                  <div className="px-4 text-center">
                    <p className="font-display text-4xl md:text-5xl font-800 text-[#f5c86a] tabular-nums">VS</p>
                    <p className="mt-2 text-[11px] uppercase tracking-[0.18em] text-[#8d99a6]">{match.matchweek ? `Matchweek ${match.matchweek}` : "Fixture"} · Scheduled</p>
                  </div>
                  <div className="flex items-center gap-4 min-w-0 flex-1 justify-end">
                    <div className="min-w-0 text-right">
                      <p className={`font-display text-xl md:text-2xl font-700 uppercase truncate ${data.role === "away" ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{away.name}</p>
                      <p className="text-[12px] text-[#8d99a6]">{data.role === "away" ? "Your club · " : ""}{lobby?.away?.managerName || "No manager"}</p>
                    </div>
                    <ClubBadge abbreviation={away.abbreviation} primaryColor={away.primaryColor} secondaryColor={away.secondaryColor} accentColor={away.accentColor} shape={away.badgeShape} size="md" />
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div className="stat-block"><p className="stat-label">Kickoff</p><p className="stat-value mt-2 text-lg">{lobby?.match?.scheduledKickoffAt ? new Date(lobby.match.scheduledKickoffAt).toLocaleString() : "TBD"}</p>{lobby?.match?.kickoffAt && new Date(lobby.match.kickoffAt).getTime() > Date.now() && lobby?.match?.status === "SCHEDULED" ? <p className="mt-2 text-[12px] font-semibold text-[#f5c86a]">Starts in {Math.max(0, Math.ceil((new Date(lobby.match.kickoffAt).getTime() - Date.now()) / 1000))}s</p> : null}</div>
                  <div className="stat-block"><p className="stat-label">Competition</p><p className="stat-value mt-2 text-lg">{lobby?.season?.name || "League"}</p></div>
                  <div className="stat-block"><p className="stat-label">Home status</p><p className="stat-value mt-2 text-lg">{lobby?.home?.ready ? "Ready" : "Not ready"}</p><p className="mt-1 text-[11px] text-[#8d99a6]">{lobby?.home?.isOnline ? "Online" : "Offline"}</p></div>
                  <div className="stat-block"><p className="stat-label">Away status</p><p className="stat-value mt-2 text-lg">{lobby?.away?.ready ? "Ready" : "Not ready"}</p><p className="mt-1 text-[11px] text-[#8d99a6]">{lobby?.away?.isOnline ? "Online" : "Offline"}</p></div>
                </div>

                {lobby?.match?.rescheduledReason && <div className="notice mt-5">Rescheduled: {lobby.match.rescheduledReason}</div>}

                <div className="mt-5 flex flex-wrap gap-3">
                  <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => { void load(); void loadLobby(); }}>Refresh</button>
                  {data.role !== "spectator" && (
                    <>
                      <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/lineup")}>Edit lineup & tactics</button>
                      <button className={`px-4 py-2.5 text-[12px] rounded-lg border ${(data.role === "home" ? lobby?.home?.ready : lobby?.away?.ready) ? "border-[#7ee6c3]/35 bg-[#7ee6c3]/10 text-[#bff3df]" : "btn-primary"}`} disabled={readyBusy} onClick={() => void setReady(!(data.role === "home" ? lobby?.home?.ready : lobby?.away?.ready))}>
                        {readyBusy ? "Saving..." : (data.role === "home" ? lobby?.home?.ready : lobby?.away?.ready) ? "Set not ready" : "Confirm ready"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="panel rounded-2xl overflow-hidden">
                <div className="surface-header">
                  <div>
                    <p className="section-kicker">Match Lobby</p>
                    <p className="mt-1 text-sm text-[#98a6b3]">Both managers use this fixture. Saved lineup/tactics are used at kickoff. If a manager is absent at kickoff time, their last valid saved lineup is used automatically.</p>
                  </div>
                  <span className="chip chip-muted">{lobby?.home?.ready && lobby?.away?.ready ? "Both ready" : "Waiting"}</span>
                </div>
                <div className="p-5 md:p-6 grid gap-6 md:grid-cols-2">
                  {[{ side: "home" as const, team: lobby?.home, club: home }, { side: "away" as const, team: lobby?.away, club: away }].map(({ side, team, club }) => (
                    <div key={side} className="rounded-xl border border-white/8 bg-black/20 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-display text-[11px] uppercase tracking-[0.16em] text-[#f5c86a]">{club.name}</p>
                          <p className="mt-1 text-[12px] text-[#98a6b3]">{team?.managerName || "No manager"} · {team?.isOnline ? "Online" : "Offline"}</p>
                        </div>
                        <span className={`chip ${team?.ready ? "chip-green" : "chip-muted"}`}>{team?.ready ? "Ready" : "Not ready"}</span>
                      </div>
                      <div className="mt-4 space-y-2 text-sm">
                        <div className="flex justify-between gap-3"><span className="text-[#8d99a6]">Formation</span><span className="text-[#eef3f7] font-semibold">{team?.formation || "4-3-3"}</span></div>
                        <div className="flex justify-between gap-3"><span className="text-[#8d99a6]">Saved lineup</span><span className={team?.hasValidLineup ? "text-[#9de7c8]" : "text-[#ffb0aa]"}>{team?.hasValidLineup ? "Valid" : "Missing / invalid"}</span></div>
                        <div className="flex justify-between gap-3"><span className="text-[#8d99a6]">Starters</span><span className="text-[#eef3f7]">{team?.starters?.length ?? 0}</span></div>
                        <div className="flex justify-between gap-3"><span className="text-[#8d99a6]">Bench</span><span className="text-[#eef3f7]">{team?.bench?.length ?? 0}</span></div>
                      </div>
                      <div className="mt-4">
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[#8d99a6] mb-2">Starting XI</p>
                        <div className="space-y-1.5 max-h-56 overflow-auto pr-1">
                          {(team?.starters || []).length === 0 ? <p className="text-[12px] text-[#7f8b97]">No saved starting XI.</p> : (team.starters || []).map((p: any) => (
                            <div key={p.playerId} className="flex items-center justify-between rounded-lg border border-white/6 bg-white/[0.02] px-3 py-2">
                              <span className="text-[12px] text-[#e8eef3]">{p.name}</span>
                              <span className="text-[10px] text-[#8d99a6]">{p.position} · {p.ovr}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-6">
              <div className="panel rounded-2xl p-5">
                <p className="section-kicker">Pre-match checklist</p>
                <ul className="mt-4 space-y-2 text-sm leading-6 text-[#b8c4cf]">
                  <li>• Set your formation, starting XI, bench, and tactics on the Lineup page.</li>
                  <li>• Save your lineup. The last valid saved lineup is used at kickoff.</li>
                  <li>• Confirm readiness when you are prepared.</li>
                  <li>• If both managers are ready near kickoff, the match starts automatically.</li>
                  <li>• If a manager is absent at scheduled kickoff, their last valid saved lineup is used.</li>
                  <li>• If no valid saved lineup exists, kickoff is rescheduled (no silent XI generation).</li>
                </ul>
              </div>
              <div className="panel rounded-2xl p-5">
                <p className="section-kicker">Fixture info</p>
                <div className="mt-4 space-y-3 text-sm">
                  <div className="flex justify-between gap-3"><span className="text-[#8d99a6]">Matchweek</span><span className="text-[#f3f6f8] font-semibold">{match.matchweek ?? "-"}</span></div>
                  <div className="flex justify-between gap-3"><span className="text-[#8d99a6]">Scheduled kickoff</span><span className="text-[#f3f6f8] font-semibold">{lobby?.match?.scheduledKickoffAt ? new Date(lobby.match.scheduledKickoffAt).toLocaleString() : "TBD"}</span></div>
                  <div className="flex justify-between gap-3"><span className="text-[#8d99a6]">Your role</span><span className="text-[#f3f6f8] font-semibold">{data.role === "spectator" ? "Spectator" : data.role === "home" ? "Home manager" : "Away manager"}</span></div>
                </div>
              </div>
              <div className="panel rounded-2xl p-5">
                <p className="section-kicker">Preparation</p>
                <p className="mt-3 text-sm leading-7 text-[#98a6b3]">Use the Lineup page to choose formation, tactics, starters, and bench. Changes are saved to your club and locked into a snapshot at kickoff.</p>
                <div className="mt-4 flex gap-3 flex-wrap">
                  <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/lineup")}>Open lineup</button>
                  <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard/fixtures")}>All fixtures</button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_460px]">
            <div className="space-y-6">
              <div className="panel panel-accent-top rounded-2xl p-6 md:p-8">
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <ClubBadge abbreviation={home.abbreviation} primaryColor={home.primaryColor} secondaryColor={home.secondaryColor} accentColor={home.accentColor} shape={home.badgeShape} size="md" />
                    <div className="min-w-0">
                      <p className={`font-display text-xl md:text-2xl font-700 uppercase truncate ${data.role === "home" ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{home.name}</p>
                      <p className="text-[12px] text-[#8d99a6]">{home.formation}{data.role === "home" ? " · Your club" : ""}</p>
                    </div>
                  </div>

                  <div className="px-4 text-center">
                    <p className="font-display text-5xl md:text-6xl font-800 text-[#f5c86a] tabular-nums">{match.homeGoals} - {match.awayGoals}</p>
                    <p className="mt-2 text-[11px] uppercase tracking-[0.18em] text-[#8d99a6]">
                      {match.status === "LIVE" ? `Minute ${match.currentMinute}` : match.status === "PLAYED" ? "Full time" : "Scheduled"}
                      {match.matchweek ? ` · MW ${match.matchweek}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 min-w-0 flex-1 justify-end">
                    <div className="min-w-0 text-right">
                      <p className={`font-display text-xl md:text-2xl font-700 uppercase truncate ${data.role === "away" ? "text-[#f5d37a]" : "text-[#f3f6f8]"}`}>{away.name}</p>
                      <p className="text-[12px] text-[#8d99a6]">{data.role === "away" ? "Your club · " : ""}{away.formation}</p>
                    </div>
                    <ClubBadge abbreviation={away.abbreviation} primaryColor={away.primaryColor} secondaryColor={away.secondaryColor} accentColor={away.accentColor} shape={away.badgeShape} size="md" />
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div className="stat-block"><p className="stat-label">Possession</p><p className="stat-value mt-2 text-2xl">{match.homePossession}% <span className="text-[#6f7c8a] text-base">/ {match.awayPossession}%</span></p></div>
                  <div className="stat-block"><p className="stat-label">Shots</p><p className="stat-value mt-2 text-2xl">{match.homeShots} <span className="text-[#6f7c8a] text-base">/ {match.awayShots}</span></p></div>
                  <div className="stat-block"><p className="stat-label">On target</p><p className="stat-value mt-2 text-2xl">{match.homeOnTarget} <span className="text-[#6f7c8a] text-base">/ {match.awayOnTarget}</span></p></div>
                  <div className="stat-block"><p className="stat-label">xG</p><p className="stat-value mt-2 text-2xl">{data.report?.keyStats?.homeXg ?? "-"} <span className="text-[#6f7c8a] text-base">/ {data.report?.keyStats?.awayXg ?? "-"}</span></p></div>
                </div>

                <div className="mt-5 flex flex-wrap gap-3">
                  <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => void load()} disabled={busy !== null}>Refresh</button>
                  {match.status === "LIVE" && data.role !== "spectator" && (
                    <>
                      <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => setShowTactics((v) => !v)}>{showTactics ? "Hide tactics" : "Change tactics (mid-match)"}</button>
                      <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => void matchAction("finish")} disabled={busy !== null}>{busy === "finish" ? "Finishing..." : "Finish match now"}</button>
                    </>
                  )}
                  {match.status === "LIVE" && data.role === "spectator" && (
                    <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => void matchAction("advance")} disabled={busy !== null}>{busy === "advance" ? "Advancing..." : "Advance"}</button>
                  )}
                </div>
              </div>

              {showTactics && data.role !== "spectator" && (
                <div className="panel rounded-2xl p-5 md:p-6">
                  <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between border-b border-white/8 pb-5">
                    <div>
                      <p className="section-kicker">Mid-match tactics</p>
                      <h2 className="font-display mt-2 text-2xl font-700 uppercase text-[#f3f6f8]">Change your instructions</h2>
                      <p className="mt-2 text-sm text-[#98a6b3]">Save tactics during a live match. The simulation uses your latest saved tactics for the next minutes.</p>
                    </div>
                    <div className="flex gap-2">
                      <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => { setTactics({ ...DEFAULT_TACTICS }); setTacticsDirty(true); }}>Reset defaults</button>
                      <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={saveTactics} disabled={savingTactics}>{savingTactics ? "Saving..." : "Save tactics"}</button>
                    </div>
                  </div>
                  <div className="mt-5 grid gap-4 md:grid-cols-2">
                    {TACTIC_GROUPS.map((group) => {
                      const options = TACTIC_OPTIONS.filter((o) => o.group === group.id);
                      const current = tactics[group.id] || DEFAULT_TACTICS[group.id];
                      const selected = options.find((o) => o.id === current);
                      return (
                        <div key={group.id} className="rounded-xl border border-white/8 bg-black/20 p-4">
                          <p className="font-display text-[11px] tracking-[0.16em] text-[#f5c86a] uppercase">{group.label}</p>
                          <select className="input-field mt-2" value={current} onChange={(e) => { setTactics((prev) => normalizeTactics({ ...prev, [group.id]: e.target.value })); setTacticsDirty(true); }}>
                            {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                          </select>
                          <p className="mt-2 text-[11px] text-[#98a6b3]">{selected?.description || ""}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="panel rounded-2xl overflow-hidden">
                <div className="surface-header">
                  <div>
                    <p className="section-kicker">Match Centre</p>
                    <p className="mt-1 text-sm text-[#98a6b3]">{match.status === "LIVE" ? "Live feed, stats, lineups and ratings update as the match is simulated." : "Final match record, stats and player ratings."}</p>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {(["commentary","stats","lineups","ratings"] as const).map((t) => (
                      <button key={t} className={`px-3 py-2 rounded-lg text-[11px] font-semibold uppercase tracking-[0.12em] border ${tab===t?"bg-[#f5c86a]/15 border-[#f5c86a]/35 text-[#f5d37a]":"bg-white/[0.03] border-white/10 text-[#a7b3bf] hover:text-[#f3f6f8]"}`} onClick={() => setTab(t)}>{t}</button>
                    ))}
                  </div>
                </div>

                {tab === "commentary" && (
                  <div className="divide-y divide-white/6 max-h-[760px] overflow-auto">
                    {events.length === 0 ? (
                      <div className="p-6 text-sm text-[#8d99a6]">No events yet. The match will appear here once it starts.</div>
                    ) : events.map((e: any, idx: number) => {
                      const isGoal = e.type === "goal";
                      const isMajor = ["goal", "yellow_card", "red_card", "half_time", "full_time", "tactic_change", "substitution"].includes(e.type);
                      return (
                        <div key={`${e.seq ?? idx}-${e.minute}-${e.type}-${idx}`} className={`px-5 py-4 flex gap-4 ${isGoal ? "bg-[#f5c86a]/[0.06]" : ""}`}>
                          <div className="w-14 shrink-0">
                            <div className={`font-display text-sm font-700 ${isMajor ? "text-[#f5c86a]" : "text-[#8d99a6]"}`}>{e.minute}'</div>
                            <div className="text-[10px] uppercase tracking-[0.08em] text-[#6f7c8a] mt-1">{eventIcon(e.type)}</div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              {e.teamName && <span className={`text-[10px] uppercase tracking-[0.12em] ${e.club === "home" ? "text-[#d7dde3]" : e.club === "away" ? "text-[#d7dde3]" : "text-[#8d99a6]"}`}>{e.teamName}</span>}
                              {e.type === "goal" && e.scoreAfter && <span className="chip chip-gold">{e.scoreAfter.home}-{e.scoreAfter.away}</span>}
                              {e.tag && <span className="text-[10px] uppercase tracking-[0.1em] text-[#7f8b97]">{String(e.tag).replace(/_/g, " ")}</span>}
                            </div>
                            <p className={`mt-1 text-sm leading-6 ${isMajor ? "text-[#f3f6f8]" : "text-[#b8c4cf]"}`}>{e.text}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {tab === "stats" && (
                  <div className="p-5 md:p-6">
                    <div className="space-y-4">
                      {[
                        { label: "Possession", h: match.homePossession, a: match.awayPossession, suffix: "%" },
                        { label: "Shots", h: match.homeShots, a: match.awayShots },
                        { label: "On target", h: match.homeOnTarget, a: match.awayOnTarget },
                        { label: "xG", h: data.report?.keyStats?.homeXg ?? 0, a: data.report?.keyStats?.awayXg ?? 0 },
                        { label: "Passes", h: data.report?.keyStats?.homePasses ?? 0, a: data.report?.keyStats?.awayPasses ?? 0 },
                        { label: "Passes completed", h: data.report?.keyStats?.homePassesCompleted ?? 0, a: data.report?.keyStats?.awayPassesCompleted ?? 0 },
                        { label: "Tackles", h: data.report?.keyStats?.homeTackles ?? 0, a: data.report?.keyStats?.awayTackles ?? 0 },
                        { label: "Interceptions", h: data.report?.keyStats?.homeInterceptions ?? 0, a: data.report?.keyStats?.awayInterceptions ?? 0 },
                        { label: "Saves", h: data.report?.keyStats?.homeSaves ?? 0, a: data.report?.keyStats?.awaySaves ?? 0 },
                        { label: "Corners", h: data.report?.keyStats?.homeCorners ?? 0, a: data.report?.keyStats?.awayCorners ?? 0 },
                        { label: "Fouls", h: data.report?.keyStats?.homeFouls ?? 0, a: data.report?.keyStats?.awayFouls ?? 0 },
                        { label: "Yellow cards", h: data.report?.keyStats?.homeYellowCards ?? 0, a: data.report?.keyStats?.awayYellowCards ?? 0 },
                      ].map((row) => {
                        const total = Math.max(1, Number(row.h) + Number(row.a));
                        const hp = (Number(row.h) / total) * 100;
                        return (
                          <div key={row.label}>
                            <div className="flex items-center justify-between text-[12px] text-[#d8e1ea] mb-1.5">
                              <span className="font-semibold">{row.h}{row.suffix || ""}</span>
                              <span className="text-[#8d99a6] uppercase tracking-[0.1em] text-[10px]">{row.label}</span>
                              <span className="font-semibold">{row.a}{row.suffix || ""}</span>
                            </div>
                            <div className="h-2 rounded-full bg-white/8 overflow-hidden flex">
                              <div className="h-full bg-[#f5c86a]" style={{ width: `${hp}%` }} />
                              <div className="h-full bg-[#7ee6c3]" style={{ width: `${100 - hp}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {tab === "lineups" && (
                  <div className="p-5 md:p-6 grid gap-6 md:grid-cols-2">
                    {[{ club: home, side: "home" as const }, { club: away, side: "away" as const }].map(({ club, side }) => {
                      const clubId = club.id;
                      const squad = (data.squads || []).filter((p: any) => p.clubId === clubId);
                      const live = (data as any).liveLineup;
                      const onPitchIds: string[] = live ? (side === "home" ? live.homeOnPitch : live.awayOnPitch) : [];
                      const benchIds: string[] = live ? (side === "home" ? live.homeBench : live.awayBench) : [];
                      const starters = onPitchIds.length > 0 ? onPitchIds.map((id) => squad.find((p: any) => p.playerId === id)).filter(Boolean) : squad.filter((p: any) => p.isStarter);
                      const bench = benchIds.length > 0 ? benchIds.map((id) => squad.find((p: any) => p.playerId === id)).filter(Boolean) : squad.filter((p: any) => !p.isStarter);
                      return (
                        <div key={clubId}>
                          <p className="font-display text-[11px] uppercase tracking-[0.16em] text-[#f5c86a]">{club.name}</p>
                          <p className="mt-1 text-[11px] text-[#8d99a6]">On pitch</p>
                          <div className="mt-2 space-y-1.5">
                            {starters.length === 0 ? <p className="text-sm text-[#8d99a6]">No squad snapshot.</p> : starters.map((p: any) => (
                              <div key={p.playerId} className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2">
                                <span className="text-sm text-[#e8eef3]">{p.playerName}</span>
                                <span className="text-[11px] text-[#8d99a6]">{p.position} · {p.ovr}</span>
                              </div>
                            ))}
                          </div>
                          <p className="mt-4 text-[11px] text-[#8d99a6]">Bench</p>
                          <div className="mt-2 space-y-1.5">
                            {bench.length === 0 ? <p className="text-sm text-[#7f8b97]">No bench data.</p> : bench.map((p: any) => (
                              <div key={p.playerId} className="flex items-center justify-between rounded-lg border border-white/6 bg-black/15 px-3 py-2">
                                <span className="text-sm text-[#c8d3dd]">{p.playerName}</span>
                                <span className="text-[11px] text-[#7f8b97]">{p.position} · {p.ovr}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {tab === "ratings" && (
                  <div className="p-5 md:p-6 overflow-auto">
                    {(() => {
                      const stats = (data.playerStats && data.playerStats.length > 0 ? data.playerStats : (data.report?.playerStats || [])) as any[];
                      const homeStats = stats.filter((s) => s.clubId === home.id).sort((a,b) => (b.rating ?? 0) - (a.rating ?? 0));
                      const awayStats = stats.filter((s) => s.clubId === away.id).sort((a,b) => (b.rating ?? 0) - (a.rating ?? 0));
                      const renderTable = (title: string, rows: any[]) => (
                        <div>
                          <p className="font-display text-[11px] uppercase tracking-[0.16em] text-[#f5c86a] mb-3">{title}</p>
                          {rows.length === 0 ? <p className="text-sm text-[#8d99a6]">No ratings yet.</p> : (
                            <div className="overflow-auto">
                              <table className="w-full text-[12px]">
                                <thead><tr className="text-[#8d99a6] text-left border-b border-white/8">
                                  <th className="py-2 pr-2">Player</th><th className="py-2 pr-2">Pos</th><th className="py-2 pr-2">Min</th><th className="py-2 pr-2">G</th><th className="py-2 pr-2">A</th><th className="py-2 pr-2">SOT</th><th className="py-2 pr-2">P</th><th className="py-2 pr-2">T</th><th className="py-2 pr-2">Sv</th><th className="py-2">Rat</th>
                                </tr></thead>
                                <tbody>
                                  {rows.map((r: any) => (
                                    <tr key={r.playerId} className="border-b border-white/5 text-[#dbe3ea]">
                                      <td className="py-2 pr-2">{r.playerName}</td>
                                      <td className="py-2 pr-2 text-[#98a6b3]">{r.position}</td>
                                      <td className="py-2 pr-2">{r.minutes}</td>
                                      <td className="py-2 pr-2">{r.goals}</td>
                                      <td className="py-2 pr-2">{r.assists}</td>
                                      <td className="py-2 pr-2">{r.shotsOnTarget}</td>
                                      <td className="py-2 pr-2">{r.passesCompleted}/{r.passesAttempted}</td>
                                      <td className="py-2 pr-2">{r.tackles}</td>
                                      <td className="py-2 pr-2">{r.saves}</td>
                                      <td className="py-2 font-semibold text-[#f5d37a]">{Number(r.rating).toFixed(1)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                      return <div className="space-y-8">{renderTable(home.name, homeStats)}{renderTable(away.name, awayStats)}</div>;
                    })()}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-6">
              <div className="panel rounded-2xl p-5">
                <p className="section-kicker">Match Summary</p>
                <p className="mt-3 text-sm leading-7 text-[#d5dde5]">{data.report?.summary || "The match summary will appear as the simulation progresses."}</p>
                {data.report?.manOfMatch && (
                  <div className="mt-5 rounded-xl border border-[#f5c86a]/20 bg-[#f5c86a]/[0.05] p-4">
                    <p className="stat-label">Man of the match</p>
                    <p className="mt-2 font-display text-2xl font-700 uppercase text-[#f3f6f8]">{data.report.manOfMatch.name}</p>
                    <p className="mt-1 text-sm text-[#d8c68f]">{data.report.manOfMatch.clubName}</p>
                    <p className="mt-2 text-[12px] text-[#bcae87]">{data.report.manOfMatch.reason}{(data.report.manOfMatch as any).rating ? ` · ${Number((data.report.manOfMatch as any).rating).toFixed(1)} rating` : ""}</p>
                  </div>
                )}
              </div>

              {data.role !== "spectator" && match.status === "LIVE" && (
                <div className="panel rounded-2xl p-5">
                  <p className="section-kicker">Substitution</p>
                  <p className="mt-2 text-sm text-[#98a6b3]">Queue a substitution. It will be applied on the next simulated minute (max 5 per team).</p>
                  {(() => {
                    const myClubId = data.myClubId;
                    const squad = (data.squads || []).filter((p: any) => p.clubId === myClubId);
                    const live = (data as any).liveLineup;
                    const onPitchIds: string[] = live ? (data.role === "home" ? live.homeOnPitch : live.awayOnPitch) : squad.filter((p:any)=>p.isStarter).map((p:any)=>p.playerId);
                    const benchIds: string[] = live ? (data.role === "home" ? live.homeBench : live.awayBench) : squad.filter((p:any)=>!p.isStarter).map((p:any)=>p.playerId);
                    const onPitch = onPitchIds.map((id) => squad.find((p:any)=>p.playerId===id)).filter(Boolean);
                    const bench = benchIds.map((id) => squad.find((p:any)=>p.playerId===id)).filter(Boolean);
                    const used = live ? (data.role === "home" ? live.homeSubsUsed : live.awaySubsUsed) : 0;
                    return (
                      <div className="mt-4 space-y-3">
                        <p className="text-[11px] text-[#8d99a6]">Subs used: <span className="text-[#f3f6f8] font-semibold">{used} / 5</span></p>
                        <div>
                          <label className="stat-label">Player off</label>
                          <select className="input-field mt-1.5" value={subOut} onChange={(e) => setSubOut(e.target.value)}>
                            <option value="">Select player on pitch</option>
                            {onPitch.map((p: any) => <option key={p.playerId} value={p.playerId}>{p.playerName} ({p.position} · {p.ovr})</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="stat-label">Player on</label>
                          <select className="input-field mt-1.5" value={subIn} onChange={(e) => setSubIn(e.target.value)}>
                            <option value="">Select bench player</option>
                            {bench.map((p: any) => <option key={p.playerId} value={p.playerId}>{p.playerName} ({p.position} · {p.ovr})</option>)}
                          </select>
                        </div>
                        <button className="btn-primary w-full px-4 py-2.5 text-[12px]" disabled={subBusy || !subOut || !subIn} onClick={() => void submitSubstitution()}>{subBusy ? "Queueing..." : "Queue substitution"}</button>
                        {(data.pendingCommands || []).length > 0 && (
                          <div className="mt-3 rounded-lg border border-white/8 bg-black/20 p-3">
                            <p className="text-[10px] uppercase tracking-[0.12em] text-[#8d99a6]">Pending commands</p>
                            {(data.pendingCommands || []).slice(0,5).map((c: any) => (
                              <p key={c.id} className="mt-1 text-[12px] text-[#d5dde5]">{c.type} · {c.status}</p>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

              <div className="panel rounded-2xl p-5">
                <p className="section-kicker">Match Stats</p>
                <div className="mt-4 space-y-4">
                  {[
                    { label: "Possession", h: match.homePossession, a: match.awayPossession, suffix: "%" },
                    { label: "Shots", h: match.homeShots, a: match.awayShots },
                    { label: "On target", h: match.homeOnTarget, a: match.awayOnTarget },
                    { label: "Corners", h: data.report?.keyStats?.homeCorners ?? 0, a: data.report?.keyStats?.awayCorners ?? 0 },
                    { label: "Fouls", h: data.report?.keyStats?.homeFouls ?? 0, a: data.report?.keyStats?.awayFouls ?? 0 },
                    { label: "Yellow cards", h: data.report?.keyStats?.homeYellowCards ?? 0, a: data.report?.keyStats?.awayYellowCards ?? 0 },
                  ].map((row) => {
                    const total = Math.max(1, Number(row.h) + Number(row.a));
                    const hp = (Number(row.h) / total) * 100;
                    return (
                      <div key={row.label}>
                        <div className="flex items-center justify-between text-[12px] text-[#d8e1ea] mb-1.5">
                          <span className="font-semibold">{row.h}{row.suffix || ""}</span>
                          <span className="text-[#8d99a6] uppercase tracking-[0.1em] text-[10px]">{row.label}</span>
                          <span className="font-semibold">{row.a}{row.suffix || ""}</span>
                        </div>
                        <div className="h-2 rounded-full bg-white/8 overflow-hidden flex">
                          <div className="h-full bg-[#f5c86a]" style={{ width: `${hp}%` }} />
                          <div className="h-full bg-[#7ee6c3]" style={{ width: `${100 - hp}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="panel rounded-2xl p-5">
                <p className="section-kicker">How live matches work</p>
                <ul className="mt-4 space-y-2 text-sm leading-6 text-[#b8c4cf]">
                  <li>• Start a matchweek from the League Table (live mode).</li>
                  <li>• Matches simulate in timed minutes and auto-advance while viewed.</li>
                  <li>• Managers can change tactics mid-match; saved tactics apply on next simulated minutes.</li>
                  <li>• Managers can queue substitutions during a live match (max 5).</li>
                  <li>• Final score is recorded when the match reaches 90' and league standings update once.</li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

    </AppShell>
  );
}
