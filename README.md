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
- `DATABASE_URL` - Prisma database URL (defaults to local SQLite file `dev.db`)
- `SESSION_SECRET` - long random secret used to sign session tokens

## Notes for deployment
- This project uses SQLite by default for a fully working persistent local setup.
- For production/serverless deployment (including Vercel), use a hosted persistent database (e.g. Turso/libSQL or PostgreSQL) and update the Prisma datasource provider/URL accordingly. Serverless filesystems are ephemeral.
- Game servers/clubs/players are seeded once and persisted in the database.
