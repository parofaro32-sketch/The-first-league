"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/menu";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data = await res.json();
        if (!mounted) return;
        if (data.user) {
          router.replace(next);
          return;
        }
      } catch {
        // ignore
      } finally {
        if (mounted) setChecking(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [router, next]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Login failed. Please try again.");
        return;
      }
      router.push(next);
      router.refresh();
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page-shell flex min-h-screen items-center justify-center">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_700px_420px_at_20%_20%,rgba(184,255,60,0.10),transparent_60%),radial-gradient(ellipse_500px_400px_at_80%_80%,rgba(31,122,69,0.16),transparent_65%)]" />
      <div className="relative grid w-full max-w-5xl overflow-hidden border border-white/10 bg-[#0d1412] shadow-[0_20px_80px_rgba(0,0,0,0.45)] lg:grid-cols-[1.1fr_0.9fr]">
        <div className="relative hidden min-h-[560px] border-r border-white/10 p-10 lg:flex lg:flex-col lg:justify-between">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_500px_300px_at_30%_20%,rgba(184,255,60,0.12),transparent_60%),linear-gradient(180deg,#101a16_0%,#0a100d_100%)]" />
          <div className="absolute inset-0 opacity-[0.06]" style={{ backgroundImage: "linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px)", backgroundSize: "56px 56px" }} />
          <div className="relative">
            <Link href="/menu" className="inline-flex items-center gap-3 text-[#9aaaa1] hover:text-white">
              <span className="flex h-10 w-10 items-center justify-center border border-[#b8ff3c]/35 bg-[#b8ff3c]/10">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M12 2L20 6V12C20 17 16.5 20.5 12 22C7.5 20.5 4 17 4 12V6L12 2Z" stroke="#B8FF3C" strokeWidth="1.4" />
                  <path d="M8.2 9.2L12 7L15.8 9.2L14.4 13.2H9.6L8.2 9.2Z" stroke="#B8FF3C" strokeWidth="1.1" />
                </svg>
              </span>
              <span className="font-display text-sm font-700 tracking-[0.18em] uppercase">Pitch Dominion</span>
            </Link>
          </div>
          <div className="relative">
            <p className="font-display text-[13px] font-semibold tracking-[0.35em] text-[#b8ff3c] uppercase">Manager Access</p>
            <h1 className="font-display mt-4 text-6xl leading-[0.88] font-800 uppercase text-[#f2f7f4]">
              Return to
              <br />
              <span className="text-[#b8ff3c]">the touchline</span>
            </h1>
            <p className="mt-5 max-w-md text-sm leading-7 text-[#98a8a0]">
              Sign in to manage your club, adjust your tactics, and continue your season.
            </p>
          </div>
          <div className="relative text-[11px] tracking-[0.18em] text-[#6e7f77] uppercase">
            Persistent account / Secure session
          </div>
        </div>

        <div className="p-7 md:p-10">
          <div className="mb-8 flex items-center justify-between gap-4">
            <div>
              <p className="font-display text-[11px] font-semibold tracking-[0.28em] text-[#b8ff3c] uppercase">Sign in</p>
              <h2 className="font-display mt-2 text-4xl font-800 uppercase text-[#f2f7f4]">Manager login</h2>
            </div>
            <Link href="/menu" className="text-sm text-[#93a39a] hover:text-white lg:hidden">Menu</Link>
          </div>

          {checking ? (
            <p className="text-sm text-[#93a39a]">Checking session...</p>
          ) : (
            <form onSubmit={onSubmit} className="space-y-5">
              <div>
                <label className="label" htmlFor="username">Username</label>
                <input
                  id="username"
                  className="input-field"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter your username"
                  maxLength={20}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="password">Password</label>
                <input
                  id="password"
                  className="input-field"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  maxLength={72}
                  required
                />
              </div>

              {error && (
                <div className="border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 px-4 py-3 text-sm text-[#ffb0aa]">
                  {error}
                </div>
              )}

              <button type="submit" className="btn-primary w-full" disabled={loading}>
                {loading ? "Signing in..." : "Sign in"}
              </button>
            </form>
          )}

          <div className="mt-8 border-t border-white/10 pt-6">
            <p className="text-sm text-[#93a39a]">
              No account yet?{" "}
              <Link href={`/register?next=${encodeURIComponent(next)}`} className="font-semibold text-[#b8ff3c] hover:underline">
                Create one
              </Link>
            </p>
            <p className="mt-4 text-sm">
              <Link href="/menu" className="text-[#93a39a] hover:text-white">← Back to main menu</Link>
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="page-shell flex min-h-screen items-center justify-center"><p className="text-[#93a39a]">Loading...</p></main>}>
      <LoginForm />
    </Suspense>
  );
}
