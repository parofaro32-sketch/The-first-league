import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";

export async function POST() {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
    }

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { select: { id: true, name: true, serverId: true } } },
    });

    if (!ownership) {
      return NextResponse.json({ error: "You do not currently manage a club." }, { status: 400 });
    }

    await db.clubOwnership.delete({
      where: { id: ownership.id },
    });

    return NextResponse.json({
      ok: true,
      releasedClub: {
        id: ownership.club.id,
        name: ownership.club.name,
        serverId: ownership.club.serverId,
      },
    });
  } catch (error) {
    logger.error("Resign error:", error);
    return NextResponse.json({ error: "Failed to resign due to a server error." }, { status: 500 });
  }
}
