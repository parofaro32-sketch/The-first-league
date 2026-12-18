# Football Manager — Phase 1 (Core Game Foundation)

A functional online football management game foundation built with Next.js, TypeScript, Prisma, and SQLite.

## Features (Phase 1)
- Premium loading screen and game-style UI
- Account registration/login with secure password hashing (bcrypt) and DB-backed sessions
- 30 persistent game servers, each with 10 fictional clubs
- One-club-per-user ownership with atomic club claiming
- Resign flow with ownership release
- Randomly generated 25-player squads per club (OVR 55-95, balanced positions)
- Team dashboard and interactive tactical board (20+ formations)
- Persistent lineups (formation, starters, substitutes)

## Local setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create the database and seed servers/clubs/players:
   ```bash
   npm run db:setup
   ```
3. Start the dev server:
   ```bash
   npm run dev
   ```
4. Open http://localhost:3000

## Environment variables
- `DATABASE_URL` - database URL (defaults to local SQLite file `dev.db`)
- `SESSION_SECRET` - long random secret used to sign session tokens

## Vercel deployment notes
- `vercel.json` is included.
- On Vercel, a relative SQLite file (like `file:./dev.db`) is not writable at runtime. The app automatically falls back to a writable SQLite DB at `/tmp/pitch-dominion.db` and auto-creates/seeds schema on first boot.
- **Important:** `/tmp` storage on Vercel is ephemeral (it can reset on cold starts/redeploys). This makes the demo boot and work, but it is not durable long-term persistence.
- For real persistent production data on Vercel, use a hosted database (recommended: Vercel Postgres / Neon / Turso) and set `DATABASE_URL` (and `SESSION_SECRET`) in Vercel project environment variables. If you switch to Postgres, update the Prisma datasource provider in `prisma/schema.prisma` accordingly.

## Debugging (game log)
- Runtime errors are logged to:
  - `logs/game.log` (project/local)
  - `/tmp/pitch-dominion-game.log` (serverless-friendly)
- You can also inspect recent log lines via the debug endpoint:
  - `GET /api/debug/log?lines=200`
- The loading screen shows initialization errors (including API error detail) instead of failing silently.
