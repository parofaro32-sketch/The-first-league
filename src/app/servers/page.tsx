"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type ServerInfo = {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  totalClubs: number;
  occupiedClubs: number;
  availableClubs: number;
};

export default function ServersPage() {
  const router = useRouter();
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [userClub, setUserClub] = useState<{ name: string; serverName: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    let attempts = 0;

    async function load() {
      try {
        const [serversRes, meRes] = await Promise.all([
          fetch("/api/servers", { cache: "no-store" }),
          fetch("/api/auth/me", { cache: "no-store" }),
        ]);
        const serversData = await serversRes.json().catch(() => ({}));
        const meData = meRes.ok ? await meRes.json().catch(() => ({ user: null })) : { user: null };
        if (!serversRes.ok) {
          const detail = serversData.detail ? ` (${serversData.detail})` : "";
          throw new Error((serversData.error || "Failed to load servers.") + detail);
        }
        if (!mounted) return;
        setServers(serversData.servers || []);
        if (meData.user?.club) {
          setUserClub({ name: meData.user.club.name, serverName: meData.user.club.serverName });
        }
        setError(null);
      } catch (e) {
        if (!mounted) return;
        if (attempts < 2) {
          attempts += 1;
          setTimeout(() => { if (mounted) void load(); }, 1200);
          return;
        }
        setError(e instanceof Error ? e.message : "Failed to load servers.");
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void load();
    return () => { mounted = false; };
  }, []);

  return (
    <main className="min-h-screen bg-[#090c10] text-[#f3f6f8]">
      <div className="mx-auto max-w-7xl px-5 py-6 md:px-8">
        <header className="flex flex-col gap-5 border-b border-white/8 pb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <button onClick={() => router.push("/menu")} className="font-display mb-4 inline-flex items-center gap-2 text-[11px] font-700 tracking-[0.18em] text-[#8d99a6] uppercase hover:text-white">
              <span aria-hidden="true">←</span> Back to menu
            </button>
            <p className="font-display text-[11px] font-700 tracking-[0.32em] text-[#f5c86a] uppercase">Server Selection</p>
            <h1 className="font-display mt-2 text-5xl font-700 uppercase tracking-[0.01em] text-[#f3f6f8] sm:text-6xl">
              Choose your world
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-[#98a6b3]">
              Each server is an independent league world with 10 clubs. Pick a server, claim a club, and start your career.
            </p>
          </div>
          <div className="panel flex items-center gap-6 rounded-xl px-5 py-4">
            <div>
              <p className="font-display text-[10px] tracking-[0.2em] text-[#8d99a6] uppercase">Servers</p>
              <p className="font-display text-2xl font-700 text-[#f3f6f8]">{servers.length || 30}</p>
            </div>
            <div className="h-10 w-px bg-white/10" />
            <div>
              <p className="font-display text-[10px] tracking-[0.2em] text-[#8d99a6] uppercase">Clubs / server</p>
              <p className="font-display text-2xl font-700 text-[#f3f6f8]">10</p>
            </div>
          </div>
        </header>

        {userClub && (
          <div className="mt-6 flex flex-col gap-3 rounded-xl border border-[#f5c86a]/25 bg-[#f5c86a]/[0.06] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-display text-sm font-700 uppercase tracking-[0.05em] text-[#f3f6f8]">You already manage a club</p>
              <p className="mt-1 text-sm text-[#cfd8e1]">
                {userClub.name} <span className="text-[#7f8c98]">/</span> {userClub.serverName}. Resign from your club dashboard before joining another.
              </p>
            </div>
            <button className="btn-primary px-4 py-2.5 text-[12px]" onClick={() => router.push("/dashboard")}>
              Go to dashboard
            </button>
          </div>
        )}

        {loading && (
          <div className="mt-10 panel rounded-xl p-8 text-center text-[#98a6b3]">Loading servers...</div>
        )}

        {error && (
          <div className="mt-10 rounded-xl border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] p-6 text-[#ffbfba]">
            <p className="font-display text-lg font-700 uppercase">Could not load servers</p>
            <p className="mt-2 text-sm">{error}</p>
            <button className="btn-secondary mt-4 px-4 py-2 text-[12px]" onClick={() => window.location.reload()}>Retry</button>
          </div>
        )}

        {!loading && !error && (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
            {servers.map((server) => {
              const full = server.availableClubs === 0;
              return (
                <button
                  key={server.id}
                  onClick={() => router.push(`/servers/${server.id}`)}
                  className="panel group relative overflow-hidden rounded-xl p-5 text-left transition-all duration-150 hover:-translate-y-0.5 hover:border-[#f5c86a]/30"
                >
                  <div className="absolute top-0 right-0 h-24 w-24 translate-x-8 -translate-y-8 rounded-full bg-[#f5c86a]/[0.05] blur-xl transition-all group-hover:bg-[#f5c86a]/[0.1]" />
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display text-[10px] tracking-[0.22em] text-[#7f8c98] uppercase">Server {String(server.sortOrder).padStart(2, "0")}</p>
                      <h2 className="font-display mt-2 text-3xl font-700 uppercase tracking-[0.02em] text-[#f3f6f8]">
                        {server.name}
                      </h2>
                    </div>
                    <span className={`inline-flex items-center rounded border px-2 py-1 font-display text-[10px] font-700 tracking-[0.14em] uppercase ${
                      full
                        ? "border-[#ff6f6a]/25 bg-[#ff6f6a]/10 text-[#ff9a95]"
                        : "border-[#7ee6c3]/25 bg-[#7ee6c3]/10 text-[#7ee6c3]"
                    }`}>
                      {full ? "Full" : "Open"}
                    </span>
                  </div>

                  <div className="mt-5">
                    <div className="mb-2 flex items-center justify-between text-[11px] tracking-[0.04em] text-[#98a6b3]">
                      <span>Club occupancy</span>
                      <span className="font-semibold text-[#dbe4ec]">{server.occupiedClubs}/{server.totalClubs}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/8">
                      <div
                        className={`h-full rounded-full transition-all ${full ? "bg-[#ff8a82]" : "bg-[#f5c86a]"}`}
                        style={{ width: `${(server.occupiedClubs / Math.max(server.totalClubs, 1)) * 100}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-white/8 pt-4">
                    <div>
                      <p className="font-display text-lg font-700 text-[#f3f6f8]">{server.availableClubs}</p>
                      <p className="text-[11px] tracking-[0.08em] text-[#83929f] uppercase">Available clubs</p>
                    </div>
                    <span className="font-display text-[12px] font-700 tracking-[0.16em] text-[#8d99a6] uppercase transition-colors group-hover:text-[#f5c86a]">
                      Enter →
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
