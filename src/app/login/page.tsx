"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [nextPath, setNextPath] = useState("");
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error");
    const next = params.get("next") || "";
    if (err) setError(err === "discord_not_configured" ? "Discord sign-in is not configured on the server." : err);
    if (next.startsWith("/") && !next.startsWith("//")) setNextPath(next);

    let mounted = true;
    (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await fetch("/api/auth/me", { cache: "no-store" });
          const data = await res.json().catch(() => ({}));
          if (!mounted) return;
          if (res.ok && data?.user?.club) {
            router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
            return;
          }
          if (res.ok && data?.user) {
            router.replace("/servers");
            return;
          }
          if (res.ok) {
            // Definitively not logged in.
            break;
          }
          // Transient server error: retry.
          if (res.status >= 500 && attempt < 2) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
          break;
        } catch {
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
            continue;
          }
        }
      }
      if (mounted) setChecking(false);
    })();
    return () => { mounted = false; };
  }, [router]);

  function signInWithDiscord() {
    const url = new URL("/api/auth/discord", window.location.origin);
    if (nextPath) url.searchParams.set("next", nextPath);
    window.location.href = url.toString();
  }

  if (checking) {
    return (
      <main className="min-h-screen bg-[#070b09] text-[#eef5f1] flex items-center justify-center">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-[#b8ff3c]" />
          <p className="font-display mt-5 text-[12px] font-semibold tracking-[0.25em] text-[#8fa39a] uppercase">Checking session...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#070b09] text-[#eef5f1]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_900px_500px_at_15%_10%,rgba(184,255,60,0.12),transparent_60%),radial-gradient(ellipse_700px_500px_at_85%_75%,rgba(31,122,69,0.20),transparent_65%),linear-gradient(180deg,#0a100d_0%,#070b09_45%,#060a08_100%)]" />
      <div className="relative mx-auto flex min-h-screen max-w-[1600px] flex-col px-5 md:px-8">
        <header className="flex items-center justify-between border-b border-white/10 py-5">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 items-center justify-center border border-[#b8ff3c]/35 bg-[#b8ff3c]/10">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#B8FF3C" strokeWidth="1.4" />
                <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#B8FF3C" strokeWidth="1.1" />
              </svg>
            </div>
            <div>
              <p className="font-display text-[10px] font-semibold tracking-[0.3em] text-[#b8ff3c] uppercase">Football Management</p>
              <p className="font-display text-xl font-800 tracking-[0.04em] text-[#f2f7f4] uppercase">Pitch Dominion</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <a href="/menu" className="text-sm text-[#8fa39a] hover:text-white">Menu</a>
          </div>
        </header>

        <div className="grid flex-1 gap-8 py-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:py-10">
          <div className="flex flex-col justify-center">
            <p className="font-display mb-3 text-[13px] font-semibold tracking-[0.35em] text-[#b8ff3c] uppercase">
              Manager Access
            </p>
            <h1 className="font-display max-w-4xl text-5xl leading-[0.9] font-800 tracking-[0.02em] uppercase sm:text-7xl md:text-[5.5rem]">
              <span className="text-[#f2f7f4]">Sign in with</span>
              <br />
              <span className="text-[#b8ff3c]">Discord</span>
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-[#98a8a0]">
              One click to sign in or create your manager account. No password, no email code. After sign-in you can pick your club and start managing.
            </p>

            {error && (
              <div className="mt-6 max-w-xl border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 px-4 py-3 text-sm text-[#ffb0aa]">
                {error}
              </div>
            )}

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button className="btn-primary px-7 py-4 text-[15px]" onClick={signInWithDiscord}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="mr-1">
                  <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/>
                </svg>
                Continue with Discord
              </button>
              <button className="btn-secondary px-6 py-4 text-[14px]" onClick={() => router.push("/menu")}>
                Back to menu
              </button>
            </div>

            <div className="mt-10 grid max-w-xl gap-3 sm:grid-cols-2">
              <div className="panel p-4">
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">New manager</p>
                <p className="mt-2 text-sm leading-6 text-[#cddad3]">First time here? Discord sign-in creates your manager account automatically.</p>
              </div>
              <div className="panel p-4">
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Returning manager</p>
                <p className="mt-2 text-sm leading-6 text-[#cddad3]">Use the same Discord account and your club/lineup will be restored.</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="panel-strong relative overflow-hidden p-6 md:p-7">
              <div className="absolute top-0 right-0 h-40 w-40 translate-x-10 -translate-y-10 rounded-full bg-[#b8ff3c]/6 blur-2xl" />
              <p className="font-display text-[11px] font-semibold tracking-[0.28em] text-[#9ab09d] uppercase">How it works</p>
              <div className="mt-5 space-y-4">
                <div className="flex items-start gap-4">
                  <span className="flex h-8 w-8 flex-none items-center justify-center border border-[#b8ff3c]/30 bg-[#b8ff3c]/10 font-display text-sm font-800 text-[#b8ff3c]">1</span>
                  <div>
                    <p className="font-display text-base font-700 uppercase text-[#f2f7f4]">Connect Discord</p>
                    <p className="mt-1 text-sm leading-6 text-[#93a39a]">Authorize Pitch Dominion with your Discord account.</p>
                  </div>
                </div>
                <div className="flex items-start gap-4">
                  <span className="flex h-8 w-8 flex-none items-center justify-center border border-[#b8ff3c]/30 bg-[#b8ff3c]/10 font-display text-sm font-800 text-[#b8ff3c]">2</span>
                  <div>
                    <p className="font-display text-base font-700 uppercase text-[#f2f7f4]">Pick your club</p>
                    <p className="mt-1 text-sm leading-6 text-[#93a39a]">Choose a server and claim an available club.</p>
                  </div>
                </div>
                <div className="flex items-start gap-4">
                  <span className="flex h-8 w-8 flex-none items-center justify-center border border-[#b8ff3c]/30 bg-[#b8ff3c]/10 font-display text-sm font-800 text-[#b8ff3c]">3</span>
                  <div>
                    <p className="font-display text-base font-700 uppercase text-[#f2f7f4]">Manage your team</p>
                    <p className="mt-1 text-sm leading-6 text-[#93a39a]">Set tactics, edit your lineup, and build your legacy.</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="panel p-6">
              <p className="font-display text-[11px] tracking-[0.22em] text-[#8fa39a] uppercase">Secure & simple</p>
              <p className="mt-3 text-sm leading-6 text-[#93a39a]">
                No passwords to remember. Your manager account is linked to your Discord identity, and your club progress is saved automatically.
              </p>
            </div>
          </div>
        </div>

        <footer className="border-t border-white/8 py-5 text-[11px] tracking-[0.1em] text-[#6e7d76] uppercase">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Pitch Dominion © 2026</span>
            <span>Football management simulation</span>
          </div>
        </footer>
      </div>
    </main>
  );
}
