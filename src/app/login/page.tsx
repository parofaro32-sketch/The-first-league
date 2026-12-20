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
      <main className="min-h-screen bg-[#090c10] text-[#f3f6f8] flex items-center justify-center">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-[#f5c86a]" />
          <p className="font-display mt-5 text-[11px] font-700 tracking-[0.28em] text-[#8d99a6] uppercase">Checking session...</p>
        </div>
      </main>
    );
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#07090d] text-[#f3f6f8]">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_1000px_520px_at_15%_10%,rgba(245,200,106,0.14),transparent_58%),radial-gradient(ellipse_800px_500px_at_85%_75%,rgba(126,230,195,0.08),transparent_65%),linear-gradient(180deg,#0b1118_0%,#080b10_48%,#06080b_100%)]" />
        <div className="absolute right-[10%] top-[8%] h-[360px] w-[360px] rounded-full border border-white/[0.04]" />
        <div className="absolute right-[12%] top-[12%] h-[220px] w-[220px] rounded-full border border-[#f5c86a]/[0.08]" />
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)", backgroundSize: "88px 88px" }} />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-[1600px] flex-col px-5 md:px-8">
        <header className="flex items-center justify-between border-b border-white/8 py-5">
          <div className="flex items-center gap-4">
            <div className="app-brand-mark" style={{ width: 46, height: 46 }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="currentColor" strokeWidth="1.5" />
                <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="currentColor" strokeWidth="1.1" />
              </svg>
            </div>
            <div>
              <p className="font-display text-[10px] font-700 tracking-[0.3em] text-[#f5c86a] uppercase">Football Management</p>
              <p className="font-display text-xl font-700 tracking-[0.04em] text-[#f3f6f8] uppercase">Pitch Dominion</p>
            </div>
          </div>
          <button onClick={() => router.push("/menu")} className="btn-secondary px-4 py-2.5 text-[12px]">Back to menu</button>
        </header>

        <div className="grid flex-1 gap-8 py-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:py-10">
          <div className="flex flex-col justify-center">
            <p className="font-display mb-3 text-[12px] font-700 tracking-[0.36em] text-[#f5c86a] uppercase">Manager Access</p>
            <h1 className="font-display max-w-4xl text-5xl leading-[0.88] font-700 tracking-[0.01em] uppercase sm:text-7xl md:text-[5.8rem]">
              <span className="text-[#f3f6f8]">Sign in with</span>
              <br />
              <span className="text-[#f5c86a]">Discord</span>
            </h1>
            <p className="mt-6 max-w-xl text-[15px] leading-7 text-[#98a6b3]">
              One click to sign in or create your manager account. No password, no email code. Your club progress is restored automatically when you return.
            </p>

            {error && (
              <div className="mt-6 max-w-xl rounded-lg border border-[#ff6f6a]/25 bg-[#ff6f6a]/[0.06] px-4 py-3 text-sm text-[#ffbfba]">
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
              <div className="panel rounded-xl p-5">
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8d99a6] uppercase">New manager</p>
                <p className="mt-2 text-sm leading-6 text-[#cfd8e1]">First time here? Discord sign-in creates your manager account automatically.</p>
              </div>
              <div className="panel rounded-xl p-5">
                <p className="font-display text-[10px] tracking-[0.2em] text-[#8d99a6] uppercase">Returning manager</p>
                <p className="mt-2 text-sm leading-6 text-[#cfd8e1]">Use the same Discord account and your club and progress will be restored.</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="panel-strong relative overflow-hidden rounded-xl p-6 md:p-7">
              <div className="absolute top-0 right-0 h-40 w-40 translate-x-10 -translate-y-10 rounded-full bg-[#f5c86a]/8 blur-2xl" />
              <p className="font-display text-[11px] font-700 tracking-[0.28em] text-[#aab6c1] uppercase">How it works</p>
              <div className="mt-5 space-y-5">
                {[
                  { n: "1", title: "Connect Discord", text: "Authorize Pitch Dominion with your Discord account." },
                  { n: "2", title: "Pick your club", text: "Choose a server and claim an available club." },
                  { n: "3", title: "Manage your team", text: "Set tactics, scout players, trade and build your legacy." },
                ].map((step) => (
                  <div key={step.n} className="flex items-start gap-4">
                    <span className="flex h-9 w-9 flex-none items-center justify-center rounded-md border border-[#f5c86a]/30 bg-[#f5c86a]/10 font-display text-sm font-800 text-[#f5c86a]">{step.n}</span>
                    <div>
                      <p className="font-display text-base font-700 uppercase text-[#f3f6f8]">{step.title}</p>
                      <p className="mt-1 text-sm leading-6 text-[#98a6b3]">{step.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel rounded-xl p-6">
              <p className="font-display text-[11px] tracking-[0.22em] text-[#8d99a6] uppercase">Secure & simple</p>
              <p className="mt-3 text-sm leading-6 text-[#98a6b3]">
                No passwords to remember. Your manager account is linked to your Discord identity, and your club progress is saved automatically.
              </p>
            </div>
          </div>
        </div>

        <footer className="border-t border-white/8 py-5 text-[11px] tracking-[0.1em] text-[#6e7b87] uppercase">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Pitch Dominion © 2026</span>
            <span>Football management simulation</span>
          </div>
        </footer>
      </div>
    </main>
  );
}
