"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";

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
    pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number; goalkeeping: number;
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
  player: { id: string; name: string; age: number; ovr: number; potential: number; mainPosition: string; secondaryPosition: string; nationality: string };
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

function money(n: number) { return `€${Number(n || 0).toLocaleString("en-US")}`; }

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

      const [marketRes, offersRes, histRes] = await Promise.all([
        fetch(`/api/transfer-market?${params.toString()}`, { cache: "no-store" }),
        fetch("/api/transfer-market/offers", { cache: "no-store" }),
        fetch("/api/transfer-market/history?scope=server", { cache: "no-store" }),
      ]);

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
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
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
    const fee = Number(feeInput);
    if (!Number.isInteger(fee) || fee <= 0) { setNotice({ type: "err", text: "Enter a valid whole-number fee." }); return; }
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
    setBusy("contract");
    setNotice(null);
    try {
      const json = await post(`/api/transfer-market/offers/${contractTarget.id}/contract`, {
        weeklyWage: Number(weeklyWage),
        signingBonus: Number(signingBonus),
        guaranteedMatches: Number(guaranteedMatches),
        contractLength: Number(contractLength),
        squadRole,
      });
      if (json.accepted) {
        setNotice({ type: "ok", text: `Transfer completed. ${contractTarget.player.name} has joined ${myClub?.name || "your club"}.` });
      } else {
        const reasons = (json.evaluation?.reasons || []).join(" ");
        setNotice({ type: "err", text: `Player rejected the contract. ${reasons}` });
      }
      setContractTarget(null);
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
    return <main className="page-shell min-h-screen flex items-center justify-center"><p className="text-[#98a8a0]">Loading transfer market...</p></main>;
  }
  if (!myClub) {
    return (
      <main className="page-shell min-h-screen flex items-center justify-center">
        <div className="panel max-w-lg p-8 text-center">
          <p className="font-display text-2xl font-800 uppercase text-[#f2f7f4]">Transfer market unavailable</p>
          <p className="mt-3 text-sm text-[#ffb0aa]">{error || "Loading club data..."}</p>
          <div className="mt-5 flex justify-center gap-3">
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
    <main className="min-h-screen bg-[#070b09] text-[#eef5f1]">
      <div className="border-b border-white/10 bg-[#0b1110]/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-5 py-4 md:px-8">
          <div className="flex items-center gap-4">
            <button onClick={() => router.push("/dashboard")} className="font-display text-[12px] font-semibold tracking-[0.18em] text-[#8fa39a] uppercase hover:text-white">← Dashboard</button>
            <div className="hidden h-5 w-px bg-white/10 md:block" />
            <p className="font-display hidden text-sm font-800 tracking-[0.06em] text-[#f2f7f4] uppercase sm:block">Transfer Market</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">{serverName}</p>
              <p className="font-display text-lg font-800 text-[#b8ff3c]">{money(myClub.budget)}</p>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1600px] px-5 py-6 md:px-8">
        <div className="flex flex-col gap-5 border-b border-white/10 pb-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="font-display text-[11px] tracking-[0.28em] text-[#b8ff3c] uppercase">Multiplayer Market</p>
            <h1 className="font-display mt-2 text-5xl font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">Transfer hub</h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-[#98a8a0]">
              Buy and sell players with other managers in {serverName}. Offers, contracts and payments are handled server-side.
            </p>
          </div>
          <div className="panel flex flex-wrap gap-5 px-5 py-4">
            <div><p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Budget</p><p className="font-display text-2xl font-800 text-[#b8ff3c]">{money(myClub.budget)}</p></div>
            <div className="h-10 w-px bg-white/10" />
            <div><p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Listings</p><p className="font-display text-2xl font-800 text-[#f2f7f4]">{listings.length}</p></div>
            <div className="h-10 w-px bg-white/10" />
            <div><p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Incoming offers</p><p className="font-display text-2xl font-800 text-[#f2f7f4]">{incoming.filter(o => o.status === "PENDING_SELLER").length}</p></div>
          </div>
        </div>

        {notice && (
          <div className={`mt-5 border px-4 py-3 text-sm ${notice.type === "ok" ? "border-[#b8ff3c]/25 bg-[#b8ff3c]/[0.06] text-[#d7e9c1]" : "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"}`}>
            {notice.text}
          </div>
        )}

        <div className="mt-6 flex flex-wrap gap-2 border-b border-white/10 pb-4">
          {([
            ["market", "Market"],
            ["incoming", `Incoming offers (${incoming.length})`],
            ["outgoing", `My offers (${outgoing.length})`],
            ["history", "History"],
          ] as const).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 font-display text-[11px] font-700 tracking-[0.14em] uppercase ${tab === k ? "bg-[#b8ff3c] text-[#0a1208]" : "border border-white/10 bg-white/[0.03] text-[#aab7b0] hover:text-white"}`}>
              {label}
            </button>
          ))}
          <div className="ml-auto">
            <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => { void load({ silent: hasLoadedRef.current }); }}>Refresh</button>
          </div>
        </div>

        {tab === "market" && (
          <section className="mt-6">
            <div className="panel p-4">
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
                <div className="flex gap-2">
                  <button className="btn-primary px-5 py-3 text-[13px]" onClick={() => { void load({ silent: hasLoadedRef.current }); }}>Apply</button>
                  <button className="btn-secondary px-5 py-3 text-[13px]" onClick={openListModal}>List a player</button>
                </div>
              </div>
            </div>

            {listings.length === 0 ? (
              <div className="panel mt-5 p-8 text-center text-[#98a8a0]">No players are listed on the transfer market in this server yet.</div>
            ) : (
              <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {listings.map((l) => (
                  <div key={l.id} className="panel p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-12 w-12 items-center justify-center border border-white/10 bg-white/[0.04] font-display text-lg font-800 text-[#b8ff3c]">{l.player.ovr}</div>
                        <div>
                          <p className="font-display text-lg font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">{l.player.name}</p>
                          <p className="text-[12px] text-[#93a39a]">{l.player.mainPosition} · {l.player.secondaryPosition} · Age {l.player.age} · {l.player.nationality}</p>
                        </div>
                      </div>
                      {l.isMine && <span className="border border-[#b8ff3c]/25 bg-[#b8ff3c]/10 px-2 py-1 text-[10px] font-700 tracking-[0.1em] text-[#b8ff3c] uppercase">Your listing</span>}
                    </div>
                    <div className="mt-4 flex items-center gap-3 text-sm text-[#cddad3]">
                      <ClubBadge abbreviation={l.sellerClub.abbreviation} primaryColor={l.sellerClub.primaryColor} secondaryColor={l.sellerClub.secondaryColor} accentColor={l.sellerClub.accentColor} shape={l.sellerClub.badgeShape} size="sm" />
                      <span>{l.sellerClub.name}</span>
                    </div>
                    <div className="mt-4 grid grid-cols-4 gap-2 text-center text-[11px]">
                      {([["PAC", l.player.pace], ["SHO", l.player.shooting], ["PAS", l.player.passing], ["DRI", l.player.dribbling], ["DEF", l.player.defending], ["PHY", l.player.physical], ["GK", l.player.goalkeeping], ["POT", l.player.potential]] as const).map(([k,v]) => (
                        <div key={k} className="bg-white/[0.03] px-2 py-2">
                          <p className="text-[#819189]">{k}</p>
                          <p className="font-display font-700 text-[#eef5f1]">{v}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-3">
                      <p className="text-[11px] tracking-[0.08em] text-[#82938a] uppercase">{l.activeOfferCount} active offer{l.activeOfferCount === 1 ? "" : "s"}</p>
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
                ))}
              </div>
            )}
          </section>
        )}

        {tab === "incoming" && (
          <section className="mt-6 space-y-4">
            {incoming.length === 0 ? <div className="panel p-8 text-center text-[#98a8a0]">No incoming offers.</div> : incoming.map((o) => (
              <div key={o.id} className="panel p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-xl font-800 uppercase text-[#f2f7f4]">{o.player.name}</p>
                      <span className="border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-700 tracking-[0.1em] text-[#d5e2da] uppercase">{o.player.mainPosition} · {o.player.ovr} OVR</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <p className="mt-2 text-sm text-[#a9b8af]">
                      From <span className="text-[#eef5f1]">{o.buyerClub.name}</span> ({o.buyerManagerName}) · Fee: <span className="text-[#b8ff3c] font-semibold">{money(o.fee)}</span>
                    </p>
                    <p className="mt-1 text-[12px] text-[#82938a]">Received {new Date(o.createdAt).toLocaleString()}</p>
                    {o.latestContractOffer && (
                      <p className="mt-2 text-[12px] text-[#93a39a]">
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
                    {o.status === "AWAITING_PLAYER_CONTRACT" && <span className="text-sm text-[#93a39a] self-center">Waiting for buyer's contract offer to player...</span>}
                    {o.status === "PLAYER_REJECTED_CONTRACT" && <span className="text-sm text-[#e7c66a] self-center">Player rejected contract. Buyer may submit an improved offer.</span>}
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === "outgoing" && (
          <section className="mt-6 space-y-4">
            {outgoing.length === 0 ? <div className="panel p-8 text-center text-[#98a8a0]">You haven't made any offers yet.</div> : outgoing.map((o) => (
              <div key={o.id} className="panel p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-xl font-800 uppercase text-[#f2f7f4]">{o.player.name}</p>
                      <span className="border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] font-700 tracking-[0.1em] text-[#d5e2da] uppercase">{o.player.mainPosition} · {o.player.ovr} OVR</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <p className="mt-2 text-sm text-[#a9b8af]">
                      To <span className="text-[#eef5f1]">{o.sellerClub.name}</span> · Fee: <span className="text-[#b8ff3c] font-semibold">{money(o.fee)}</span>
                    </p>
                    <p className="mt-1 text-[12px] text-[#82938a]">Updated {new Date(o.updatedAt).toLocaleString()}</p>
                    {o.latestContractOffer && (
                      <div className="mt-3 border border-white/10 bg-white/[0.03] p-3 text-sm text-[#cddad3]">
                        <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Your latest contract offer</p>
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
          </section>
        )}

        {tab === "history" && (
          <section className="mt-6">
            {history.length === 0 ? <div className="panel p-8 text-center text-[#98a8a0]">No transfers completed yet in this server.</div> : (
              <div className="panel overflow-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] tracking-[0.14em] text-[#8fa39a] uppercase">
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
                        <td className="px-4 py-3 font-medium text-[#eef5f1]">{h.playerName}</td>
                        <td className="px-4 py-3 text-[#c9d6cf]">{h.fromClubName}</td>
                        <td className="px-4 py-3 text-[#c9d6cf]">{h.toClubName}</td>
                        <td className="px-4 py-3 font-display font-700 text-[#b8ff3c]">{money(h.fee)}</td>
                        <td className="px-4 py-3 text-[#93a39a]">{new Date(h.createdAt).toLocaleString()}</td>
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
          <div className="panel w-full max-w-lg p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#b8ff3c] uppercase">Make transfer offer</p>
            <h2 className="font-display mt-3 text-4xl font-800 uppercase text-[#f2f7f4]">{offerTarget.player.name}</h2>
            <p className="mt-2 text-sm text-[#98a8a0]">{offerTarget.player.mainPosition} · {offerTarget.player.ovr} OVR · {offerTarget.sellerClub.name}</p>
            <div className="mt-5">
              <label className="label" htmlFor="fee">Transfer fee (euros)</label>
              <input id="fee" className="input-field" type="number" min={1} step={1} value={feeInput} onChange={(e) => setFeeInput(e.target.value)} />
              <p className="mt-2 text-[12px] text-[#82938a]">Your budget: {money(myClub.budget)}. Money is only deducted if the transfer completes.</p>
            </div>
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
          <div className="panel w-full max-w-3xl p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#b8ff3c] uppercase">List player for transfer</p>
            <h2 className="font-display mt-3 text-4xl font-800 uppercase text-[#f2f7f4]">Your squad</h2>
            <p className="mt-2 text-sm text-[#98a8a0]">Choose a player from your club to list on the transfer market. You can remove the listing later if there is no active deal.</p>
            <div className="mt-5 max-h-[55vh] overflow-auto">
              {myPlayersLoading ? (
                <p className="text-sm text-[#98a8a0]">Loading squad...</p>
              ) : (
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[10px] tracking-[0.14em] text-[#8fa39a] uppercase">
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
                          <td className="py-3 pr-3 text-[#eef5f1]">{p.name}</td>
                          <td className="py-3 pr-3 text-[#c9d6cf]">{p.mainPosition}</td>
                          <td className="py-3 pr-3 text-[#c9d6cf]">{p.age}</td>
                          <td className="py-3 pr-3 font-display font-800 text-[#b8ff3c]">{p.ovr}</td>
                          <td className="py-3">
                            {alreadyListed ? (
                              <span className="text-[11px] text-[#93a39a] uppercase tracking-[0.08em]">Already listed</span>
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
          <div className="panel w-full max-w-2xl p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#b8ff3c] uppercase">Player contract offer</p>
            <h2 className="font-display mt-3 text-4xl font-800 uppercase text-[#f2f7f4]">{contractTarget.player.name}</h2>
            <p className="mt-2 text-sm text-[#98a8a0]">
              Transfer fee agreed: <span className="text-[#eef5f1]">{money(contractTarget.fee)}</span> · {contractTarget.player.mainPosition} · {contractTarget.player.ovr} OVR · Age {contractTarget.player.age}
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label">Weekly wage (€)</label>
                <input className="input-field" type="number" min={1000} step={100} value={weeklyWage} onChange={(e) => setWeeklyWage(e.target.value)} />
              </div>
              <div>
                <label className="label">Signing bonus (€)</label>
                <input className="input-field" type="number" min={0} step={1000} value={signingBonus} onChange={(e) => setSigningBonus(e.target.value)} />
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
            <p className="mt-4 text-[12px] leading-6 text-[#82938a]">
              The player will evaluate this offer based on wage, playing time, role, contract length and club attractiveness. If accepted, the transfer completes immediately and the fee is paid.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button className="btn-primary px-5 py-3 text-[13px]" disabled={busy === "contract"} onClick={submitContract}>{busy === "contract" ? "Submitting..." : "Submit contract offer"}</button>
              <button className="btn-secondary px-5 py-3 text-[13px]" disabled={busy === "contract"} onClick={() => setContractTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    PENDING_SELLER: "border-[#e7c66a]/25 bg-[#e7c66a]/10 text-[#e7c66a]",
    AWAITING_PLAYER_CONTRACT: "border-[#7dd3fc]/25 bg-[#7dd3fc]/10 text-[#7dd3fc]",
    ACCEPTED_BY_SELLER: "border-[#7dd3fc]/25 bg-[#7dd3fc]/10 text-[#7dd3fc]",
    COMPLETED: "border-[#b8ff3c]/25 bg-[#b8ff3c]/10 text-[#b8ff3c]",
    ACCEPTED: "border-[#b8ff3c]/25 bg-[#b8ff3c]/10 text-[#b8ff3c]",
    REJECTED_BY_SELLER: "border-[#ff6a5f]/25 bg-[#ff6a5f]/10 text-[#ff9a92]",
    PLAYER_REJECTED_CONTRACT: "border-[#ff6a5f]/25 bg-[#ff6a5f]/10 text-[#ff9a92]",
    REJECTED: "border-[#ff6a5f]/25 bg-[#ff6a5f]/10 text-[#ff9a92]",
    WITHDRAWN: "border-white/10 bg-white/[0.03] text-[#aab7b0]",
    CANCELLED: "border-white/10 bg-white/[0.03] text-[#aab7b0]",
  };
  const label = status.replace(/_/g, " ");
  return <span className={`inline-flex border px-2 py-1 text-[10px] font-700 tracking-[0.1em] uppercase ${map[status] || "border-white/10 bg-white/[0.03] text-[#aab7b0]"}`}>{label}</span>;
}
