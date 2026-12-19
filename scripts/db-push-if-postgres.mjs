import { execSync } from 'child_process';

const url = (process.env.DATABASE_URL || '').trim();
const isPostgres =
  url.startsWith('postgres://') ||
  url.startsWith('postgresql://') ||
  url.startsWith('prisma://') ||
  url.startsWith('prisma+postgres://');

if (!isPostgres) {
  console.log('[db-push] Skipping prisma db push (not a PostgreSQL DATABASE_URL).');
  process.exit(0);
}

// Prefer a direct/non-pooled connection for schema push when available.
// Pooled (PgBouncer transaction mode) URLs can fail with prisma db push.
const directUrl = (
  process.env.DIRECT_URL ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL_UNPOOLED ||
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL ||
  ''
).trim();

console.log('[db-push] Running prisma db push for PostgreSQL...');
try {
  execSync('npx prisma db push --skip-generate --accept-data-loss=false', {
    stdio: 'inherit',
    timeout: 60_000,
    env: {
      ...process.env,
      // prisma db push reads DATABASE_URL from schema; override with direct URL.
      DATABASE_URL: directUrl || url,
    },
  });
  console.log('[db-push] Done.');
} catch (error) {
  // Do not fail the Vercel build on db push errors. The schema may already be
  // in sync, or the database may be temporarily unreachable from the build
  // environment. The app will surface DB errors at runtime if the schema is
  // actually missing.
  console.error('[db-push] WARNING: prisma db push failed. Continuing build.');
  console.error('[db-push] If this is a first deploy or the schema changed, run `npx prisma db push` against the production DATABASE_URL manually.');
  process.exit(0);
}
