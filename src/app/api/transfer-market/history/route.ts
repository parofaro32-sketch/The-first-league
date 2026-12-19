import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function GET(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: true },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const url = new URL(request.url);
    const scope = url.searchParams.get("scope") || "server"; // server | club
    const where = scope === "club"
      ? { OR: [{ fromClubId: ownership.clubId }, { toClubId: ownership.clubId }] }
      : { serverId: ownership.club.serverId };

    const history = await db.transferHistory.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return NextResponse.json({
      history: history.map((h) => ({
        id: h.id,
        playerId: h.playerId,
        playerName: h.playerName,
        fromClubId: h.fromClubId,
        fromClubName: h.fromClubName,
        toClubId: h.toClubId,
        toClubName: h.toClubName,
        fee: h.fee,
        createdAt: h.createdAt,
        isMine: h.fromClubId === ownership.clubId || h.toClubId === ownership.clubId,
      })),
    });
  } catch (error) {
    logger.error("api.transfer_market.history: failed", error);
    return NextResponse.json({ error: "Failed to load transfer history." }, { status: 500 });
  }
}
