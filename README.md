# Football Manager — Phase 1 (Core Game Foundation)

A functional online football management game foundation built with Next.js, TypeScript, Prisma, and SQLite (local) / PostgreSQL (production).

## Features (Phase 1)
- Premium loading screen and game-style UI
- Account registration/login with secure password hashing (bcrypt) and DB-backed sessions
- 30 persistent game servers, each with 10 fictional clubs
- One-club-per-user ownership with atomic club claiming
- Resign flow with ownership release
- Randomly generated 25-player squads per club (OVR 55-95, balanced positions)
- Team dashboard and interactive tactical board (20+ formations)
- Persistent lineups (formation, starters, substitutes)

## Local setup (SQLite, zero-config)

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

## Vercel deployment (persistent — recommended)

To keep accounts, sessions, club ownership, and squads persistent on Vercel, connect a PostgreSQL database (Vercel Postgres / Neon / Supabase).

1. In Vercel, add a Postgres database to the project (Vercel Postgres or Neon integration).
2. Make sure `DATABASE_URL` is set to the Postgres connection string (Vercel Postgres integration sets this automatically).
3. Set `SESSION_SECRET` to a long random value in Vercel environment variables.
4. Deploy.

The build automatically:
- selects the PostgreSQL Prisma schema when `DATABASE_URL` is Postgres (`scripts/use-schema.mjs`)
- runs `prisma generate`
- runs `prisma db push` to create tables
- builds Next.js

Schema files:
- `prisma/schema.sqlite.prisma` (local SQLite)
- `prisma/schema.postgres.prisma` (Vercel/Postgres)

## Vercel demo mode (no DB configured)

If no Postgres `DATABASE_URL` is configured on Vercel, the app falls back to a temporary SQLite DB in `/tmp` and auto-seeds on cold start so the UI can boot. **This is ephemeral demo mode only**: accounts/sessions/club ownership can reset across cold starts or instances. Use Postgres for real persistence.

## Environment variables
- `DATABASE_URL` - SQLite file URL locally (`file:./dev.db`) or Postgres URL in production
- `SESSION_SECRET` - long random secret for session token hashing/signing context

## Debugging (game log)
- Runtime errors are logged to:
  - `logs/game.log` (local/project)
  - `/tmp/pitch-dominion-game.log` (serverless-friendly)
- Inspect recent log lines:
  - `GET /api/debug/log?lines=200`
- Loading/API errors return details to help diagnose startup/DB issues.
