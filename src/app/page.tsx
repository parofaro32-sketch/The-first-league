"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

const TIPS = [
  "Scouting report: balanced squads win long seasons.",
  "Set your formation before kickoff — tactics shape every match.",
  "A strong spine matters: goalkeeper, centre-back, midfielder, striker.",
  "Check your bench. The right substitute can change everything.",
  "Every server runs its own independent league world.",
  "Claim your club wisely — one manager, one club.",
];

type BootState = {
  progress: number;
  tipIndex: number;
  message: string;
  done: boolean;
  error: string | null;
};

export default function BootPage() {
  const router = useRouter();
  const [state, setState] = useState<BootState>({
    progress: 8,
    tipIndex: 0,
    message: "Initializing match engine...",
    done: false,
    error: null,
  });

  const tips = useMemo(() => TIPS, []);

  useEffect(() => {
    const tipTimer = setInterval(() => {
      setState((s) => ({ ...s, tipIndex: (s.tipIndex + 1) % tips.length }));
    }, 2200);
    return () => clearInterval(tipTimer);
  }, [tips.length]);

  useEffect(() => {
    let cancelled = false;

    async function fetchMeWithRetry(): Promise<any> {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const res = await fetch("/api/auth/me", { cache: "no-store" });
          const data = await res.json().catch(() => ({}));
          if (res.ok) return data;
          // 5xx = transient (DB cold start / connection issue) — retry.
          if (res.status >= 500 && attempt < 3) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
          // 200 with no user is the only definitive "not logged in" case.
          // Anything else: retry a couple of times then fall back.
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
      const minDelay = new Promise((r) => setTimeout(r, 1800));
      try {
        setState((s) => (s.done ? s : { ...s, progress: 18, message: "Connecting to league servers..." }));

        const bootstrapPromise = (async () => {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 25000);
          try {
            const res = await fetch("/api/bootstrap", { cache: "no-store", signal: controller.signal });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              const base = data.error || "Failed to initialize game data.";
              const detail = typeof data.detail === "string" && data.detail ? ` (${data.detail})` : "";
              throw new Error(base + detail);
            }
            if (!cancelled) setState((s) => (s.done ? s : { ...s, progress: Math.max(s.progress, 62), message: "Loading club databases..." }));
            return data;
          } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") {
              throw new Error("Game initialization is taking too long. The database may be unreachable. Check Vercel DATABASE_URL and redeploy.");
            }
            throw err;
          } finally {
            clearTimeout(timeout);
          }
        })();

        const mePromise = (async () => {
          const data = await fetchMeWithRetry();
          if (!cancelled) setState((s) => (s.done ? s : { ...s, progress: Math.max(s.progress, 84), message: "Restoring manager session..." }));
          return data;
        })();

        const [_, meData] = await Promise.all([bootstrapPromise, mePromise, minDelay]);

        if (cancelled) return;

        // If auth check was transiently unavailable, do not guess logged-out.
        // Send to menu (which will recheck) rather than forcing a login loop.
        const hasUser = !!meData?.user;
        const hasClub = !!meData?.user?.club;

        setState((s) => ({ ...s, progress: 100, message: "Welcome to Pitch Dominion.", done: true, error: null }));

        // Smooth handoff into the game.
        setTimeout(() => {
          if (cancelled) return;
          if (hasUser && hasClub) {
            router.replace("/dashboard");
          } else {
            // Always go to menu; menu handles both logged-in-no-club and logged-out states
            // without falsely clearing an existing session.
            router.replace("/menu");
          }
        }, 700);
      } catch (err) {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : "Something went wrong while loading the game.";
        setState((s) => ({ ...s, error: message, message: "Initialization failed.", progress: s.progress }));
      }
    }

    boot();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#070b09] text-white">
      {/* Background layers */}
      <div className="absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_900px_500px_at_70%_20%,rgba(184,255,60,0.13),transparent_60%),radial-gradient(ellipse_700px_500px_at_20%_80%,rgba(31,122,69,0.22),transparent_60%),linear-gradient(180deg,#0a120e_0%,#060a08_100%)]" />
        <div className="absolute inset-0 opacity-[0.07]" style={{
          backgroundImage: `linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)`,
          backgroundSize: "80px 80px",
        }} />
        {/* Pitch silhouette */}
        <div className="absolute left-1/2 top-1/2 h-[620px] w-[920px] -translate-x-1/2 -translate-y-1/2 rounded-[4px] border border-white/5 opacity-30">
          <div className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-white/10" />
          <div className="absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10" />
          <div className="absolute left-1/2 top-0 h-24 w-72 -translate-x-1/2 border-x border-b border-white/10" />
          <div className="absolute bottom-0 left-1/2 h-24 w-72 -translate-x-1/2 border-x border-t border-white/10" />
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-56 bg-gradient-to-t from-[#060a08] to-transparent" />
      </div>

      <div className="relative z-10 flex min-h-screen flex-col items-center justify-between px-6 py-10 md:px-10 md:py-14">
        {/* Top bar */}
        <div className="flex w-full max-w-6xl items-center justify-between text-[11px] font-semibold tracking-[0.28em] text-[#8fa39a] uppercase">
          <span>Season 1 / Phase 1</span>
          <span className="hidden sm:inline">Online Football Management</span>
          <span>Build 1.0</span>
        </div>

        {/* Center brand */}
        <div className="flex w-full max-w-4xl flex-1 flex-col items-center justify-center py-10 text-center">
          <div className="fade-in mb-8 flex items-center gap-4">
            <div className="h-px w-12 bg-[#b8ff3c]/50 md:w-24" />
            <div className="flex h-16 w-16 items-center justify-center rounded-sm border border-[#b8ff3c]/40 bg-[#b8ff3c]/10 shadow-[0_0_40px_rgba(184,255,60,0.12)]">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#B8FF3C" strokeWidth="1.4" />
                <path d="M12 7V12L15.5 14" stroke="#B8FF3C" strokeWidth="1.4" strokeLinecap="square" />
                <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#B8FF3C" strokeWidth="1.1" />
              </svg>
            </div>
            <div className="h-px w-12 bg-[#b8ff3c]/50 md:w-24" />
          </div>

          <p className="font-display fade-in mb-3 text-sm font-semibold tracking-[0.45em] text-[#b8ff3c] uppercase [animation-delay:80ms]">
            The Football Management Experience
          </p>
          <h1 className="font-display fade-in text-[4.5rem] leading-[0.86] font-900 tracking-[0.02em] uppercase sm:text-[6.5rem] md:text-[8rem] [animation-delay:120ms]">
            <span className="block text-[#f2f7f4]">Pitch</span>
            <span className="block text-[#b8ff3c]">Dominion</span>
          </h1>
          <p className="fade-in mt-6 max-w-xl text-sm leading-7 tracking-[0.04em] text-[#9aaaa1] md:text-base [animation-delay:180ms]">
            Take control. Build your squad. Define your tactics.
            <span className="hidden sm:inline"> Your club&apos;s story starts now.</span>
          </p>

          {/* Loading block */}
          <div className="fade-in mt-14 w-full max-w-xl [animation-delay:240ms]">
            <div className="mb-3 flex items-end justify-between gap-4">
              <span className="font-display text-[13px] font-semibold tracking-[0.22em] text-[#d6e2db] uppercase">
                {state.error ? "Error" : state.message}
              </span>
              <span className="font-display text-2xl font-700 tabular-nums text-[#b8ff3c]">
                {Math.round(state.progress)}%
              </span>
            </div>
            <div className="h-[3px] w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[#b8ff3c] shadow-[0_0_18px_rgba(184,255,60,0.7)] transition-all duration-500 ease-out"
                style={{ width: `${state.progress}%` }}
              />
            </div>
            <div className="mt-5 flex min-h-[48px] items-start justify-center">
              {state.error ? (
                <div className="text-center">
                  <p className="text-sm text-[#ff8a82]">{state.error}</p>
                  <button
                    className="btn-secondary mt-4 px-5 py-2 text-sm"
                    onClick={() => window.location.reload()}
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <p className="max-w-md text-center text-[13px] leading-6 text-[#8fa39a] transition-opacity duration-300">
                  <span className="mr-2 text-[#b8ff3c]">●</span>
                  {tips[state.tipIndex]}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex w-full max-w-6xl items-end justify-between gap-4 border-t border-white/8 pt-5 text-[10px] tracking-[0.2em] text-[#6e7f77] uppercase">
          <span>© 2026 Pitch Dominion</span>
          <span className="hidden text-center sm:block">A persistent online football world</span>
          <span className="flex items-center gap-2">
            <span className={`inline-block h-1.5 w-1.5 rounded-full ${state.done ? "bg-[#b8ff3c]" : "bg-[#b8ff3c] animate-pulse"}`} />
            {state.done ? "Ready" : "Loading"}
          </span>
        </div>
      </div>
    </main>
  );
}
