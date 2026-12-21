"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import ClubBadge from "@/components/ClubBadge";

type Club = {
  id: string;
  name: string;
  shortName: string;
  abbreviation: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  badgeShape: string;
  city: string;
  foundedYear: number;
  sortOrder: number;
  playerCount: number;
  isTaken: boolean;
  managerName: string | null;
  isOwnedByYou: boolean;
};

type Server = {
  id: string;
  name: string;
  slug: string;
  totalClubs: number;
  occupiedClubs: number;
  availableClubs: number;
};

type CurrentUser = {
  id: string;
  username: string;
  ownedClubId: string | null;
  ownedClubName: string | null;
} | null;

export default function ServerClubsPage() {
  const params = useParams<{ serverId: string }>();
  const router = useRouter();
  const serverId = params.serverId;

  const [server, setServer] = useState<Server | null>(null);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUser>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedClubId, setSelectedClubId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  const load = useCallback(async (attempt = 0): Promise<void> => {
    setError(null);
    try {
      const res = await fetch(`/api/servers/${serverId}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const detail = data.detail ? ` (${data.detail})` : "";
        const msg = (data.error || "Failed to load server.") + detail;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1200));
          return load(attempt + 1);
        }
        throw new Error(msg);
      }
      setServer(data.server);
      setClubs(data.clubs);
      setCurrentUser(data.currentUser);
      // If selected club became taken, keep selection but user will see status.
    } catch (e) {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
        return load(attempt + 1);
      }
      setError(e instanceof Error ? e.message : "Failed to load server.");
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => {
    load();
  }, [load]);

  const selectedClub = clubs.find((c) => c.id === selectedClubId) || null;

  async function openConfirm(club: Club) {
    setNotice(null);
    if (!currentUser) {
      // Recheck auth once to avoid false login redirects from transient load failures.
      const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
      const meJson = meRes ? await meRes.json().catch(() => null) : null;
      if (meRes && meRes.ok && meJson?.user) {
        // Refresh page state with known auth; user can click again.
        await load();
        setNotice({ type: "info", text: "Session confirmed. Please select the club again." });
        return;
      }
      if (meRes && meRes.ok && !meJson?.user) {
        router.push(`/login?next=${encodeURIComponent(`/servers/${serverId}`)}`);
        return;
      }
      // Transient auth check failure - do not redirect to login.
      setNotice({ type: "error", text: "Could not confirm your session right now. Please try again." });
      return;
    }
    if (currentUser.ownedClubId) {
      // Recheck ownership in case of stale state.
      const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
      const me = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
      if (me?.user?.club) {
        setNotice({ type: "error", text: `You already manage ${me.user.club.name}. Resign from your current club before joining another.` });
        return;
      }
      // stale local state - refresh
      await load();
    }
    if (club.isTaken) {
      setNotice({ type: "error", text: "That club is no longer available. Please choose another club." });
      return;
    }
    setSelectedClubId(club.id);
    setConfirming(true);
  }

  async function confirmClaim() {
    if (!selectedClub) return;
    setClaiming(true);
    setNotice(null);
    try {
      const res = await fetch("/api/clubs/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clubId: selectedClub.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) {
          const meRes = await fetch("/api/auth/me", { cache: "no-store" }).catch(() => null);
          const meJson = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
          if (meRes && meRes.ok && !meJson?.user) {
            router.push(`/login?next=${encodeURIComponent(`/servers/${serverId}`)}`);
            return;
          }
          setNotice({ type: "error", text: "Session check failed. Please try claiming again." });
          setConfirming(false);
          return;
        }
        setNotice({ type: "error", text: data.error || "Failed to claim club." });
        setConfirming(false);
        await load();
        return;
      }
      if (typeof data?.recoveryToken === "string") {
        try { localStorage.setItem("pd_recovery_v1", data.recoveryToken); } catch {}
      }
      setConfirming(false);
      setNotice({ type: "success", text: `You are now the manager of ${selectedClub.name}. Redirecting to your dashboard...` });
      // Hard navigate to dashboard so the new ownership is picked up cleanly.
      setTimeout(() => {
        window.location.href = "/dashboard";
      }, 700);
    } catch {
      setNotice({ type: "error", text: "Network error while claiming club. Please try again." });
    } finally {
      setClaiming(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#090c10] text-[#f3f6f8] px-5 py-6 md:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-col gap-5 border-b border-white/10 pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <button onClick={() => router.push("/servers")} className="font-display mb-4 inline-flex items-center gap-2 text-[12px] font-semibold tracking-[0.18em] text-[#8d99a6] uppercase hover:text-white">
              <span aria-hidden="true">←</span> Back to servers
            </button>
            <p className="font-display text-[12px] font-semibold tracking-[0.32em] text-[#f5c86a] uppercase">Club Selection</p>
            <h1 className="font-display mt-2 text-5xl font-700 uppercase tracking-[0.02em] text-[#f3f6f8] sm:text-6xl">
              {server ? server.name : "Server"}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-[#98a6b3]">
              Choose one club to manage in this server. Each club has its own identity and a 25-player squad ready for tactics.
            </p>
          </div>
          {server && (
            <div className="panel flex flex-wrap items-center gap-6 rounded-xl px-5 py-4">
              <div>
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8d99a6] uppercase">Available</p>
                <p className="font-display text-2xl font-700 text-[#f5c86a]">{server.availableClubs}</p>
              </div>
              <div className="h-10 w-px bg-white/10" />
              <div>
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8d99a6] uppercase">Occupied</p>
                <p className="font-display text-2xl font-700 text-[#f3f6f8]">{server.occupiedClubs}</p>
              </div>
              <div className="h-10 w-px bg-white/10" />
              <div>
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8d99a6] uppercase">Total</p>
                <p className="font-display text-2xl font-700 text-[#f3f6f8]">{server.totalClubs}</p>
              </div>
            </div>
          )}
        </header>

        {currentUser?.ownedClubId && (
          <div className="mt-6 flex flex-col gap-3 border border-[#f5c86a]/25 bg-[#f5c86a]/[0.06] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-display text-sm font-700 uppercase tracking-[0.05em] text-[#f8efda]">You already manage a club</p>
              <p className="mt-1 text-sm text-[#e8dcc0]">
                {currentUser.ownedClubName}. You can only manage one club at a time. Resign from your dashboard if you want to switch.
              </p>
            </div>
            <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => router.push("/dashboard")}>Go to dashboard</button>
          </div>
        )}

        {!currentUser && !loading && (
          <div className="mt-6 flex flex-col gap-3 border border-white/10 bg-white/[0.03] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-display text-sm font-700 uppercase tracking-[0.05em] text-[#f3f6f8]">Sign in required</p>
              <p className="mt-1 text-sm text-[#98a6b3]">You need an account to claim a club.</p>
            </div>
            <div className="flex gap-2">
              <button className="btn-primary px-4 py-2 text-[12px]" onClick={() => router.push(`/login?next=${encodeURIComponent(`/servers/${serverId}`)}`)}>Sign in</button>
            </div>
          </div>
        )}

        {notice && (
          <div className={`mt-6 border px-5 py-4 text-sm ${
            notice.type === "error"
              ? "border-[#ff6a5f]/30 bg-[#ff6a5f]/8 text-[#ffb0aa]"
              : notice.type === "success"
                ? "border-[#f5c86a]/30 bg-[#f5c86a]/[0.08] text-[#dcead8]"
                : "border-white/10 bg-white/[0.03] text-[#d8e4ee]"
          }`}>
            {notice.text}
          </div>
        )}

        {loading && <div className="mt-10 panel p-8 text-center text-[#98a6b3]">Loading clubs...</div>}

        {error && (
          <div className="mt-10 border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 p-6 text-[#ffb0aa]">
            <p className="font-display text-lg font-700 uppercase">Could not load server</p>
            <p className="mt-2 text-sm">{error}</p>
            <div className="mt-4 flex gap-3">
              <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => { setLoading(true); load(); }}>Retry</button>
              <button className="btn-secondary px-4 py-2 text-[12px]" onClick={() => router.push("/servers")}>Back to servers</button>
            </div>
          </div>
        )}

        {!loading && !error && (
          <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {clubs.map((club) => {
              const takenByOther = club.isTaken && !club.isOwnedByYou;
              const yours = club.isOwnedByYou;
              const selectable = !club.isTaken && !currentUser?.ownedClubId;
              return (
                <div
                  key={club.id}
                  className={`panel relative overflow-hidden p-5 transition-all ${
                    yours ? "border-[#f5c86a]/35 bg-[#f5c86a]/[0.05]" : ""
                  } ${selectedClubId === club.id && confirming ? "border-[#f5c86a]/45" : ""}`}
                >
                  <div className="absolute top-0 left-0 h-1 w-full" style={{ backgroundColor: club.primaryColor }} />
                  <div className="flex items-start justify-between gap-3">
                    <ClubBadge
                      abbreviation={club.abbreviation}
                      primaryColor={club.primaryColor}
                      secondaryColor={club.secondaryColor}
                      accentColor={club.accentColor}
                      shape={club.badgeShape}
                      size="lg"
                    />
                    <span className={`inline-flex items-center border px-2 py-1 font-display text-[10px] font-700 tracking-[0.14em] uppercase ${
                      yours
                        ? "border-[#f5c86a]/30 bg-[#f5c86a]/10 text-[#f5c86a]"
                        : takenByOther
                          ? "border-white/12 bg-white/5 text-[#a7b4ad]"
                          : "border-[#66d37a]/25 bg-[#66d37a]/10 text-[#8fe3a0]"
                    }`}>
                      {yours ? "Your club" : takenByOther ? "Taken" : "Available"}
                    </span>
                  </div>

                  <h2 className="font-display mt-4 text-2xl font-700 uppercase leading-[0.95] tracking-[0.02em] text-[#f3f6f8]">
                    {club.name}
                  </h2>
                  <p className="mt-2 text-sm text-[#98a6b3]">{club.city} · Est. {club.foundedYear}</p>

                  <div className="mt-4 flex items-center gap-2 text-[11px] tracking-[0.08em] text-[#83929f] uppercase">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: club.primaryColor }} />
                    <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: club.secondaryColor, border: "1px solid rgba(255,255,255,0.2)" }} />
                    <span className="ml-1">{club.playerCount} players</span>
                  </div>

                  <div className="mt-5 border-t border-white/8 pt-4">
                    {takenByOther ? (
                      <div>
                        <p className="text-[11px] tracking-[0.1em] text-[#7f8c98] uppercase">Manager</p>
                        <p className="mt-1 text-sm text-[#cfd8e1]">{club.managerName}</p>
                      </div>
                    ) : yours ? (
                      <button className="btn-primary w-full px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard")}>
                        Open dashboard
                      </button>
                    ) : (
                      <button
                        className={selectable ? "btn-primary w-full px-4 py-2.5 text-[12px]" : "btn-secondary w-full px-4 py-2.5 text-[12px]"}
                        onClick={() => openConfirm(club)}
                        disabled={!!currentUser?.ownedClubId}
                      >
                        {currentUser?.ownedClubId ? "Unavailable" : "Claim club"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Confirm modal */}
      {confirming && selectedClub && (
        <div className="modal-backdrop" onClick={() => !claiming && setConfirming(false)}>
          <div className="panel w-full max-w-lg rounded-xl p-6 md:p-7" onClick={(e) => e.stopPropagation()}>
            <p className="font-display text-[11px] tracking-[0.26em] text-[#f5c86a] uppercase">Confirm club selection</p>
            <h2 className="font-display mt-3 text-4xl font-700 uppercase text-[#f3f6f8]">Claim this club?</h2>
            <div className="mt-6 flex items-center gap-4 border border-white/10 bg-black/20 p-4">
              <ClubBadge
                abbreviation={selectedClub.abbreviation}
                primaryColor={selectedClub.primaryColor}
                secondaryColor={selectedClub.secondaryColor}
                accentColor={selectedClub.accentColor}
                shape={selectedClub.badgeShape}
                size="lg"
              />
              <div>
                <p className="font-display text-2xl font-700 uppercase text-[#f3f6f8]">{selectedClub.name}</p>
                <p className="text-sm text-[#98a6b3]">{server?.name} · {selectedClub.city}</p>
              </div>
            </div>
            <p className="mt-5 text-sm leading-7 text-[#a8b5c1]">
              You will become the manager of <span className="text-[#f3f6f8]">{selectedClub.name}</span>. 
              You can only manage one club at a time. You can resign later from your club dashboard.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button className="btn-primary px-5 py-3 text-[13px]" onClick={confirmClaim} disabled={claiming}>
                {claiming ? "Claiming..." : "Confirm & claim club"}
              </button>
              <button className="btn-secondary px-5 py-3 text-[13px]" onClick={() => setConfirming(false)} disabled={claiming}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
