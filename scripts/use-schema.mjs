import fs from 'fs';

const url = (process.env.DATABASE_URL || '').trim();
const isPostgres =
  url.startsWith('postgres://') ||
  url.startsWith('postgresql://') ||
  url.startsWith('prisma://') ||
  url.startsWith('prisma+postgres://');

const source = isPostgres ? 'prisma/schema.postgres.prisma' : 'prisma/schema.sqlite.prisma';
const target = 'prisma/schema.prisma';

if (!fs.existsSync(source)) {
  console.error(`[schema] Source schema not found: ${source}`);
  process.exit(1);
}

fs.copyFileSync(source, target);
const kind = isPostgres ? 'PostgreSQL' : 'SQLite';
const preview = url ? `${url.slice(0, 12)}...` : '(empty)';
console.log(`[schema] Using ${kind} schema (${source} -> ${target}), DATABASE_URL=${preview}`);
