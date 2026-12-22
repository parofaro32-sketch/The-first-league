"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";
import { AppShell } from "@/components/AppShell";
import { parseMoneyInput, formatMoney } from "@/lib/money";

type Listing = {
  id: string;
  status: string;
  createdAt: string;
  player: {
    id: string;
    name: string;
    age: number;
    nationality: string;
    ovr: number;
    potential: number;
    mainPosition: string;
    secondaryPosition: string;
    playstyles?: string[];
    // hidden attributes intentionally not exposed
  };
  sellerClub: { id: string; name: string; abbreviation: string; primaryColor: string; secondaryColor: string; accentColor: string; badgeShape: string };
  isMine: boolean;
  activeOfferCount: number;
  hasActiveOfferFromMe: boolean;
};

type Offer = {
  id: string;
  listingId: string;
  listingStatus: string;
  status: string;
  fee: number;
  createdAt: string;
  updatedAt: string;
  player: { id: string; name: string; age: number; ovr: number; potential: number; mainPosition: string; secondaryPosition: string; nationality: string; playstyles?: string[] };
  buyerClub: { id: string; name: string; abbreviation: string };
  sellerClub: { id: string; name: string; abbreviation: string };
  buyerManagerName: string;
  sellerManagerName: string;
  isBuyer: boolean;
  isSeller: boolean;
  latestContractOffer: {
    id: string; weeklyWage: number; signingBonus: number; guaranteedMatches: number; contractLength: number; squadRole: string; status: string; evaluationReason: string | null; evaluationScore: number | null; createdAt: string;
  } | null;
};

type HistoryItem = {
  id: string; playerId: string; playerName: string; fromClubId: string; fromClubName: string; toClubId: string; toClubName: string; fee: number; createdAt: string; isMine: boolean;
};

type MyClub = { id: string; name: string; abbreviation: string; budget: number };

function money(n: number) { return formatMoney(n); }
function parsedPreview(v: string): string | null { const n = parseMoneyInput(v); return n === null ? null : formatMoney(n); }

export default function TransfersPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"market" | "incoming" | "outgoing" | "history">("market");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<"transient" | "no_session" | "no_club" | "other">("other");
  const [myClub, setMyClub] = useState<MyClub | null>(null);
  const [serverName, setServerName] = useState("");
  const [listings, setListings] = useState<Listing[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // filters
  const [q, setQ] = useState("");
  const [pos, setPos] = useState("");
  const [sort, setSort] = useState("ovr_desc");

  // make offer modal
  const [offerTarget, setOfferTarget] = useState<Listing | null>(null);
  const [feeInput, setFeeInput] = useState("");

  // contract modal
  const [contractTarget, setContractTarget] = useState<Offer | null>(null);
  const [weeklyWage, setWeeklyWage] = useState("50000");
  const [signingBonus, setSigningBonus] = useState("100000");
  const [guaranteedMatches, setGuaranteedMatches] = useState("20");
  const [contractLength, setContractLength] = useState("3");
  const [squadRole, setSquadRole] = useState("starter");

  // list-player modal
  const [listModalOpen, setListModalOpen] = useState(false);
  const [myPlayers, setMyPlayers] = useState<any[]>([]);
  const [myPlayersLoading, setMyPlayersLoading] = useState(false);

  const inFlightRef = useRef(false);
  const hasLoadedRef = useRef(false);
  const mountedRef = useRef(true);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const myClubRef = useRef<MyClub | null>(null);

  // Keep filter refs so load() can be stable (no refetch on every keystroke).
  const qRef = useRef(q);
  const posRef = useRef(pos);
  const sortRef = useRef(sort);
  useEffect(() => { qRef.current = q; }, [q]);
  useEffect(() => { posRef.current = pos; }, [pos]);
  useEffect(() => { sortRef.current = sort; }, [sort]);
  useEffect(() => { myClubRef.current = myClub; }, [myClub]);

  const load = useCallback(async (opts?: { silent?: boolean; retry?: number }) => {
    const silent = !!opts?.silent;
    const retry = opts?.retry ?? 0;
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (!silent) setError(null);

    const scheduleRetry = (ms: number, nextRetry: number) => {
      if (!mountedRef.current) return;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(() => { void load({ silent: hasLoadedRef.current, retry: nextRetry }); }, ms);
    };

    try {
      const params = new URLSearchParams();
      if (qRef.current.trim()) params.set("q", qRef.current.trim());
      if (posRef.current) params.set("position", posRef.current);
      if (sortRef.current) params.set("sort", sortRef.current);

      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 20000);
      const [marketRes, offersRes, histRes] = await Promise.all([
        fetch(`/api/transfer-market?${params.toString()}`, { cache: "no-store", signal: ac.signal }),
        fetch("/api/transfer-market/offers", { cache: "no-store", signal: ac.signal }),
        fetch("/api/transfer-market/history?scope=server", { cache: "no-store", signal: ac.signal }),
      ]).finally(() => clearTimeout(t));

      const marketJson = await marketRes.json().catch(() => ({} as any));

      if (!marketRes.ok) {
        // Transient server error: retry.
        if (marketRes.status >= 500 && retry < 4) {
          inFlightRef.current = false;
          scheduleRetry(800 * (retry + 1), retry + 1);
          return;
        }

        // Unauthorized: distinguish real no-session from transient auth failure.
        if (marketRes.status === 401) {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes ? await meRes.json().catch(() => ({} as any)) : null;

          if (meRes && meRes.ok && !meJson?.user) {
            if (mountedRef.current) {
              setError("Your session is not active. Please sign in again to continue.");
              setErrorKind("no_session");
              setLoading(false);
            }
            return;
          }

          if (meRes && meRes.ok && meJson?.user) {
            // Session is valid; this was a transient/race 401. Retry.
            if (retry < 4) {
              inFlightRef.current = false;
              scheduleRetry(700 * (retry + 1), retry + 1);
              return;
            }
            if (mountedRef.current) {
              setError("Temporary session check issue. Please retry.");
              setErrorKind("transient");
              setLoading(false);
            }
            return;
          }

          // /api/auth/me was transient/unreachable.
          if (retry < 4) {
            inFlightRef.current = false;
            scheduleRetry(900 * (retry + 1), retry + 1);
            return;
          }
          if (mountedRef.current) {
            setError("Could not confirm your session right now. Please retry.");
            setErrorKind("transient");
            setLoading(false);
          }
          return;
        }

        // No club.
        if (marketJson?.error === "NO_CLUB") {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes && meRes.ok ? await meRes.json().catch(() => ({} as any)) : null;

          if (meRes && meRes.ok && meJson?.user?.club) {
            // Auth says club exists but transfer API said NO_CLUB: transient.
            if (retry < 4) {
              inFlightRef.current = false;
              scheduleRetry(800 * (retry + 1), retry + 1);
              return;
            }
          }

          if (meRes && meRes.ok && meJson?.user && !meJson?.user?.club) {
            if (mountedRef.current) {
              setError("No club is linked to this account. Choose a club first.");
              setErrorKind("no_club");
              setLoading(false);
            }
            return;
          }

          // Unknown/transient.
          if (retry < 4) {
            inFlightRef.current = false;
            scheduleRetry(1000 * (retry + 1), retry + 1);
            return;
          }
          if (mountedRef.current) {
            setError("Your club could not be loaded right now. Please retry.");
            setErrorKind("transient");
            setLoading(false);
          }
          return;
        }

        // Other 4xx/5xx
        if (retry < 3) {
          inFlightRef.current = false;
          scheduleRetry(900 * (retry + 1), retry + 1);
          return;
        }
        throw new Error(marketJson?.error || "Failed to load transfer market.");
      }

      if (!mountedRef.current) return;
      setMyClub(marketJson.myClub);
      setServerName(marketJson.server?.name || "");
      setListings(marketJson.listings || []);

      if (offersRes.ok) {
        const o = await offersRes.json().catch(() => ({} as any));
        if (mountedRef.current) setOffers(o.offers || []);
      }
      if (histRes.ok) {
        const h = await histRes.json().catch(() => ({} as any));
        if (mountedRef.current) setHistory(h.history || []);
      }
      setError(null);
      setErrorKind("other");
      hasLoadedRef.current = true;
    } catch (e) {
      if (!mountedRef.current) return;
      // Keep last good data on screen; auto-retry silently.
      if (retry < 3) {
        inFlightRef.current = false;
        scheduleRetry(1200 * (retry + 1), retry + 1);
        return;
      }
      if (!hasLoadedRef.current) {
        setError(e instanceof Error ? e.message : "Failed to load transfer market.");
        setErrorKind("transient");
      } else {
        setNotice({ type: "err", text: "Transfer market refresh failed. Showing last data." });
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void load();
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [load]);

  // Refresh periodically so other managers' actions show up
  useEffect(() => {
    const t = setInterval(() => { void load({ silent: true }); }, 15000);
    return () => clearInterval(t);
  }, [load]);

  const incoming = useMemo(() => offers.filter((o) => o.isSeller), [offers]);
  const outgoing = useMemo(() => offers.filter((o) => o.isBuyer), [offers]);

  async function post(url: string, body: any) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 45000);
    let res: Response;
    try {
      res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ac.signal });
    } catch (e: any) {
      if (e?.name === "AbortError") throw new Error("Request timed out. Please try again.");
      throw e;
    } finally {
      clearTimeout(t);
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Request failed.");
    return json;
  }

  async function openListModal() {
    setListModalOpen(true);
    setMyPlayersLoading(true);
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setMyPlayers(json.players || []);
    } finally {
      setMyPlayersLoading(false);
    }
  }

  async function listPlayer(playerId: string) {
    setBusy("list:" + playerId);
    setNotice(null);
    try {
      await post("/api/transfer-market/list", { playerId });
      setNotice({ type: "ok", text: "Player listed on the transfer market." });
      setListModalOpen(false);
      await load();
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to list player." });
    } finally { setBusy(null); }
  }

  async function submitOffer() {
    if (!offerTarget) return;
    const fee = parseMoneyInput(feeInput);
    if (fee === null || fee <= 0) { setNotice({ type: "err", text: "Enter a valid offer amount (e.g. 500k, 2.5m, 1000000)." }); return; }
    setBusy("offer");
    setNotice(null);
    try {
      await post("/api/transfer-market/offers", { listingId: offerTarget.id, fee });
      setNotice({ type: "ok", text: `Offer of ${money(fee)} sent for ${offerTarget.player.name}.` });
      setOfferTarget(null);
      setFeeInput("");
      await load();
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to make offer." });
    } finally { setBusy(null); }
  }

  async function respondOffer(offerId: string, action: "accept" | "reject") {
    setBusy(offerId + action);
    setNotice(null);
    try {
      await post(`/api/transfer-market/offers/${offerId}/respond`, { action });
      setNotice({ type: "ok", text: action === "accept" ? "Offer accepted. The buyer can now submit a contract offer to the player." : "Offer rejected." });
      await load();
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to respond to offer." });
    } finally { setBusy(null); }
  }

  async function withdrawOffer(offerId: string) {
    setBusy(offerId + "withdraw");
    setNotice(null);
    try {
      await post(`/api/transfer-market/offers/${offerId}/withdraw`, {});
      setNotice({ type: "ok", text: "Offer withdrawn." });
      await load();
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to withdraw offer." });
    } finally { setBusy(null); }
  }

  async function submitContract() {
    if (!contractTarget) return;
    const wageVal = parseMoneyInput(weeklyWage);
    const bonusVal = parseMoneyInput(signingBonus);
    if (wageVal === null || wageVal <= 0) { setNotice({ type: "err", text: "Enter a valid weekly wage (e.g. 50k, 120000)." }); return; }
    if (bonusVal === null || bonusVal < 0) { setNotice({ type: "err", text: "Enter a valid signing bonus (e.g. 100k, 1m, 0)." }); return; }
    setBusy("contract");
    setNotice(null);
    try {
      const json = await post(`/api/transfer-market/offers/${contractTarget.id}/contract`, {
        weeklyWage: wageVal,
        signingBonus: bonusVal,
        guaranteedMatches: Number(guaranteedMatches),
        contractLength: Number(contractLength),
        squadRole,
      });
      if (json.accepted) {
        setNotice({ type: "ok", text: `Transfer completed. ${contractTarget.player.name} has joined ${myClub?.name || "your club"}.` });
        setContractTarget(null);
      } else if (json.decision === "COUNTER") {
        const c = json.evaluation?.counterOffer;
        const msg = c
          ? `${contractTarget.player.name} wants improved terms: ${money(c.weeklyWage)}/wk, ${money(c.signingBonus)} bonus, ${c.guaranteedMatches} guaranteed matches, ${c.contractLength} season(s), role ${c.squadRole}. ${json.evaluation?.summary || ""}`
          : `${contractTarget.player.name} asked for improved terms. ${json.evaluation?.summary || ""}`;
        setNotice({ type: "err", text: msg });
        if (c) {
          setWeeklyWage(String(c.weeklyWage));
          setSigningBonus(String(c.signingBonus));
          setGuaranteedMatches(String(c.guaranteedMatches));
          setContractLength(String(c.contractLength));
          setSquadRole(c.squadRole);
        }
        // Keep modal open so manager can adjust and resubmit.
      } else {
        const reasons = (json.evaluation?.reasons || []).join(" ");
        setNotice({ type: "err", text: `${contractTarget.player.name} rejected the contract. ${json.evaluation?.summary || reasons}` });
        setContractTarget(null);
      }
      await load();
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to submit contract offer." });
    } finally { setBusy(null); }
  }

  async function unlist(listingId: string) {
    setBusy("unlist" + listingId);
    setNotice(null);
    try {
      await post("/api/transfer-market/unlist", { listingId });
      setNotice({ type: "ok", text: "Player removed from transfer market." });
      await load();
    } catch (e: any) {
      setNotice({ type: "err", text: e.message || "Failed to unlist player." });
    } finally { setBusy(null); }
  }

  if (loading && !myClub) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="spinner mx-auto" />
          <p className="font-display mt-5 text-[12px] tracking-[0.24em] text-[#8d99a6] uppercase">Loading transfer market</p>
          <p className="mt-2 text-sm text-[#7f8c98]">Fetching listings and offers...</p>
        </div>
      </main>
    );
  }
  if (!myClub) {
    return (
      <main className="min-h-screen flex items-center justify-center px-5">
        <div className="panel max-w-lg rounded-2xl p-8 text-center">
          <p className="page-kicker justify-center">Transfer Market</p>
          <p className="font-display mt-4 text-3xl font-700 uppercase text-[#f3f6f8]">Transfer market unavailable</p>
          <p className="mt-3 text-sm leading-7 text-[#ffbfba]">{error || "Loading club data..."}</p>
          <div className="mt-6 flex justify-center gap-3 flex-wrap">
            <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => { setError(null); setLoading(true); void load({ retry: 0 }); }}>Retry</button>
            {errorKind === "no_session" ? (
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/login?next=/dashboard/transfers")}>Sign in</button>
            ) : errorKind === "no_club" ? (
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/servers")}>Choose a club</button>
            ) : (
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => router.push("/dashboard")}>Dashboard</button>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <AppShell active="transfers">
      <div className="mx-auto max-w-[1680px] px-5 py-6 md:px-8">
        <div className="page-hero">
          <div className="page-hero-inner">
            <div>
              <p className="page-kicker">Multiplayer Market</p>
              <h1 className="page-title mt-4 text-4xl sm:text-5xl md:text-6xl">Transfer Hub</h1>
              <p className="page-sub mt-4 max-w-2xl">
                Buy and sell players with other managers in {serverName}. Offers, contracts and payments are handled server-side and atomically.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3 min-w-0">
              <div className="stat-block">
                <p className="stat-label">Budget</p>
                <p className="stat-value stat-value-gold mt-2 text-2xl sm:text-[2rem]">{money(myClub.budget)}</p>
              </div>
              <div className="stat-block">
                <p className="stat-label">Listings</p>
                <p className="stat-value mt-2">{listings.length}</p>
              </div>
              <div className="stat-block">
                <p className="stat-label">Incoming</p>
                <p className="stat-value mt-2">{incoming.filter(o => o.status === "PENDING_SELLER").length}</p>
              </div>
            </div>
          </div>
        </div>

        {notice && (
          <div className={`mt-5 border px-4 py-3 text-sm ${notice.type === "ok" ? "border-[#f5c86a]/25 bg-[#f5c86a]/[0.06] text-[#f3e7c4]" : "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"}`}>
            {notice.text}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3 border-b border-white/10 pb-5">
          <div className="tab-bar !border-b-0 !pb-0">
            {([
              ["market", "Market Board"],
              ["incoming", `Incoming (${incoming.length})`],
              ["outgoing", `My Offers (${outgoing.length})`],
              ["history", "History"],
            ] as const).map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)} className={`tab-btn ${tab === k ? "tab-btn-active" : ""}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-3">
            <span className="chip chip-muted hidden sm:inline-flex">{serverName}</span>
            <button className="btn-secondary px-4 py-2.5 text-[12px]" onClick={() => { void load({ silent: hasLoadedRef.current }); }}>Refresh</button>
          </div>
        </div>

        {tab === "market" && (
          <section className="mt-6">
            <div className="arena-card rounded-2xl p-5 md:p-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between mb-5">
                <div>
                  <p className="section-kicker">Live Market Board</p>
                  <h2 className="font-display mt-2 text-3xl font-700 uppercase text-[#f3f6f8]">Available Players</h2>
                  <p className="mt-2 text-sm text-[#98a6b3]">Scout the market, make offers, and close deals with real managers.</p>
                </div>
                <button className="btn-primary px-5 py-3 text-[13px]" onClick={openListModal}>+ List a player</button>
              </div>
              <div className="grid gap-3 md:grid-cols-[1fr_160px_180px_auto]">
                <input className="input-field" placeholder="Search player or club..." value={q} onChange={(e) => setQ(e.target.value)} />
                <select className="input-field" value={pos} onChange={(e) => setPos(e.target.value)}>
                  <option value="">All positions</option>
                  {["GK","LB","CB","RB","LWB","RWB","CDM","CM","CAM","LM","RM","LW","RW","ST"].map(p => <option key={p} value={p}>{p}</option>)}
                </select>
                <select className="input-field" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="ovr_desc">OVR (high to low)</option>
                  <option value="ovr_asc">OVR (low to high)</option>
                  <option value="age_asc">Age (youngest)</option>
                  <option value="age_desc">Age (oldest)</option>
                  <option value="name_asc">Name</option>
                  <option value="newest">Newest listed</option>
                </select>
                <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => { void load({ silent: hasLoadedRef.current }); }}>Apply filters</button>
              </div>
            </div>

            {listings.length === 0 ? (
              <div className="empty-state mt-6">
                <p className="empty-state-title">No listings yet</p>
                <p className="empty-state-text">No players are listed on the transfer market in this server yet. Be the first to list a player.</p>
              </div>
            ) : (
              <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {listings.map((l) => {
                  const ovrClass = l.player.ovr >= 82 ? "ovr-elite" : l.player.ovr >= 76 ? "ovr-great" : l.player.ovr >= 70 ? "ovr-good" : "ovr-mid";
                  return (
                  <div key={l.id} className="player-card relative overflow-hidden">
                    <div className="absolute top-0 left-0 right-0 h-[3px]" style={{ background: "linear-gradient(90deg, #f5c86a, rgba(245,200,106,0.15))" }} />
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`ovr-badge ${ovrClass}`} style={{ width: 52, height: 52 }}>{l.player.ovr}</div>
                        <div className="min-w-0">
                          <p className="font-display text-xl font-700 uppercase tracking-[0.01em] text-[#f3f6f8] truncate">{l.player.name}</p>
                          <p className="mt-1 text-[12px] text-[#95a3af]">{l.player.nationality} · Age {l.player.age}</p>
                        </div>
                      </div>
                      {l.isMine ? <span className="chip chip-gold">Your listing</span> : <span className="chip chip-muted">For sale</span>}
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <span className="pos-pill">{l.player.mainPosition}</span>
                      <span className="pos-pill">{l.player.secondaryPosition}</span>
                    </div>
                    {l.player.playstyles && l.player.playstyles.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {l.player.playstyles.slice(0, 3).map((ps) => (
                          <span key={ps} className="rounded border border-[#f5c86a]/20 bg-[#f5c86a]/[0.06] px-2 py-0.5 text-[9px] font-700 tracking-[0.06em] text-[#e9d58f] uppercase">{ps}</span>
                        ))}
                      </div>
                    )}
                    <div className="mt-4 flex items-center gap-3 border-t border-white/8 pt-4 text-sm text-[#cddad3]">
                      <ClubBadge abbreviation={l.sellerClub.abbreviation} primaryColor={l.sellerClub.primaryColor} secondaryColor={l.sellerClub.secondaryColor} accentColor={l.sellerClub.accentColor} shape={l.sellerClub.badgeShape} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-[#eef3f7] font-medium">{l.sellerClub.name}</p>
                        <p className="text-[11px] text-[#7f8c98] uppercase tracking-[0.08em]">{l.activeOfferCount} active offer{l.activeOfferCount === 1 ? "" : "s"}</p>
                      </div>
                    </div>
                    <div className="mt-4 flex items-center justify-end gap-2">
                      {l.isMine ? (
                        <button className="btn-secondary px-4 py-2 text-[12px]" disabled={busy === "unlist" + l.id} onClick={() => unlist(l.id)}>
                          {busy === "unlist" + l.id ? "Removing..." : "Remove listing"}
                        </button>
                      ) : (
                        <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => { setOfferTarget(l); setFeeInput(String(Math.max(100000, Math.round(l.player.ovr * 250000)))); }} disabled={l.hasActiveOfferFromMe}>
                          {l.hasActiveOfferFromMe ? "Offer pending" : "Make offer"}
                        </button>
                      )}
                    </div>
                  </div>
                );})}
              </div>
            )}
          </section>
        )}

        {tab === "incoming" && (
          <section className="mt-6">
            <div className="board-header">
              <div>
                <p className="section-kicker">Deal Desk</p>
                <h2 className="board-title mt-2">Incoming Offers</h2>
              </div>
              <span className="chip chip-muted">{incoming.length} offers</span>
            </div>
            <div className="space-y-4">
            {incoming.length === 0 ? <div className="empty-state"><p className="empty-state-title">No incoming offers</p><p className="empty-state-text">When another manager bids for your listed players, offers will appear here.</p></div> : incoming.map((o) => (
              <div key={o.id} className="panel rounded-2xl p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-xl font-800 uppercase text-[#f3f6f8]">{o.player.name}</p>
                      <span className="border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-700 tracking-[0.1em] text-[#d5dde5] uppercase">{o.player.mainPosition} · {o.player.ovr} OVR</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <p className="mt-2 text-sm text-[#a9b8af]">
                      From <span className="text-[#f3f6f8]">{o.buyerClub.name}</span> ({o.buyerManagerName}) · Fee: <span className="text-[#f5c86a] font-semibold">{money(o.fee)}</span>
                    </p>
                    <p className="mt-1 text-[12px] text-[#7f8c98]">Received {new Date(o.createdAt).toLocaleString()}</p>
                    {o.latestContractOffer && (
                      <p className="mt-2 text-[12px] text-[#98a6b3]">
                        Latest contract: {money(o.latestContractOffer.weeklyWage)}/wk, bonus {money(o.latestContractOffer.signingBonus)}, {o.latestContractOffer.guaranteedMatches} matches, {o.latestContractOffer.contractLength} season(s), role {o.latestContractOffer.squadRole} · <StatusBadge status={o.latestContractOffer.status} />
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {o.status === "PENDING_SELLER" && (
                      <>
                        <button className="btn-primary px-4 py-2 text-[12px]" disabled={busy === o.id + "accept"} onClick={() => respondOffer(o.id, "accept")}>{busy === o.id + "accept" ? "Accepting..." : "Accept offer"}</button>
                        <button className="btn-danger px-4 py-2 text-[12px]" disabled={busy === o.id + "reject"} onClick={() => respondOffer(o.id, "reject")}>{busy === o.id + "reject" ? "Rejecting..." : "Reject"}</button>
                      </>
                    )}
                    {o.status === "AWAITING_PLAYER_CONTRACT" && <span className="text-sm text-[#98a6b3] self-center">Waiting for buyer's contract offer to player...</span>}
                    {o.status === "PLAYER_REJECTED_CONTRACT" && <span className="text-sm text-[#e7c66a] self-center">Player rejected contract. Buyer may submit an improved offer.</span>}
                  </div>
                </div>
              </div>
            ))}
            </div>
          </section>
        )}

        {tab === "outgoing" && (
          <section className="mt-6">
            <div className="board-header">
              <div>
                <p className="section-kicker">Deal Desk</p>
                <h2 className="board-title mt-2">My Offers</h2>
              </div>
              <span className="chip chip-muted">{outgoing.length} offers</span>
            </div>
            <div className="space-y-4">
            {outgoing.length === 0 ? <div className="empty-state"><p className="empty-state-title">No offers yet</p><p className="empty-state-text">Offers you make on other clubs&apos; players will appear here so you can track and negotiate.</p></div> : outgoing.map((o) => (
              <div key={o.id} className="panel rounded-2xl p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-xl font-800 uppercase text-[#f3f6f8]">{o.player.name}</p>
                      <span className="border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-700 tracking-[0.1em] text-[#d5dde5] uppercase">{o.player.mainPosition} · {o.player.ovr} OVR</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <p className="mt-2 text-sm text-[#a9b8af]">
                      To <span className="text-[#f3f6f8]">{o.sellerClub.name}</span> · Fee: <span className="text-[#f5c86a] font-semibold">{money(o.fee)}</span>
                    </p>
                    <p className="mt-1 text-[12px] text-[#7f8c98]">Updated {new Date(o.updatedAt).toLocaleString()}</p>
                    {o.latestContractOffer && (
                      <div className="mt-3 border border-white/10 bg-white/[0.03] p-3 text-sm text-[#cddad3]">
                        <p className="font-display text-[10px] tracking-[0.16em] text-[#8d99a6] uppercase">Your latest contract offer</p>
                        <p className="mt-1">{money(o.latestContractOffer.weeklyWage)}/week · {money(o.latestContractOffer.signingBonus)} signing bonus · {o.latestContractOffer.guaranteedMatches} guaranteed matches · {o.latestContractOffer.contractLength} season(s) · {o.latestContractOffer.squadRole}</p>
                        {o.latestContractOffer.status === "REJECTED" && o.latestContractOffer.evaluationReason && (
                          <p className="mt-2 text-[#ffb0aa]">Player response: {o.latestContractOffer.evaluationReason}</p>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(o.status === "AWAITING_PLAYER_CONTRACT" || o.status === "PLAYER_REJECTED_CONTRACT") && o.listingStatus === "LISTED" && (
                      <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => {
                        setContractTarget(o);
                        setWeeklyWage(String(o.latestContractOffer?.weeklyWage ?? Math.max(5000, o.player.ovr * 1000)));
                        setSigningBonus(String(o.latestContractOffer?.signingBonus ?? 100000));
                        setGuaranteedMatches(String(o.latestContractOffer?.guaranteedMatches ?? 20));
                        setContractLength(String(o.latestContractOffer?.contractLength ?? 3));
                        setSquadRole(o.latestContractOffer?.squadRole ?? "starter");
                      }}>
                        {o.status === "PLAYER_REJECTED_CONTRACT" ? "Improve contract offer" : "Submit contract offer"}
                      </button>
                    )}
                    {["PENDING_SELLER", "ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT", "PLAYER_REJECTED_CONTRACT"].includes(o.status) && (
                      <button className="btn-secondary px-4 py-2 text-[12px]" disabled={busy === o.id + "withdraw"} onClick={() => withdrawOffer(o.id)}>
                        {busy === o.id + "withdraw" ? "Withdrawing..." : "Withdraw"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
            </div>
          </section>
        )}

        {tab === "history" && (
          <section className="mt-6">
            <div className="board-header">
              <div>
                <p className="section-kicker">Transfer Record</p>
                <h2 className="board-title mt-2">Completed Deals</h2>
              </div>
              <span className="chip chip-muted">{history.length} transfers</span>
            </div>
            {history.length === 0 ? <div className="empty-state"><p className="empty-state-title">No completed transfers</p><p className="empty-state-text">Completed deals in this server will be recorded here.</p></div> : (
              <div className="panel overflow-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] tracking-[0.14em] text-[#8d99a6] uppercase">
                      <th className="px-4 py-3">Player</th>
                      <th className="px-4 py-3">From</th>
                      <th className="px-4 py-3">To</th>
                      <th className="px-4 py-3">Fee</th>
                      <th className="px-4 py-3">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((h) => (
                      <tr key={h.id} className="border-b border-white/6">
                        <td className="px-4 py-3 font-medium text-[#f3f6f8]">{h.playerName}</td>
                        <td className="px-4 py-3 text-[#c9d4de]">{h.fromClubName}</td>
                        <td className="px-4 py-3 text-[#c9d4de]">{h.toClubName}</td>
                        <td className="px-4 py-3 font-display font-700 text-[#f5c86a]">{money(h.fee)}</td>
                        <td className="px-4 py-3 text-[#98a6b3]">{new Date(h.createdAt).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Make offer modal */}
      {offerTarget && (
        <div className="modal-backdrop" onClick={() => !busy && setOfferTarget(null)}>
          <div className="modal max-w-lg" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#f5c86a] uppercase">Make transfer offer</p>
            <h2 className="font-display mt-3 text-4xl font-800 uppercase text-[#f3f6f8]">{offerTarget.player.name}</h2>
            <p className="mt-2 text-sm text-[#98a6b3]">{offerTarget.player.mainPosition} · {offerTarget.player.ovr} OVR · {offerTarget.sellerClub.name}</p>
            <div className="mt-5">
              <label className="label" htmlFor="fee">Transfer fee</label>
              <input id="fee" className="input-field" type="text" inputMode="numeric" placeholder="e.g. 2.5m, 500k, 1000000" value={feeInput} onChange={(e) => setFeeInput(e.target.value)} />
              <div className="mt-2 flex items-center justify-between gap-3 text-[12px] text-[#7f8c98]">
                <span>{parsedPreview(feeInput) ? `Converted: ${parsedPreview(feeInput)}` : "Enter an amount like 500k, 1m, or 2,500,000."}</span>
                <span>Budget: {money(myClub.budget)}</span>
              </div>
              <p className="mt-2 text-[12px] text-[#7f8c98]">Money is only deducted if the transfer completes.</p>
            </div>
            {notice && <div className={`mt-4 border px-4 py-3 text-sm rounded-lg ${notice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"}`}>{notice.text}</div>}
            <div className="mt-6 flex flex-wrap gap-3">
              <button className="btn-primary px-5 py-3 text-[13px]" disabled={busy === "offer"} onClick={submitOffer}>{busy === "offer" ? "Sending..." : "Submit offer"}</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" disabled={busy === "offer"} onClick={() => setOfferTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}


      {/* List player modal */}
      {listModalOpen && (
        <div className="modal-backdrop" onClick={() => !busy && setListModalOpen(false)}>
          <div className="modal max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#f5c86a] uppercase">List player for transfer</p>
            <h2 className="font-display mt-3 text-4xl font-800 uppercase text-[#f3f6f8]">Your squad</h2>
            <p className="mt-2 text-sm text-[#98a6b3]">Choose a player from your club to list on the transfer market. You can remove the listing later if there is no active deal.</p>
            <div className="mt-5 max-h-[55vh] overflow-auto">
              {myPlayersLoading ? (
                <p className="text-sm text-[#98a6b3]">Loading squad...</p>
              ) : (
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] tracking-[0.14em] text-[#8d99a6] uppercase">
                      <th className="py-3 pr-3">Player</th>
                      <th className="py-3 pr-3">Pos</th>
                      <th className="py-3 pr-3">Age</th>
                      <th className="py-3 pr-3">OVR</th>
                      <th className="py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myPlayers.map((p: any) => {
                      const alreadyListed = listings.some((l) => l.isMine && l.player.id === p.id && l.status === "LISTED");
                      return (
                        <tr key={p.id} className="border-b border-white/6">
                          <td className="py-3 pr-3 text-[#f3f6f8]">{p.name}</td>
                          <td className="py-3 pr-3 text-[#c9d4de]">{p.mainPosition}</td>
                          <td className="py-3 pr-3 text-[#c9d4de]">{p.age}</td>
                          <td className="py-3 pr-3 font-display font-800 text-[#f5c86a]">{p.ovr}</td>
                          <td className="py-3">
                            {alreadyListed ? (
                              <span className="text-[11px] text-[#98a6b3] uppercase tracking-[0.08em]">Already listed</span>
                            ) : (
                              <button className="btn-primary px-3 py-2 text-[11px]" disabled={busy === "list:" + p.id} onClick={() => listPlayer(p.id)}>
                                {busy === "list:" + p.id ? "Listing..." : "List player"}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div className="mt-6">
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setListModalOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
      {/* Contract modal */}
      {contractTarget && (
        <div className="modal-backdrop" onClick={() => !busy && setContractTarget(null)}>
          <div className="modal max-w-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#f5c86a] uppercase">Player contract offer</p>
            <h2 className="font-display mt-3 text-4xl font-800 uppercase text-[#f3f6f8]">{contractTarget.player.name}</h2>
            <p className="mt-2 text-sm text-[#98a6b3]">
              Transfer fee agreed: <span className="text-[#f3f6f8]">{money(contractTarget.fee)}</span> · {contractTarget.player.mainPosition} · {contractTarget.player.ovr} OVR · Age {contractTarget.player.age}
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Weekly wage</label>
                <input className="input-field" type="text" inputMode="numeric" placeholder="e.g. 50k" value={weeklyWage} onChange={(e) => setWeeklyWage(e.target.value)} />
                <p className="mt-1 text-[11px] text-[#7f8c98]">{parsedPreview(weeklyWage) ? `Converted: ${parsedPreview(weeklyWage)} / week` : "Use 50k, 1.2m, or 120000"}</p>
              </div>
              <div>
                <label className="label">Signing bonus</label>
                <input className="input-field" type="text" inputMode="numeric" placeholder="e.g. 100k" value={signingBonus} onChange={(e) => setSigningBonus(e.target.value)} />
                <p className="mt-1 text-[11px] text-[#7f8c98]">{parsedPreview(signingBonus) ? `Converted: ${parsedPreview(signingBonus)}` : "Use 100k, 1m, or 0"}</p>
              </div>
              <div>
                <label className="label">Guaranteed matches / season</label>
                <input className="input-field" type="number" min={0} max={38} step={1} value={guaranteedMatches} onChange={(e) => setGuaranteedMatches(e.target.value)} />
              </div>
              <div>
                <label className="label">Contract length (seasons)</label>
                <input className="input-field" type="number" min={1} max={5} step={1} value={contractLength} onChange={(e) => setContractLength(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Squad role</label>
                <select className="input-field" value={squadRole} onChange={(e) => setSquadRole(e.target.value)}>
                  <option value="key_player">Key Player</option>
                  <option value="starter">Starter</option>
                  <option value="rotation">Rotation</option>
                  <option value="prospect">Prospect</option>
                  <option value="backup">Backup</option>
                </select>
              </div>
            </div>
            <p className="mt-4 text-[12px] leading-6 text-[#7f8c98]">
              The player will evaluate this offer based on wage, playing time, role, contract length and club attractiveness. If accepted, the transfer completes immediately and the fee is paid.
            </p>
            {notice && <div className={`mt-4 border px-4 py-3 text-sm rounded-lg ${notice.type === "ok" ? "border-[#7ee6c3]/25 bg-[#7ee6c3]/[0.06] text-[#d7f5ea]" : "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"}`}>{notice.text}</div>}
            <div className="mt-6 flex flex-wrap gap-3">
              <button className="btn-primary px-5 py-3 text-[13px]" disabled={busy === "contract"} onClick={submitContract}>{busy === "contract" ? "Submitting..." : "Submit contract offer"}</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" disabled={busy === "contract"} onClick={() => setContractTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    PENDING_SELLER: "border-[#e7c66a]/25 bg-[#e7c66a]/10 text-[#e7c66a]",
    AWAITING_PLAYER_CONTRACT: "border-[#7dd3fc]/25 bg-[#7dd3fc]/10 text-[#7dd3fc]",
    ACCEPTED_BY_SELLER: "border-[#7dd3fc]/25 bg-[#7dd3fc]/10 text-[#7dd3fc]",
    COMPLETED: "border-[#f5c86a]/25 bg-[#f5c86a]/10 text-[#f5c86a]",
    ACCEPTED: "border-[#f5c86a]/25 bg-[#f5c86a]/10 text-[#f5c86a]",
    REJECTED_BY_SELLER: "border-[#ff6a5f]/25 bg-[#ff6a5f]/10 text-[#ff9a92]",
    PLAYER_REJECTED_CONTRACT: "border-[#ff6a5f]/25 bg-[#ff6a5f]/10 text-[#ff9a92]",
    COUNTER_OFFERED: "border-[#e7c66a]/25 bg-[#e7c66a]/10 text-[#e7c66a]",
    COUNTERED: "border-[#e7c66a]/25 bg-[#e7c66a]/10 text-[#e7c66a]",
    REJECTED: "border-[#ff6a5f]/25 bg-[#ff6a5f]/10 text-[#ff9a92]",
    WITHDRAWN: "border-white/10 bg-white/[0.03] text-[#aab6c1]",
    CANCELLED: "border-white/10 bg-white/[0.03] text-[#aab6c1]",
  };
  const label = status.replace(/_/g, " ");
  return <span className={`inline-flex border px-2 py-1 text-[10px] font-700 tracking-[0.1em] uppercase ${map[status] || "border-white/10 bg-white/[0.03] text-[#aab6c1]"}`}>{label}</span>;
}
