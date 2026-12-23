import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { processDueScoutingJobs } from "@/lib/free-agents";
import { ensureGameFeatures } from "@/lib/game-bootstrap";
import { db } from "@/lib/db";
import { advanceLiveMatchesForServer, ensureScheduledKickoffsForServer, ensureFixtureNotificationsForServer } from "@/lib/league";

export async function GET(request: Request) {
  // Optional secret protection for cron.
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  await ensureBootstrapped();
  await ensureGameFeatures().catch(() => {});
  const completed = await processDueScoutingJobs(50);

  // Server-authoritative fixture/kickoff maintenance (idempotent). Hobby cron is daily,
  // so real-time progression also happens on API reads; this catches overdue work.
  let fixturesStarted = 0;
  let fixturesAdvanced = 0;
  try {
    const servers = await db.server.findMany({ select: { id: true } });
    for (const srv of servers) {
      const k = await ensureScheduledKickoffsForServer(srv.id).catch(() => ({ started: 0, checked: 0 }));
      fixturesStarted += k?.started || 0;
      const a = await advanceLiveMatchesForServer(srv.id).catch(() => ({ advanced: 0, finished: 0 }));
      fixturesAdvanced += a?.advanced || 0;
      await ensureFixtureNotificationsForServer(srv.id).catch(() => {});
    }
  } catch {
    // non-fatal
  }

  return NextResponse.json({ ok: true, completed, fixturesStarted, fixturesAdvanced });
}
