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

  const steps = [
    { label: "Match systems", threshold: 10 },
    { label: "League world", threshold: 30 },
    { label: "Manager profile", threshold: 70 },
    { label: "Dugout ready", threshold: 100 },
  ];

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#05080c] text-white">
      <div className="absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_1100px_560px_at_50%_-5%,rgba(245,200,106,0.18),transparent_58%),radial-gradient(ellipse_900px_520px_at_15%_90%,rgba(126,230,195,0.10),transparent_60%),linear-gradient(180deg,#0a1219_0%,#080c11_45%,#050709_100%)]" />
        <div className="absolute left-[10%] top-[-8%] h-[72vh] w-[240px] rotate-[18deg] bg-gradient-to-b from-[rgba(245,200,106,0.14)] to-transparent blur-2xl" />
        <div className="absolute right-[10%] top-[-8%] h-[72vh] w-[240px] -rotate-[18deg] bg-gradient-to-b from-[rgba(245,200,106,0.14)] to-transparent blur-2xl" />
        <div className="absolute left-1/2 top-[18%] h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(245,200,106,0.10)_0%,transparent_68%)] blur-2xl" />

        {/* Pitch silhouette */}
        <div className="absolute bottom-[-6%] left-1/2 h-[52vh] w-[min(1280px,145vw)] -translate-x-1/2 rounded-[100%] border border-white/[0.06] bg-[radial-gradient(ellipse_at_center,rgba(34,128,74,0.24),rgba(10,40,24,0.08)_55%,transparent_72%)]" />
        <div className="absolute bottom-[7%] left-1/2 h-[34vh] w-[min(780px,94vw)] -translate-x-1/2 border border-white/[0.08]">
          <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-white/[0.08]" />
          <div className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.08]" />
          <div className="absolute left-1/2 top-0 h-14 w-60 -translate-x-1/2 border-x border-b border-white/[0.08]" />
          <div className="absolute bottom-0 left-1/2 h-14 w-60 -translate-x-1/2 border-x border-t border-white/[0.08]" />
        </div>

        <div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: "url('data:image/svg+xml,%3Csvg viewBox=%220 0 200 200%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22n%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.85%22 numOctaves=%224%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23n)%22/%3E%3C/svg%3E')" }} />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#f5c86a]/50 to-transparent" />
        <div className="absolute bottom-0 left-0 right-0 h-56 bg-gradient-to-t from-[#050709] to-transparent" />
      </div>

      <div className="relative z-10 flex min-h-screen flex-col px-6 py-7 md:px-10 md:py-9">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 border-b border-white/8 pb-5 text-[10px] font-semibold tracking-[0.28em] text-[#8d99a6] uppercase">
          <div className="flex items-center gap-3">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#f5c86a] animate-pulse" />
            <span>Matchday Systems</span>
          </div>
          <span className="hidden sm:inline">Football Management Simulation</span>
          <span className="text-[#f5c86a]/80">Build 2.0</span>
        </div>

        <div className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-10 py-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-14">
          <div>
            <div className="flex items-center gap-5">
              <div className="flex h-20 w-20 items-center justify-center rounded-2xl border border-[#f5c86a]/35 bg-[linear-gradient(180deg,rgba(245,200,106,0.22),rgba(245,200,106,0.04))] shadow-[0_0_0_1px_rgba(245,200,106,0.10),0_20px_60px_rgba(0,0,0,0.38)]">
                <svg width="42" height="42" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#F5C86A" strokeWidth="1.4" />
                  <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#F5C86A" strokeWidth="1.1" />
                  <path d="M12 13.2V16.2M9.6 13.2L7.8 15.2M14.4 13.2L16.2 15.2M8.2 9.2L6.6 8.2M15.8 9.2L17.4 8.2M12 7V5.2" stroke="#F5C86A" strokeWidth="1" />
                </svg>
              </div>
              <div>
                <p className="font-display text-[12px] font-700 tracking-[0.42em] text-[#f5c86a] uppercase">The Football Manager Experience</p>
                <p className="mt-2 text-sm tracking-[0.08em] text-[#93a1ae] uppercase">Build your club. Own every decision.</p>
              </div>
            </div>

            <h1 className="font-display mt-8 text-[4.8rem] leading-[0.84] font-700 tracking-[0.01em] uppercase sm:text-[7rem] md:text-[8.2rem]">
              <span className="block text-[#f3f6f8]">Pitch</span>
              <span className="block bg-[linear-gradient(180deg,#f9de96_0%,#efbe58_100%)] bg-clip-text text-transparent">Dominion</span>
            </h1>

            <p className="mt-7 max-w-2xl text-[15px] leading-8 text-[#9aa8b5] md:text-lg">
              Take the dugout. Shape the squad. Control tactics, transfers, scouting and matchday decisions in a living football world.
            </p>

            <div className="mt-10 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { value: "30", label: "Live servers" },
                { value: "10", label: "Clubs each" },
                { value: "25", label: "Players / squad" },
                { value: "1", label: "Your dynasty" },
              ].map((s) => (
                <div key={s.label} className="border border-white/8 bg-white/[0.03] px-4 py-4 rounded-lg">
                  <p className="font-display text-2xl font-700 text-[#f5c86a]">{s.value}</p>
                  <p className="mt-1 text-[10px] font-semibold tracking-[0.16em] text-[#8d99a6] uppercase">{s.label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="border border-white/10 bg-[linear-gradient(180deg,rgba(255,255,255,0.05),rgba(255,255,255,0.015))] p-6 md:p-8 rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.35)]">
            <p className="font-display text-[11px] font-700 tracking-[0.24em] text-[#8d99a6] uppercase">Matchday Boot Sequence</p>
            <div className="mt-5 flex items-end justify-between gap-4">
              <div>
                <p className="font-display text-3xl font-700 uppercase tracking-[0.02em] text-[#f3f6f8]">
                  {state.error ? "Initialization error" : state.done ? "Ready" : "Entering the dugout"}
                </p>
                <p className="mt-2 text-sm text-[#98a6b3]">{state.message}</p>
              </div>
              <p className="font-display text-4xl font-700 tabular-nums text-[#f5c86a]">{Math.round(state.progress)}%</p>
            </div>

            <div className="mt-6 h-[5px] w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#d6a94a_0%,#f8da7a_50%,#f0be58_100%)] shadow-[0_0_24px_rgba(245,200,106,0.55)] transition-all duration-500 ease-out"
                style={{ width: `${state.progress}%` }}
              />
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              {steps.map((step) => {
                const active = state.progress >= step.threshold;
                const current = !state.error && !state.done && state.progress < step.threshold && state.progress >= step.threshold - 30;
                return (
                  <div key={step.label} className={`flex items-center gap-3 border px-4 py-3 rounded-lg ${active ? "border-[#f5c86a]/25 bg-[#f5c86a]/[0.06]" : "border-white/8 bg-white/[0.02]"}`}>
                    <span className={`flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold ${active ? "border-[#f5c86a]/50 bg-[#f5c86a] text-[#14110a]" : "border-white/15 text-[#7f8c98]"}`}>
                      {active ? "✓" : "•"}
                    </span>
                    <span className={`font-display text-[12px] font-700 tracking-[0.10em] uppercase ${active ? "text-[#f3e2a8]" : "text-[#8d99a6]"}`}>{step.label}</span>
                    {current && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#f5c86a] animate-pulse" />}
                  </div>
                );
              })}
            </div>

            <div className="mt-6 border-t border-white/8 pt-5">
              {state.error ? (
                <div className="rounded-xl border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] p-4">
                  <p className="font-display text-[11px] tracking-[0.18em] text-[#ffb2ae] uppercase">Boot error</p>
                  <p className="mt-2 text-sm leading-6 text-[#ffd2cf]">{state.error}</p>
                  <button className="btn-secondary mt-4 px-5 py-2.5 text-sm" onClick={() => window.location.reload()}>
                    Retry
                  </button>
                </div>
              ) : (
                <div className="flex items-start gap-4">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#f5c86a]/20 bg-[#f5c86a]/[0.06] text-[#f5c86a]">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v10M8 11l4 4 4-4M5 19h14" stroke="currentColor" strokeWidth="1.5"/></svg>
                  </div>
                  <div>
                    <p className="font-display text-[10px] font-700 tracking-[0.18em] text-[#8d99a6] uppercase">Manager note</p>
                    <p className="mt-1 text-[13px] leading-6 text-[#a8b5c2]">{tips[state.tipIndex]}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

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
