import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureGameFeatures } from "@/lib/game-bootstrap";
import { advanceLiveMatchesForServer, ensureScheduledKickoffsForServer, ensureFixtureNotificationsForServer } from "@/lib/league";
import { getMyNextFixture } from "@/lib/league-fixtures";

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

    // Opportunistic server-authoritative ticks (safe/idempotent).
    await ensureScheduledKickoffsForServer(ownership.club.serverId).catch(() => {});
    await advanceLiveMatchesForServer(ownership.club.serverId).catch(() => {});
    await ensureFixtureNotificationsForServer(ownership.club.serverId).catch(() => {});

    const data = await getMyNextFixture(ownership.club.serverId, ownership.clubId);

    // Enrich next fixture with lineup submission status
    let nextFixtureExtra: any = null;
    if (data.nextFixture) {
      const fx = data.nextFixture as any;
      const [homeLineup, awayLineup, myLineup] = await Promise.all([
        db.lineup.findUnique({ where: { clubId: fx.homeClub.id }, include: { slots: true } }),
        db.lineup.findUnique({ where: { clubId: fx.awayClub.id }, include: { slots: true } }),
        db.lineup.findUnique({ where: { clubId: ownership.clubId }, include: { slots: true } }),
      ]);
      const isValid = (lineup: any) => {
        if (!lineup) return false;
        const starters = (lineup.slots || []).filter((s: any) => s.slotType === "STARTER");
        return starters.length === 11 && starters.some((s: any) => String(s.position || "").toUpperCase() === "GK");
      };
      nextFixtureExtra = {
        homeLineupValid: isValid(homeLineup),
        awayLineupValid: isValid(awayLineup),
        myLineupValid: isValid(myLineup),
      };
    }

    return NextResponse.json({
      server: { id: ownership.club.serverId, name: ownership.club.server.name },
      myClubId: ownership.clubId,
      ...data,
      nextFixture: data.nextFixture ? { ...(data.nextFixture as any), ...(nextFixtureExtra || {}) } : null,
    });
  } catch (error) {
    logger.error("api.league.next: failed", error);
    return NextResponse.json({ error: "Failed to load next fixture." }, { status: 500 });
  }
}
