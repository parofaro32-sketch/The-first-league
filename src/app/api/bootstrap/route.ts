import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { logger } from "@/lib/logger";
import { isEphemeralVercelSqlite, getDatabaseUrl } from "@/lib/db";

export async function GET() {
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Bootstrap timed out. Database connection is too slow or unreachable. Check DATABASE_URL and that the database is awake/reachable.")), 45000)
    );
    await Promise.race([ensureBootstrapped(), timeout]);
    const ephemeral = isEphemeralVercelSqlite();
    if (ephemeral) {
      logger.error("api.bootstrap: running on ephemeral Vercel SQLite storage; sessions and club ownership will not persist across instances/cold starts. Configure a persistent Postgres DATABASE_URL.");
    }
    return NextResponse.json({
      ok: true,
      warning: ephemeral
        ? "This deployment is using ephemeral /tmp SQLite storage on Vercel. Sessions and club ownership will not persist reliably. Configure a persistent Postgres DATABASE_URL (for example Vercel Postgres/Neon) and redeploy."
        : null,
      database: {
        ephemeralSqlite: ephemeral,
        // do not expose full URL
        kind: getDatabaseUrl().startsWith("file:") ? "sqlite" : "postgres",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.bootstrap: initialization failed", error);
    return NextResponse.json(
      {
        ok: false,
        error: "Failed to initialize game data. Please try again.",
        detail: message,
      },
      { status: 500 }
    );
  }
}
