"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

const TIPS = [
  "Build the spine first: a keeper, a leader, a creator, a finisher.",
  "Scout before you spend. The best deals are the ones you understand.",
  "Free agents can change a season when the budget is tight.",
  "A clear tactical identity beats a random collection of talent.",
  "Protect your budget. Every signing bonus matters.",
  "The transfer market never sleeps in a live server.",
];

type BootState = {
  progress: number;
  tipIndex: number;
  message: string;
  done: boolean;
  error: string | null;
};

const RECOVERY_KEY = "pd_recovery_v1";

function saveRecoveryToken(token: unknown) {
  if (typeof token === "string" && token.length > 20) {
    try { localStorage.setItem(RECOVERY_KEY, token); } catch {}
  }
}
function readRecoveryToken(): string | null {
  try { return localStorage.getItem(RECOVERY_KEY); } catch { return null; }
}
function clearRecoveryToken() {
  try { localStorage.removeItem(RECOVERY_KEY); } catch {}
}

export default function BootPage() {
  const router = useRouter();
  const [state, setState] = useState<BootState>({
    progress: 6,
    tipIndex: 0,
    message: "Booting match systems...",
    done: false,
    error: null,
  });

  const tips = useMemo(() => TIPS, []);

  useEffect(() => {
    const tipTimer = setInterval(() => {
      setState((s) => ({ ...s, tipIndex: (s.tipIndex + 1) % tips.length }));
    }, 2600);
    return () => clearInterval(tipTimer);
  }, [tips.length]);

  useEffect(() => {
    let cancelled = false;

    async function fetchMeWithRetry(): Promise<any> {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const ac = new AbortController();
          const t = setTimeout(() => ac.abort(), 12000);
          let res: Response;
          try {
            res = await fetch("/api/auth/me", { cache: "no-store", signal: ac.signal });
          } finally {
            clearTimeout(t);
          }
          const data = await res.json().catch(() => ({}));
          if (res.ok) return data;
          if (res.status >= 500 && attempt < 3) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
          return data;
        } catch {
          if (attempt < 3) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
          return { user: null, transient: true };
        }
      }
      return { user: null, transient: true };
    }

    async function boot() {
      const minDelay = new Promise((r) => setTimeout(r, 600));
      try {
        setState((s) => (s.done ? s : { ...s, progress: 18, message: "Connecting to league servers..." }));

        const bootstrapPromise = (async () => {
          let lastError: Error | null = null;
          for (let attempt = 0; attempt < 2; attempt++) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 50000);
            try {
              if (attempt > 0 && !cancelled) {
                setState((s) => (s.done ? s : { ...s, progress: Math.max(s.progress, 24), message: "Waking the database, retrying..." }));
              }
              const res = await fetch("/api/bootstrap", { cache: "no-store", signal: controller.signal });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) {
                const base = data.error || "Failed to initialize game data.";
                const detail = typeof data.detail === "string" && data.detail ? ` (${data.detail})` : "";
                throw new Error(base + detail);
              }
              if (!cancelled) setState((s) => (s.done ? s : { ...s, progress: Math.max(s.progress, 62), message: "Loading clubs, squads and markets..." }));
              return data;
            } catch (err) {
              if (err instanceof DOMException && err.name === "AbortError") {
                lastError = new Error("Game initialization is taking too long. The database may be unreachable or waking up. Check Vercel DATABASE_URL (use the pooled Neon connection string) and redeploy.");
              } else {
                lastError = err instanceof Error ? err : new Error("Failed to initialize game data.");
              }
              if (attempt < 1) {
                await new Promise((r) => setTimeout(r, 1500));
                continue;
              }
            } finally {
              clearTimeout(timeout);
            }
          }
          throw lastError || new Error("Failed to initialize game data.");
        })();

        const mePromise = (async () => {
          const data = await fetchMeWithRetry();
          if (!cancelled) setState((s) => (s.done ? s : { ...s, progress: Math.max(s.progress, 84), message: "Restoring manager profile..." }));
          return data;
        })();

        const [_, meData] = await Promise.all([bootstrapPromise, mePromise, minDelay]);

        if (cancelled) return;
        let finalMe = meData;
        if (finalMe?.recoveryToken) saveRecoveryToken(finalMe.recoveryToken);

        let hasUser = !!finalMe?.user;
        let hasClub = !!finalMe?.user?.club;

        // Ultra-backup: if server says not authenticated (e.g. ephemeral DB reset
        // wiped session cookie mapping), try restoring from localStorage token.
        if (!hasUser && !finalMe?.transient) {
          const localToken = readRecoveryToken();
          if (localToken) {
            try {
              setState((st) => (st.done ? st : { ...st, progress: Math.max(st.progress, 90), message: "Restoring your club..." }));
              const ac = new AbortController();
              const t = setTimeout(() => ac.abort(), 12000);
              const r = await fetch("/api/auth/restore", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ recoveryToken: localToken }),
                cache: "no-store",
                signal: ac.signal,
              }).finally(() => clearTimeout(t));
              const restored = await r.json().catch(() => null);
              if (restored?.authenticated && restored?.user) {
                finalMe = restored;
                if (restored.recoveryToken) saveRecoveryToken(restored.recoveryToken);
                hasUser = true;
                hasClub = !!restored.user?.club;
              } else if (r.ok && !restored?.authenticated) {
                // Token was invalid/expired - clear it.
                clearRecoveryToken();
              }
            } catch {
              // ignore - fall back to menu
            }
          }
        }

        setState((s) => ({ ...s, progress: 100, message: "Welcome to Pitch Dominion.", done: true, error: null }));

        setTimeout(() => {
          if (cancelled) return;
          if (hasUser && hasClub) router.replace("/dashboard");
          else router.replace("/menu");
        }, 800);
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : "Something went wrong while loading the game.";
        setState((s) => ({ ...s, error: message, message: "Initialization failed.", progress: s.progress }));
      }
    }

    boot();
    return () => { cancelled = true; };
  }, [router]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#07090d] text-white">
      {/* Stadium atmosphere */}
      <div className="absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_1200px_600px_at_50%_-5%,rgba(245,200,106,0.16),transparent_55%),radial-gradient(ellipse_900px_500px_at_15%_85%,rgba(126,230,195,0.10),transparent_60%),linear-gradient(180deg,#0b1118_0%,#080b10_45%,#050709_100%)]" />
        {/* Floodlight beams */}
        <div className="absolute left-[12%] top-[-10%] h-[70vh] w-[220px] rotate-[18deg] bg-gradient-to-b from-[rgba(245,200,106,0.13)] to-transparent blur-2xl" />
        <div className="absolute right-[12%] top-[-10%] h-[70vh] w-[220px] -rotate-[18deg] bg-gradient-to-b from-[rgba(245,200,106,0.13)] to-transparent blur-2xl" />
        <div className="absolute left-1/2 top-[-8%] h-[55vh] w-[320px] -translate-x-1/2 bg-gradient-to-b from-[rgba(255,255,255,0.06)] to-transparent blur-3xl" />
        {/* Pitch silhouette */}
        <div className="absolute bottom-[-8%] left-1/2 h-[52vh] w-[min(1200px,140vw)] -translate-x-1/2 rounded-[100%] border border-white/[0.06] bg-[radial-gradient(ellipse_at_center,rgba(34,120,72,0.22),rgba(10,40,24,0.08)_55%,transparent_72%)]" />
        <div className="absolute bottom-[8%] left-1/2 h-[34vh] w-[min(760px,95vw)] -translate-x-1/2 border border-white/[0.07]">
          <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-white/[0.07]" />
          <div className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.07]" />
          <div className="absolute left-1/2 top-0 h-14 w-56 -translate-x-1/2 border-x border-b border-white/[0.07]" />
          <div className="absolute bottom-0 left-1/2 h-14 w-56 -translate-x-1/2 border-x border-t border-white/[0.07]" />
        </div>
        {/* Subtle moving glow */}
        <div className="absolute left-1/2 top-[28%] h-[280px] w-[280px] -translate-x-1/2 rounded-full bg-[rgba(245,200,106,0.07)] blur-3xl animate-pulse" />
        {/* Grain */}
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: "url('data:image/svg+xml,%3Csvg viewBox=%220 0 200 200%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22n%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.9%22 numOctaves=%224%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23n)%22/%3E%3C/svg%3E')" }} />
        <div className="absolute bottom-0 left-0 right-0 h-56 bg-gradient-to-t from-[#050709] to-transparent" />
      </div>

      <div className="relative z-10 flex min-h-screen flex-col justify-between px-6 py-8 md:px-10 md:py-10">
        {/* Top bar */}
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between text-[10px] font-semibold tracking-[0.28em] text-[#8d99a6] uppercase">
          <div className="flex items-center gap-3">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#f5c86a] animate-pulse" />
            <span>Matchday Systems</span>
          </div>
          <span className="hidden sm:inline">Football Management Simulation</span>
          <span>Build 2.0</span>
        </div>

        {/* Center */}
        <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center py-10 text-center">
          <div className="anim-rise mb-8">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl border border-[#f5c86a]/35 bg-[linear-gradient(180deg,rgba(245,200,106,0.20),rgba(245,200,106,0.04))] shadow-[0_0_0_1px_rgba(245,200,106,0.1),0_20px_60px_rgba(0,0,0,0.35)]">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#F5C86A" strokeWidth="1.4" />
                <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#F5C86A" strokeWidth="1.1" />
                <path d="M12 13.2V16.2" stroke="#F5C86A" strokeWidth="1.1" />
              </svg>
            </div>
          </div>

          <p className="font-display anim-rise text-[12px] font-700 tracking-[0.42em] text-[#f5c86a] uppercase [animation-delay:80ms]">
            The Football Manager Experience
          </p>

          <h1 className="font-display anim-rise mt-5 text-[4.5rem] leading-[0.84] font-700 tracking-[0.01em] uppercase sm:text-[7rem] md:text-[8.5rem] [animation-delay:140ms]">
            <span className="block text-[#f3f6f8]">Pitch</span>
            <span className="block bg-[linear-gradient(180deg,#f9de96_0%,#f0be58_100%)] bg-clip-text text-transparent">Dominion</span>
          </h1>

          <p className="anim-rise mt-7 max-w-2xl text-sm leading-7 tracking-[0.01em] text-[#9aa7b3] md:text-base [animation-delay:200ms]">
            Take the dugout. Build a squad. Control every decision from the training ground to the transfer table.
          </p>

          <div className="anim-rise mt-14 w-full max-w-2xl [animation-delay:260ms]">
            <div className="mb-4 flex items-end justify-between gap-4">
              <div className="text-left">
                <p className="font-display text-[11px] font-700 tracking-[0.24em] text-[#8d99a6] uppercase">Status</p>
                <p className="mt-1 font-display text-xl font-600 tracking-[0.03em] text-[#eef3f7] uppercase">
                  {state.error ? "Initialization error" : state.message}
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-[11px] font-700 tracking-[0.24em] text-[#8d99a6] uppercase">Progress</p>
                <p className="mt-1 font-display text-3xl font-700 tabular-nums text-[#f5c86a]">{Math.round(state.progress)}%</p>
              </div>
            </div>

            <div className="h-[4px] w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#d6a94a_0%,#f5d37a_50%,#f0be58_100%)] shadow-[0_0_24px_rgba(245,200,106,0.55)] transition-all duration-500 ease-out"
                style={{ width: `${state.progress}%` }}
              />
            </div>

            <div className="mt-6 min-h-[56px]">
              {state.error ? (
                <div className="rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] p-4 text-center">
                  <p className="text-sm text-[#ffb2ae]">{state.error}</p>
                  <button className="btn-secondary mt-4 px-5 py-2 text-sm" onClick={() => window.location.reload()}>
                    Retry
                  </button>
                </div>
              ) : (
                <div className="flex items-start justify-center gap-3 text-center">
                  <span className="mt-1 inline-block h-1.5 w-1.5 flex-none rounded-full bg-[#f5c86a]" />
                  <p className="max-w-xl text-[13px] leading-6 text-[#8d99a6]">{tips[state.tipIndex]}</p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom */}
        <div className="mx-auto flex w-full max-w-7xl items-end justify-between gap-4 border-t border-white/8 pt-5 text-[10px] tracking-[0.2em] text-[#6e7b87] uppercase">
          <span>© 2026 Pitch Dominion</span>
          <span className="hidden text-center sm:block">Live leagues. Real managers. Your club.</span>
          <span className="flex items-center gap-2">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${state.done ? "bg-[#7ee6c3]" : "bg-[#f5c86a] animate-pulse"}`} />
            {state.done ? "Ready" : "Loading"}
          </span>
        </div>
      </div>
    </main>
  );
}
