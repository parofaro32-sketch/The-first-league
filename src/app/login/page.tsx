"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type MePayload = {
  user: {
    id: string;
    email: string | null;
    managerName: string | null;
    club: { id: string; name: string } | null;
  } | null;
  configured: boolean;
  authenticated?: boolean;
  needsProfile?: boolean;
  email?: string | null;
};

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "";

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [signedInUser, setSignedInUser] = useState<MePayload["user"] | null>(null);
  const [mode, setMode] = useState<"signin" | "signup">("signin");

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  function destinationFor(user: { club: { id: string } | null } | null) {
    if (next) return next;
    if (user?.club) return "/dashboard";
    return "/servers";
  }

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        const data: MePayload = await res.json().catch(() => ({ user: null, configured: false }));
        if (!mounted) return;
        setConfigured(data.configured);
        if (data.user) {
          if (next) {
            router.replace(next);
            return;
          }
          setSignedInUser(data.user);
        } else if (data.authenticated && data.needsProfile) {
          setEmail(data.email || "");
          setMode("signup");
          setInfo("Your email is verified. Choose a manager name to finish setup.");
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

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const normalized = email.trim().toLowerCase();
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError("Enter a valid email address.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalized, next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not send verification code.");
        return;
      }
      setEmail(normalized);
      setMode("code");
      setResendCooldown(60);
      setInfo(`We sent a verification code to ${normalized}. Enter it below, or click the verification link in the same email.`);
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const trimmed = code.trim();
    if (trimmed.length < 4) {
      setError("Enter the verification code from your email.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), code: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Verification failed.");
        return;
      }
      if (data.needsProfile) {
        setMode("profile");
        setInfo("Email verified. Choose your manager name to continue.");
        return;
      }
      // Signed in and profile exists.
      const dest = destinationFor(data.user || null);
      router.push(dest);
      router.refresh();
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleCompleteProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const name = managerName.trim().replace(/\s+/g, " ");
    if (name.length < 2) {
      setError("Manager name must be at least 2 characters.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/complete-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ managerName: name }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not save your profile.");
        return;
      }
      const dest = destinationFor(data.user || null);
      router.push(dest);
      router.refresh();
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    if (resendCooldown > 0 || loading) return;
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/send-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not resend code.");
        return;
      }
      setResendCooldown(60);
      setInfo(`A new code was sent to ${email.trim().toLowerCase()}.`);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSignOut() {
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      try {
        const supabase = createSupabaseBrowserClient();
        await supabase.auth.signOut();
      } catch {
        // server-side logout already attempted
      }
      setSignedInUser(null);
      setMode("signin");
      setCode("");
      setManagerName("");
      setInfo("Signed out.");
      router.refresh();
    } catch {
      setError("Failed to sign out.");
    } finally {
      setLoading(false);
    }
  }

  // Discord login helper
  async function handleDiscordLogin() {
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      // Use NextAuth signIn with Discord provider
      // NextAuth will redirect to Discord, then callback URL will sign in user
      await import("next-auth/react").then(({ signIn }) => {
        signIn("discord", { callbackUrl: next || "/dashboard" });
      });
    } catch {
      setError("Network error while signing in with Discord.");
    } finally {
      setLoading(false);
    }
  }

  // -----------------------------------------------------------------
  // UI
  // -----------------------------------------------------------------
  const notConfigured = configured === false;

  return (
    <main className="page-shell flex min-h-screen items-center justify-center">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_700px_420px_at_20%_20%,rgba(184,255,60,0.10),transparent_60%),radial-gradient(ellipse_500px_400px_at_80%_80%,rgba(31,122,69,0.16),transparent_65%)]" />
      <div className="relative grid w-full max-w-5xl overflow-hidden border border-white/10 bg-[#0d1412] shadow-[0_20px_80px_rgba(0,0,0,0.45)] lg:grid-cols-[1.1fr_0.9fr]">
        <div className="relative hidden min-h-[620px] border-r border-white/10 p-10 lg:flex lg:flex-col lg:justify-between">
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
              {mode === "signup" ? "Create your account" : mode === "code" ? "Confirm your email" : "Welcome back"}
            </h1>
            <p className="mt-5 max-w-md text-sm leading-7 text-[#98a8a0]">
              {mode === "signup"
                ? "Sign up with Discord — no email, no password. Your manager name will be based on your Discord tag."
                : mode === "code"
                  ? "Check your email for a verification code (or click the link in the same email)."
                  : "Sign in with Discord to continue managing your club."}
            </p>
          </div>
          <div className="relative text-[11px] tracking-[0.18em] text-[#6e7f77] uppercase">
            {mode === "signup"
              ? "Discord OAuth / Persistent career"
              : "Secure email verification / Persistent career"}
          </div>
        </div>

        <div className="p-7 md:p-10">
          <div className="mb-8 flex items-center justify-between gap-4">
            <div>
              <p className="font-display text-[11px] font-semibold tracking-[0.28em] text-[#b8ff3c] uppercase">
                {mode === "signup" ? "Sign up" : mode === "code" ? "Verify email" : "Sign in"}
              </p>
              <h2 className="font-display mt-2 text-4xl font-800 uppercase text-[#f2f7f4]">
                {mode === "signup" ? "Continue with Discord" : mode === "code" ? "Enter your code" : "Sign in with Discord"}
              </h2>
            </div>
            <Link href="/menu" className="text-sm text-[#93a39a] hover:text-white lg:hidden">Menu</Link>
          </div>

          {checking ? (
            <p className="text-sm text-[#93a39a]">Checking session...</p>
          ) : notConfigured ? (
            <div className="space-y-5">
              <div className="border border-[#e7c66a]/30 bg-[#e7c66a]/[0.06] px-5 py-5">
                <p className="font-display text-sm font-700 uppercase tracking-[0.05em] text-[#f5ead0]">Discord OAuth setup required</p>
                <p className="mt-3 text-sm leading-7 text-[#d8ccb0]">
                  Discord credentials are missing. Add DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET to your .env.local or Vercel environment variables to enable Discord sign‑in.
                </p>
                <p className="mt-4 text-sm leading-7 text-[#d8ccb0]">
                  In your Discord Developer Portal, add the Redirect URI:
                  <code className="font-mono text-[12px] block mt-2">http://localhost:3000/api/auth/callback/discord</code>
                </p>
              </div>
              <p className="text-sm text-[#93a39a]">
                Already configured it?{" "}
                <button className="font-semibold text-[#b8ff3c] hover:underline" onClick={() => window.location.reload()}>Reload</button>
              </p>
            </div>
          ) : (
            <>
              {mode === "signup" && (
                <div className="mb-5 border border-[#b8ff3c]/20 bg-[#b8ff3c]/6 px-4 py-3 text-sm text-[#dcead8]">
                  <p className="font-display text-[10px] tracking-[0.12em] text-[#8fa39a] uppercase">Verify your Discord identity</p>
                  <p className="mt-1 text-sm text-[#eef5f1]">
                    We’ll sign you in via Discord. The first time we’ll create a manager profile using the name before the # in your Discord tag (e.g. “Alex” from “Alex#1234”). You can change it later.
                  </p>
                  <button
                    type="button"
                    className="btn-primary w-full mt-3"
                    onClick={handleDiscordLogin}
                    disabled={loading}
                  >
                    {loading ? "Signing in with Discord…" : "Sign up with Discord"}
                  </button>
                  <p className="mt-3 text-sm text-[#7f8f87]">
                    No email or password required. Your account is tied to Discord.
                  </p>
                </div>
              )}

              {mode === "code" && (
                <form onSubmit={handleVerifyCode} className="space-y-5">
                  <div>
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <label className="label mb-0" htmlFor="code">Verification code</label>
                      <button type="button" className="text-[11px] font-semibold tracking-[0.08em] text-[#8fa39a] uppercase hover:text-white" onClick={() => { setMode("signin"); setEmail(""); setError(null); setInfo(null); }}>
                        Change method
                      </button>
                    </div>
                    <input
                      id="code"
                      className="input-field text-center font-display text-2xl tracking-[0.28em]"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 8))}
                      placeholder="000000"
                      maxLength={8}
                      required
                    />
                    <p className="mt-2 text-xs text-[#7f8f87]">
                      Code sent to <span className="text-[#cddad3]">{email}</span>.
                    </p>
                    <button type="submit" className="btn-primary w-full" disabled={loading}>
                      {loading ? "Verifying..." : "Verify code"}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary w-full"
                      onClick={handleResend}
                      disabled={loading || resendCooldown > 0}
                    >
                      {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : "Resend code"}
                    </button>
                  </div>
                </form>
              )}

              {mode === "profile" && (
                <form onSubmit={handleCompleteProfile} className="space-y-5">
                  <div className="border border-white/10 bg-white/[0.03] px-4 py-3">
                    <p className="text-[11px] tracking-[0.12em] text-[#8fa39a] uppercase">Verified email</p>
                    <p className="mt-1 text-sm text-[#eef5f1]">{email || "Your account"}</p>
                  </div>
                  <div>
                    <label className="label" htmlFor="managerName">Manager name</label>
                    <input
                      id="managerName"
                      className="input-field"
                      type="text"
                      autoComplete="nickname"
                      value={managerName}
                      onChange={(e) => setManagerName(e.target.value)}
                      placeholder="e.g. Alex Morgan"
                      minLength={2}
                      maxLength={24}
                      required
                    />
                    <p className="mt-2 text-xs text-[#7f8f87]">
                      This is the name shown in-game. 2-24 characters.
                    </p>
                  </div>
                  <button type="submit" className="btn-primary w-full" disabled={loading}>
                    {loading ? "Saving..." : "Continue"}
                  </button>
                  <button type="button" className="btn-secondary w-full" onClick={handleSignOut} disabled={loading}>
                    Use a different email
                  </button>
                </form>
              )}

              {info && (
                <div className="mb-5 border border-[#b8ff3c]/20 bg-[#b8ff3c]/6 px-4 py-3 text-sm text-[#dcead8]">
                  {info}
                </div>
              )}

              {error && (
                <div className="mb-5 border border-[#ff6a5f]/30 bg-[#ff6a5f]/8 px-4 py-3 text-sm text-[#ffb0aa]">
                  {error}
                </div>
              )}

              <div className="mt-8 border-t border-white/10 pt-6">
                <p className="text-sm text-[#93a39a]">
                  {mode === "signup"
                    ? "No password needed. Your account is secured by your Discord inbox."
                    : "No password needed. Your account is secured by your email inbox."
                }
                </p>
                <p className="mt-4 text-sm">
                  <Link href="/menu" className="text-[#93a39a] hover:text-white">← Back to main menu</Link>
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
