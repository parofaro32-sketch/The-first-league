import { PrismaClient } from "@prisma/client";
import { logger } from "./logger";

function normalizePostgresUrl(url: string): string {
  try {
    const u = new URL(url);
    // channel_binding=require can hang/break some Prisma/node-postgres setups.
    if (u.searchParams.get("channel_binding") === "require") {
      u.searchParams.delete("channel_binding");
    }
    if (!u.searchParams.has("connect_timeout")) {
      u.searchParams.set("connect_timeout", "15");
    }
    // For pooled/serverless connections, keep pool timeout bounded so requests fail fast instead of hanging.
    if (!u.searchParams.has("pool_timeout")) {
      u.searchParams.set("pool_timeout", "15");
    }
    // On Vercel serverless, limit connections per function instance to avoid exhausting Neon/Postgres.
    if (process.env.VERCEL && !u.searchParams.has("connection_limit")) {
      u.searchParams.set("connection_limit", "1");
    }
    // Neon pooler URLs work best with pgbouncer=true for Prisma.
    if (u.hostname.includes("-pooler") && !u.searchParams.has("pgbouncer")) {
      u.searchParams.set("pgbouncer", "true");
    }
    return u.toString();
  } catch {
    return url;
  }
}

function resolveDatabaseUrl(): string {
  const envUrl = process.env.DATABASE_URL?.trim();

  // On Vercel, a relative SQLite file (e.g. file:./dev.db) is not writable.
  // Fall back to /tmp when no explicit hosted DB URL is provided.
  const isVercel = !!process.env.VERCEL;
  const isSqliteFile = !envUrl || envUrl.startsWith("file:");
  const isRelativeSqlite = !!envUrl && envUrl.startsWith("file:./");

  if (isVercel && (isRelativeSqlite || !envUrl)) {
    const tmpUrl = "file:/tmp/pitch-dominion.db";
    if (envUrl !== tmpUrl) {
      logger.warn("db.resolveDatabaseUrl: using Vercel /tmp SQLite fallback", {
        hadEnvUrl: !!envUrl,
        original: envUrl ?? null,
        resolved: tmpUrl,
      });
    }
    return tmpUrl;
  }

  if (envUrl) {
    const isPostgres = envUrl.startsWith("postgres://") || envUrl.startsWith("postgresql://");
    return isPostgres ? normalizePostgresUrl(envUrl) : envUrl;
  }
  return "file:./dev.db";
}

const databaseUrl = resolveDatabaseUrl();
// Always force the resolved URL so Prisma client uses the writable path.
process.env.DATABASE_URL = databaseUrl;

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;

export function getDatabaseUrl(): string {
  return databaseUrl;
}

export function isEphemeralVercelSqlite(): boolean {
  const envUrl = (process.env.DATABASE_URL || "").trim();
  const isVercel = !!process.env.VERCEL;
  const isSqliteFile = !envUrl || envUrl.startsWith("file:");
  return isVercel && isSqliteFile;
}
