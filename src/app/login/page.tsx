"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  
  // Check for Discord login callback
  const discordLogin = searchParams.get("discord_login");
  const discordId = searchParams.get("discord_id");
  const session = searchParams.get("session");

  // Restore session from callback
  useEffect(() => {
    if (session) {
      try {
        const parsed = JSON.parse(Buffer.from(session, "base64").toString());
        // Store user session - simplified
        localStorage.setItem("user_session", session);
        router.push("/dashboard");
      } catch (e) {
        console.error("Failed to parse session", e);
      }
    }
  }, [router, session]);

  // Handle Discord login
  useEffect(() => {
    if (discordLogin === "1" && discordId) {
      // User just completed Discord auth, redirect to dashboard
      router.push("/dashboard");
    }
  }, [discordLogin, discordId, router]);

  return (
    <main className="min-h-screen bg-[#070b09] text-[#eef5f1]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_900px_500px_at_15%_10%,rgba(184,255,60,0.12),transparent_60%),radial-gradient(ellipse_700px_500px_at_85%_75%,rgba(31,122,69,0.20),transparent_65%),linear-gradient(180deg,#0a100d_0%,#070b09_45%,#060a08_100%)]" />
      <div className="relative mx-auto flex min-h-screen max-w-[1600px] flex-col px-5 md:px-8">
        {/* Top nav */}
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

        {/* Main content */}
        <div className="grid flex-1 gap-8 py-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-end lg:py-10">
          {/* Left: hero */}
          <div className="flex flex-col justify-center">
            <p className="font-display mb-3 text-[13px] font-semibold tracking-[0.35em] text-[#b8ff3c] uppercase">
              {discordLogin === "1" ? "Discord Login Successful" : "Football Management"}
            </p>
            <h1 className="font-display max-w-4xl text-5xl leading-[0.9] font-800 tracking-[0.02em] uppercase sm:text-7xl md:text-[5.5rem]">
              {discordLogin === "1"
                ? "Welcome, Discord Manager!"
                : "Build your football legacy"}
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-[#98a8a0]">
              {discordLogin === "1"
                ? "Your Discord account has been linked. You can now access your club dashboard."
                : "Take charge of a real club, build your squad, and make the tactical decisions that define your era."}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              {discordLogin !== "1" && (
                <button className="btn-primary px-7 py-4 text-[15px]" onClick={() => {
                  // Redirect to Discord auth
                  const redirectUri = "http://localhost:3000/api/auth/callback/discord";
                  const scopes = "identify";
                  const clientId = process.env.DISCORD_CLIENT_ID;
                  const authUrl = `https://discord.com/api/oauth2/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scopes}`;
                  window.location.href = authUrl;
                }}>
                  Sign in with Discord
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="ml-1">
                    <path d="M5 12H19M19 12L13 6M19 12L13 18" stroke="currentColor" strokeWidth="1.8" />
                  </svg>
                </button>
              )}
              {discordLogin === "1" && (
                <button className="btn-secondary px-7 py-4 text-[15px]">
                  Continue to dashboard
                </button>
              )}
            </div>

            {/* Quick access cards */}
            <div className="mt-10">
              <p className="font-display mb-4 text-[11px] tracking-[0.24em] text-[#8fa39a] uppercase">Quick access</p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <a href="/dashboard" className="panel group flex items-start gap-4 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#b8ff3c]/25 hover:bg-[#15201b]">
                  <div className="flex h-10 w-10 flex-none items-center justify-center border border-white/10 bg-white/[0.03] text-[#b8ff3c] group-hover:border-[#b8ff3c]/25">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM16 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20c0-2.8 2.2-5 5-5s5 2.2 5 5" stroke="currentColor" strokeWidth="1.5"/></svg>
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-base font-800 uppercase tracking-[0.03em] text-[#f2f7f4]">Dashboard</p>
                    <p className="mt-1 text-[12px] leading-7 text-[#8fa39a]">Squad overview and club control</p>
                  </div>
                </a>
                <a href="/servers" className="panel group flex items-start gap-4 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[#b8ff3c]/25 hover:bg-[#15201b]">
                  <div className="flex h-10 w-10 flex-none items-center justify-center border border-white/10 bg-white/[0.03] text-[#b8ff3c] group-hover:border-[#b8ff3c]/25">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3 20 7v5c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V7l8-4Z" stroke="currentColor" strokeWidth="1.5"/></svg>
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-base font-800 uppercase tracking-[0.03em] text-[#f2f7f4]">Servers</p>
                    <p className="mt-1 text-[12px] leading-7 text-[#8fa39a]">Choose a server and claim your club</p>
                  </div>
                </a>
              </div>
            </div>
          </div>

          {/* Right: status card */}
          <div className="flex flex-col gap-4">
            <div className="panel-strong relative overflow-hidden p-6 md:p-7">
              <div className="absolute top-0 right-0 h-40 w-40 translate-x-10 -translate-y-10 rounded-full bg-[#b8ff3c]/6 blur-2xl" />
              <div className="flex items-start justify-between gap-4">
                <p className="font-display text-[11px] font-semibold tracking-[0.28em] text-[#9ab09d] uppercase">Current club</p>
                {discordLogin === "1" ? (
                  <span className="border border-white/10 bg-black/20 px-2.5 py-1 font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">
                    Linked via Discord
                  </span>
                ) : (
                  <div>
                    <p className="font-display text-3xl font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">No club</p>
                    <p className="mt-3 max-w-md text-sm leading-7 text-[#93a39a]">
                      Sign in with Discord to link your account and claim a club.
                    </p>
                  </div>
                )}
              </div>

              {discordLogin === "1" ? (
                <div className="mt-5">
                  <div className="flex items-center gap-5">
                    <div className="pulse-glow rounded-sm">
                      {/* Simple Discord badge */}
                      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <circle cx="12" cy="12" r="10" stroke="#5865F2" strokeWidth="2" />
                        <path d="M8 12l4-5 4 5V7a5 5 0 0 1 10 0v5l4 5" fill="none" stroke="#5865F2" strokeWidth="2" />
                      </svg>
                    </div>
                    <div>
                      <p className="font-display text-2xl font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">Discord Connected</p>
                      <p className="mt-1 text-sm text-[#9aaaa1]">User ID: {discordId?.slice(0, 8)}...</p>
                    </div>
                  </div>

                  <div className="mt-6 grid grid-cols-3 gap-3 border-t border-white/10 pt-5">
                    <div className="text-center">
                      <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Status</p>
                      <p className="font-display text-sm font-700 text-[#b8ff3c] uppercase">Active</p>
                    </div>
                    <div className="text-center">
                      <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Clubs</p>
                      <p className="font-display text-sm text-[#d7e5dc]">1</p>
                    </div>
                    <div className="text-center">
                      <p className="font-display text-[10px] tracking-[0.16em] text-[#8fa39a] uppercase">Servers</p>
                      <p className="font-display text-sm text-[#d7e5dc]">1</p>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-3">
                    <a href="/dashboard" className="btn-primary px-5 py-3 text-[12px]">Open dashboard</a>
                    <a href="/servers" className="btn-secondary px-5 py-3 text-[12px]">Browse servers</a>
                  </div>
                </div>
              ) : (
                <div className="mt-6 border border-dashed border-white/15 bg-black/15 px-5 py-6">
                  <p className="font-display text-lg font-700 tracking-[0.04em] text-[#f2f7f4] uppercase">No club assigned</p>
                  <p className="mt-2 text-sm leading-6 text-[#93a39a]">
                    You're signed out. Sign in with Discord to claim a club and begin your manager career.
                  </p>
                  <button className="btn-primary mt-4 px-5 py-3 text-[13px]" onClick={() => {
                    const redirectUri = "http://localhost:3000/api/auth/callback/discord";
                    const scopes = "identify";
                    const clientId = process.env.DISCORD_CLIENT_ID;
                    const authUrl = `https://discord.com/api/oauth2/authorize?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${scopes}`;
                    window.location.href = authUrl;
                  }}>
                    Sign in with Discord
                  </button>
                </div>
              )}
            </div>

            <div className="panel p-6">
              <p className="font-display text-[11px] tracking-[0.22em] text-[#8fa39a] uppercase">Career snapshot</p>
              <div className="mt-4 space-y-4">
                <div className="border border-white/10 bg-black/20 p-4">
                  <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Authentication</p>
                  <p className="mt-2 text-sm text-[#cddad3]">
                    {discordLogin === "1" ? "Linked via Discord OAuth" : "Not authenticated"}
                  </p>
                </div>
              </div>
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
