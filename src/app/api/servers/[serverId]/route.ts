import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function GET(
  _request: Request,
  context: { params: Promise<{ serverId: string }> }
) {
  try {
    await ensureBootstrapped();
    const { serverId } = await context.params;

    async function loadServer() {
      return Promise.all([
        db.server.findUnique({
          where: { id: serverId },
          include: {
            clubs: {
              orderBy: { sortOrder: "asc" },
              include: {
                ownership: {
                  include: {
                    user: { select: { username: true, managerName: true, email: true } },
                  },
                },
                _count: { select: { players: true } },
              },
            },
          },
        }),
        getCurrentUser(),
      ] as const);
    }

    let [server, user] = await loadServer();

    // Self-heal: if server missing (e.g. ephemeral DB / incomplete bootstrap), retry once.
    if (!server) {
      await ensureBootstrapped(true);
      [server, user] = await loadServer();
    }

    if (!server) {
      return NextResponse.json({ error: "Server not found. Please refresh the page." }, { status: 404 });
    }

    return NextResponse.json({
      server: {
        id: server.id,
        name: server.name,
        slug: server.slug,
        sortOrder: server.sortOrder,
        totalClubs: server.clubs.length,
        occupiedClubs: server.clubs.filter((c) => c.ownership).length,
        availableClubs: server.clubs.filter((c) => !c.ownership).length,
      },
      clubs: server.clubs.map((c) => ({
        id: c.id,
        name: c.name,
        shortName: c.shortName,
        abbreviation: c.abbreviation,
        primaryColor: c.primaryColor,
        secondaryColor: c.secondaryColor,
        accentColor: c.accentColor,
        badgeShape: c.badgeShape,
        city: c.city,
        foundedYear: c.foundedYear,
        sortOrder: c.sortOrder,
        playerCount: c._count.players,
        isTaken: !!c.ownership,
        managerName: c.ownership?.user.managerName || c.ownership?.user.username || (c.ownership?.user.email ? c.ownership.user.email.split('@')[0] : null) || null,
        isOwnedByYou: user?.ownership?.clubId === c.id,
      })),
      currentUser: user
        ? {
            id: user.id,
            username: user.username,
            managerName: user.managerName || user.username || user.email?.split('@')[0] || 'Manager',
            ownedClubId: user.ownership?.clubId ?? null,
            ownedClubName: user.ownership?.club.name ?? null,
          }
        : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.servers.detail: failed to load server", error);
    return NextResponse.json({ error: "Failed to load server.", detail: message }, { status: 500 });
  }
}
