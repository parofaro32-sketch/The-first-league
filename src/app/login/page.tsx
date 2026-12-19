"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();

  // Check URL for discord login state
  useEffect(() => {
    // Try to get params from URL
    const urlParams = new URLSearchParams(window.location.search);
    const discordLogin = urlParams.get("discord_login");
    const discordId = urlParams.get("discord_id");
    const session = urlParams.get("session");

    if (discordLogin === "1" && discordId) {
      router.push("/dashboard");
    }
  }, [router]);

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
              Connect your Discord account
            </p>
            <h1 className="font-display max-w-4xl text-5xl leading-[0.9] font-800 tracking-[0.02em] uppercase sm:text-7xl md:text-[5.5rem]">
              Manage your football legacy
            </h1>
            <p className="mt-5 max-w-xl text-[15px] leading-7 text-[#98a8a0]">
              Sign in with Discord to claim your club, build your squad, and set your tactics.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button className="btn-primary px-7 py-4 text-[15px]" onClick={() => {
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
            </div>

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

          <div className="flex flex-col gap-4">
            <div className="panel-strong relative overflow-hidden p-6 md:p-7">
              <div className="absolute top-0 right-0 h-40 w-40 translate-x-10 -translate-y-10 rounded-full bg-[#b8ff3c]/6 blur-2xl" />
              <div className="flex items-start justify-between gap-4">
                <p className="font-display text-[11px] font-semibold tracking-[0.28em] text-[#9ab09d] uppercase">Current club</p>
                <p className="font-display text-lg font-800 uppercase tracking-[0.02em] text-[#f2f7f4]">No club signed in</p>
              </div>

              <p className="mt-6 text-sm leading-6 text-[#93a39a]">
                Connect your Discord account to claim a club and begin your manager career.
              </p>
            </div>

            <div className="panel p-6">
              <p className="font-display text-[11px] tracking-[0.22em] text-[#8fa39a] uppercase">Authentication</p>
              <div className="mt-4 space-y-4">
                <div className="border border-white/10 bg-black/20 p-4">
                  <p className="font-display text-[10px] tracking-[0.2em] text-[#8fa39a] uppercase">Method</p>
                  <p className="mt-2 text-sm text-[#cddad3]">
                    Discord OAuth - no email, no password required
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
