import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureGameFeatures } from "@/lib/game-bootstrap";
import { advanceLiveMatchesForServer, ensureScheduledKickoffsForServer, ensureFixtureNotificationsForServer } from "@/lib/league";
import { getFixturesForServer } from "@/lib/league-fixtures";

export async function GET() {
  try {
    await ensureBootstrapped();
    await ensureGameFeatures().catch(() => {});
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { server: { select: { id: true, name: true } } } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    await ensureScheduledKickoffsForServer(ownership.club.serverId).catch(() => {});
    await advanceLiveMatchesForServer(ownership.club.serverId).catch(() => {});
    await ensureFixtureNotificationsForServer(ownership.club.serverId).catch(() => {});

    const data = await getFixturesForServer(ownership.club.serverId, ownership.clubId);
    return NextResponse.json({
      server: { id: ownership.club.serverId, name: ownership.club.server.name },
      myClubId: ownership.clubId,
      ...data,
    });
  } catch (error) {
    logger.error("api.league.fixtures: failed", error);
    return NextResponse.json({ error: "Failed to load fixtures." }, { status: 500 });
  }
}
