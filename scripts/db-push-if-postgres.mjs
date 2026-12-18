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

console.log('[db-push] Running prisma db push for PostgreSQL...');
try {
  execSync('npx prisma db push --skip-generate', {
    stdio: 'inherit',
    env: process.env,
  });
  console.log('[db-push] Done.');
} catch (err) {
  console.error('[db-push] prisma db push failed.');
  process.exit(1);
}
