import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { ensureGameFeatures } from "@/lib/game-bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

function parsePlaystyles(json: string | null | undefined): string[] {
  if (!json) return [];
  try { const v = JSON.parse(json); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}

export async function GET() {
  try {
    await ensureBootstrapped();
    await ensureGameFeatures().catch(() => {});
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { select: { id: true, name: true, serverId: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const season = await db.youthCampSeason.findFirst({
      where: { status: { in: ["UPCOMING", "OPEN", "CLOSED"] } },
      orderBy: { createdAt: "desc" },
    });
    if (!season) {
      return NextResponse.json({ season: null, players: [], budget: null });
    }

    // Ensure budget exists for this club (idempotent safety)
    const budget = await db.youthCampBudget.upsert({
      where: { seasonId_clubId: { seasonId: season.id, clubId: ownership.clubId } },
      update: {},
      create: { seasonId: season.id, clubId: ownership.clubId, points: season.biddingPointsDefault },
      select: { points: true, updatedAt: true },
    });

    const players = await db.youthCampPlayer.findMany({
      where: { seasonId: season.id },
      orderBy: [{ ovr: "desc" }, { age: "asc" }, { lastName: "asc" }],
    });

    // Current club bids (for future/open mode visibility; none now)
    const myBids = await db.youthCampBid.findMany({
      where: { seasonId: season.id, clubId: ownership.clubId },
      select: { id: true, playerId: true, amount: true, status: true, createdAt: true },
    });
    const bidByPlayer = new Map(myBids.map((b) => [b.playerId, b]));

    return NextResponse.json({
      season: {
        id: season.id,
        name: season.name,
        status: season.status,
        startsAt: season.startsAt,
        endsAt: season.endsAt,
        biddingPointsDefault: season.biddingPointsDefault,
        biddingOpen: season.status === "OPEN",
      },
      budget: {
        points: budget.points,
        total: season.biddingPointsDefault,
        updatedAt: budget.updatedAt,
      },
      club: { id: ownership.club.id, name: ownership.club.name },
      players: players.map((p) => {
        const myBid = bidByPlayer.get(p.id);
        return {
          id: p.id,
          name: `${p.firstName} ${p.lastName}`,
          firstName: p.firstName,
          lastName: p.lastName,
          age: p.age,
          nationality: p.nationality,
          mainPosition: p.mainPosition,
          secondaryPosition: p.secondaryPosition,
          ovr: p.ovr,
          potential: p.potential,
          playstyles: parsePlaystyles(p.playstyles),
          myBid: myBid ? { id: myBid.id, amount: myBid.amount, status: myBid.status } : null,
          // hidden attributes intentionally not exposed
        };
      }),
    });
  } catch (error) {
    logger.error("api.youth-camp.get: failed", error);
    return NextResponse.json({ error: "Failed to load youth camp." }, { status: 500 });
  }
}
