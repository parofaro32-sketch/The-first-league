import { PrismaClient } from "@prisma/client";
import { logger } from "./logger";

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

  if (envUrl) return envUrl;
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
