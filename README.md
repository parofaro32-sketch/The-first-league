# Pitch Dominion (Football Manager Game)

Online football management game (Phase 1 foundation) built with Next.js + Prisma.

## What this version includes

- Premium main menu + club dashboard UI
- Email OTP authentication via Supabase (no passwords)
- First-time manager profile creation (manager name)
- 30 servers with 10 clubs each (300 clubs total)
- One-club-per-user ownership with atomic claim + resign flow
- 25-player squads per club (generated once, persisted)
- Tactical board lineup editor (22 formations, drag repositioning, bench swaps, save/restore)
- Server-authoritative lineup validation (GK rules, no duplicates, full squad coverage)
- Persistent storage via Prisma (SQLite locally, Postgres on Vercel when `DATABASE_URL` is Postgres)

## Tech

- Next.js (App Router) + TypeScript
- Tailwind CSS (v4)
- Prisma ORM
- Supabase Auth (email OTP)
- SQLite for local development (default)
- Postgres-ready for Vercel deployment

## Local setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment:
   ```bash
   cp .env.example .env
   ```
   Fill in:
   - `DATABASE_URL="file:./dev.db"` (local SQLite)
   - `SESSION_SECRET` (any long random string)
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`

3. Create DB schema and seed initial game data:
   ```bash
   npm run db:setup
   ```

4. Start dev server:
   ```bash
   npm run dev
   ```

Open http://localhost:3000

## Supabase setup (required for sign-in)

This app uses Supabase email OTP (one-time code). No password fields.

1. Create a Supabase project.
2. In **Project Settings > API**, copy:
   - Project URL -> `NEXT_PUBLIC_SUPABASE_URL`
   - anon/publishable key -> `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. In **Authentication > Providers > Email**, enable Email sign-in/OTP.
4. In **Authentication > URL Configuration**, set your Site URL (and Redirect URLs if you use them) to your app URL(s), e.g.:
   - `http://localhost:3000` (local)
   - your Vercel production URL
5. Put the two env vars in `.env` locally and in Vercel Project Settings for deploys.

Notes:
- The app does **not** use a Supabase service-role key.
- Email delivery depends on your Supabase project's email/SMTP configuration. If Supabase cannot send mail, OTP delivery will fail (the app will show the error).

## Vercel deployment (persistent)

This app is configured to use Postgres automatically when `DATABASE_URL` is a Postgres URL.

1. Push this repo to GitHub and import into Vercel.
2. In Vercel, connect **Vercel Postgres** (or Neon) to the project.
3. Set environment variables in Vercel:
   - `DATABASE_URL` (provided by Vercel Postgres/Neon)
   - `SESSION_SECRET` (long random string)
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Deploy.

Build behavior (`npm run build`) will:
- select Prisma schema based on `DATABASE_URL`
- run `prisma generate`
- run `prisma db push` automatically when `DATABASE_URL` is Postgres
- build Next.js

If `DATABASE_URL` is not configured on Vercel, the app falls back to a temporary `/tmp` SQLite file for demo boot only (not persistent across serverless instances/restarts).

## Legacy account migration (safe/manual)

Existing local username/password accounts are preserved in the database, but username/password sign-in is removed.
If a legacy account must be linked to a real email (so the user can sign in by OTP and keep their club):
```bash
node scripts/link-legacy-account.mjs --username <legacy_username> --email <verified_email>
```
This only sets the email on that existing user record (no guessing/merging/ownership changes). After that, the user signs in with that email via OTP and the app links the Supabase auth identity to the same record.

## How to test

1. `npm run build`
2. `npm run dev`
3. Sign in with email OTP (`/login`):
   - enter email
   - receive code
   - verify code
   - set manager name (first time)
4. Confirm logged-in state on `/menu`
5. Open server list, pick a server, claim a club
6. On `/dashboard`, verify club + squad loaded
7. Open lineup editor, change formation, move players, make substitutions, save
8. Refresh / reopen dashboard and confirm lineup persisted
9. Sign out, sign back in with same email, confirm club/lineup restored
10. (Optional) Resign club from dashboard and confirm club becomes available

## Notes / limitations

- Email OTP delivery requires Supabase email to be configured for the project; this repo cannot verify real inbox delivery without Supabase credentials.
- Match simulation is not implemented (foundation phase).
- Server list refreshes on page load / navigation (no realtime sockets).

## Logs

- Local: `logs/game.log`
- Vercel/serverless fallback: `/tmp/pitch-dominion-game.log`
- Debug endpoint (development only): `/api/debug/log?lines=200`
