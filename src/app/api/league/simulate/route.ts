import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { ensureGameFeatures } from "@/lib/game-bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { simulateNextMatchweek } from "@/lib/league";

export async function POST() {
  try {
    await ensureBootstrapped();
    await ensureGameFeatures().catch(() => {});
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      select: { club: { select: { serverId: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const result = await simulateNextMatchweek(ownership.club.serverId);
    if (!result.ok) return NextResponse.json({ error: result.error || "Simulation failed." }, { status: 400 });
    return NextResponse.json({ ok: true, played: result.played });
  } catch (error) {
    logger.error("api.league.simulate: failed", error);
    return NextResponse.json({ error: "Failed to simulate matchweek." }, { status: 500 });
  }
}
