"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";

type YouthPlayer = {
  id: string;
  name: string;
  age: number;
  nationality: string;
  mainPosition: string;
  secondaryPosition: string;
  ovr: number;
  potential: number;
  playstyles: string[];
  myBid: { id: string; amount: number; status: string } | null;
};

type Season = {
  id: string;
  name: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
  biddingPointsDefault: number;
  biddingOpen: boolean;
};

function playstyleLabel(id: string): string {
  return id.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

export default function YouthCampPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [season, setSeason] = useState<Season | null>(null);
  const [players, setPlayers] = useState<YouthPlayer[]>([]);
  const [balance, setBalance] = useState<number>(0);
  const [defaultPoints, setDefaultPoints] = useState<number>(0);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState("");
  const [sort, setSort] = useState("ovr_desc");

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/youth-camp", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === "NO_CLUB") { router.push("/servers"); return; }
        throw new Error(json.error || "Failed to load youth camp.");
      }
      setSeason(json.season || null);
      setPlayers(json.players || []);
      setBalance(json.budget?.points ?? 0);
      setDefaultPoints(json.budget?.total ?? json.season?.biddingPointsDefault ?? 0);
    } catch (e: any) {
      setError(e.message || "Failed to load youth camp.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => {
    let list = [...players];
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      list = list.filter((p) => p.name.toLowerCase().includes(needle) || p.nationality.toLowerCase().includes(needle));
    }
    if (pos) list = list.filter((p) => p.mainPosition === pos || p.secondaryPosition === pos);
    list.sort((a, b) => {
      if (sort === "ovr_desc") return b.ovr - a.ovr || b.potential - a.potential || a.age - b.age;
      if (sort === "ovr_asc") return a.ovr - b.ovr || a.age - b.age;
      if (sort === "potential_desc") return b.potential - a.potential || b.ovr - a.ovr;
      if (sort === "age_asc") return a.age - b.age || b.ovr - a.ovr;
      if (sort === "name_asc") return a.name.localeCompare(b.name);
      return 0;
    });
    return list;
  }, [players, q, pos, sort]);

  async function attemptBid(player: YouthPlayer) {
    // Bidding is closed in this release; the server also rejects.
    setNotice(null);
    try {
      const res = await fetch("/api/youth-camp/bid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId: player.id, amount: 1 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ type: "err", text: json.error || "Bidding is not available." });
        return;
      }
      // Should not happen while closed.
      setNotice({ type: "err", text: "Unexpected response. Please refresh." });
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Bidding is not available." });
    }
  }

  const biddingOpen = !!season?.biddingOpen;

  return (
    <AppShell active="youth-camp">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="rounded-2xl border border-[#f5c86a]/20 bg-gradient-to-br from-[#1a160f] via-[#12171d] to-[#0d1412] p-6 md:p-8 shadow-[0_20px_60px_rgba(0,0,0,0.35)]">
          <div className="flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <p className="font-display text-[11px] tracking-[0.3em] text-[#f5c86a] uppercase">Seasonal recruitment</p>
              <h1 className="font-display mt-3 text-5xl md:text-6xl font-800 uppercase tracking-[0.01em] text-[#f6f8fa]">Youth Camp</h1>
              <div className="mt-4 inline-flex items-center gap-3 rounded-md border border-[#f5c86a]/30 bg-[#f5c86a]/[0.08] px-4 py-2">
                <span className="inline-block h-2 w-2 rounded-full bg-[#f5c86a] animate-pulse" />
                <p className="font-display text-sm font-700 tracking-[0.18em] text-[#f5d37a] uppercase">Youth Camp — Opening Soon</p>
              </div>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-[#a7b3bf]">
                Scout the next generation before the bidding window opens. This season features 70 youth prospects. Each club has a fixed bidding-point balance for the season.
                Bidding is currently closed and no bids can be submitted yet.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:min-w-[520px]">
              <div className="metric-card">
                <p className="metric-label">Season</p>
                <p className="metric-value text-[1.2rem]">{season?.name || "—"}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Status</p>
                <p className="metric-value text-[1.2rem] text-[#f5c86a]">{season?.status || "—"}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Your points</p>
                <p className="metric-value text-[#7ee6c3]">{balance}</p>
                <p className="metric-sub">of {defaultPoints} season points</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Prospects</p>
                <p className="metric-value">{players.length}</p>
                <p className="metric-sub">70 per season</p>
              </div>
            </div>
          </div>
        </div>

        {notice && (
          <div className={`mt-5 rounded-lg border px-4 py-3 text-sm ${notice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] text-[#ffbfba]"}`}>
            {notice.text}
          </div>
        )}
        {error && <div className="mt-5 rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">{error}</div>}

        <div className="mt-6 panel rounded-2xl p-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <input className="input-field xl:col-span-2" placeholder="Search player or nationality..." value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input-field" value={pos} onChange={(e) => setPos(e.target.value)}>
              <option value="">All positions</option>
              {["GK","LB","CB","RB","CDM","CM","CAM","LW","RW","ST"].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="input-field" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="ovr_desc">OVR (high to low)</option>
              <option value="potential_desc">Potential (high to low)</option>
              <option value="age_asc">Age (youngest)</option>
              <option value="name_asc">Name A-Z</option>
              <option value="ovr_asc">OVR (low to high)</option>
            </select>
            <div className="flex items-center justify-between gap-3 rounded-md border border-white/8 bg-black/20 px-3 py-2">
              <span className="text-[11px] tracking-[0.12em] text-[#8d99a6] uppercase">Bidding</span>
              <span className={`text-[11px] font-700 tracking-[0.12em] uppercase ${biddingOpen ? "text-[#7ee6c3]" : "text-[#f5c86a]"}`}>{biddingOpen ? "Open" : "Closed"}</span>
            </div>
          </div>
          <p className="mt-3 text-xs text-[#8d99a6]">Showing {filtered.length} of {players.length} youth prospects. Detailed attributes remain private; playstyle indicators are public scouting signals.</p>
        </div>

        {loading ? (
          <div className="mt-10 panel rounded-2xl p-10 text-center"><div className="spinner mx-auto" /><p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading youth camp</p></div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {filtered.map((p) => (
              <div key={p.id} className="player-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="player-ovr">{p.ovr}</div>
                    <div>
                      <p className="font-display text-lg font-700 uppercase tracking-[0.02em] text-[#f3f6f8]">{p.name}</p>
                      <p className="mt-1 text-[12px] text-[#95a3af]">{p.nationality}</p>
                    </div>
                  </div>
                  <span className="rounded px-2 py-1 text-[10px] font-700 tracking-[0.1em] uppercase bg-[#f5c86a]/10 text-[#f5d37a] border border-[#f5c86a]/20">
                    Youth
                  </span>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="pos-badge">{p.mainPosition}</span>
                  <span className="pos-badge">{p.secondaryPosition}</span>
                  <span className="pos-badge">Age {p.age}</span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg border border-white/8 bg-black/20 p-3">
                    <p className="text-[10px] tracking-[0.14em] text-[#8d99a6] uppercase">OVR</p>
                    <p className="mt-1 font-display text-xl font-700 text-[#f3f6f8]">{p.ovr}</p>
                  </div>
                  <div className="rounded-lg border border-white/8 bg-black/20 p-3">
                    <p className="text-[10px] tracking-[0.14em] text-[#8d99a6] uppercase">Potential</p>
                    <p className="mt-1 font-display text-xl font-700 text-[#7ee6c3]">{p.potential}</p>
                  </div>
                </div>

                <div className="mt-4">
                  <p className="text-[10px] tracking-[0.14em] text-[#8d99a6] uppercase">Playstyles</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {p.playstyles.length > 0 ? p.playstyles.map((s) => (
                      <span key={s} className="rounded border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] text-[#d7e1ea]">{playstyleLabel(s)}</span>
                    )) : <span className="text-[12px] text-[#7f8c98]">No standout playstyle yet</span>}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-[#8d99a6]">
                    {p.myBid ? `Your bid: ${p.myBid.amount} pts` : "No bid placed"}
                  </p>
                  <button
                    className="btn-secondary px-3 py-2 text-[11px] opacity-70"
                    disabled={!biddingOpen}
                    onClick={() => { void attemptBid(p); }}
                    title={biddingOpen ? "Place bid" : "Bidding opens soon"}
                  >
                    {biddingOpen ? "Place bid" : "Bidding closed"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
