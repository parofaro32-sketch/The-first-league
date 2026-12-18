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
console.log(`[schema] Using ${isPostgres ? 'PostgreSQL' : 'SQLite'} schema (${source} -> ${target})`);
