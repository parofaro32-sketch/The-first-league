import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";

export async function GET() {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ user: null });
    }

    return NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        createdAt: user.createdAt,
        club: user.ownership
          ? {
              id: user.ownership.club.id,
              name: user.ownership.club.name,
              abbreviation: user.ownership.club.abbreviation,
              primaryColor: user.ownership.club.primaryColor,
              secondaryColor: user.ownership.club.secondaryColor,
              accentColor: user.ownership.club.accentColor,
              badgeShape: user.ownership.club.badgeShape,
              serverId: user.ownership.club.server.id,
              serverName: user.ownership.club.server.name,
            }
          : null,
      },
    });
  } catch (error) {
    logger.error("Auth me error:", error);
    return NextResponse.json({ user: null });
  }
}
