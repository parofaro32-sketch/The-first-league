import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { logger } from "@/lib/logger";

export async function GET() {
  try {
    await ensureBootstrapped();

    let servers = await db.server.findMany({
      orderBy: { sortOrder: "asc" },
      include: {
        clubs: {
          select: {
            id: true,
            ownership: { select: { id: true } },
          },
        },
      },
    });

    // Self-heal empty server list (e.g. ephemeral DB or interrupted bootstrap)
    if (servers.length === 0) {
      await ensureBootstrapped(true);
      servers = await db.server.findMany({
        orderBy: { sortOrder: "asc" },
        include: {
          clubs: {
            select: {
              id: true,
              ownership: { select: { id: true } },
            },
          },
        },
      });
    }

    const payload = servers.map((s) => {
      const totalClubs = s.clubs.length;
      const occupiedClubs = s.clubs.filter((c) => c.ownership).length;
      return {
        id: s.id,
        name: s.name,
        slug: s.slug,
        sortOrder: s.sortOrder,
        totalClubs,
        occupiedClubs,
        availableClubs: totalClubs - occupiedClubs,
      };
    });

    return NextResponse.json({ servers: payload });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.servers.list: failed to load servers", error);
    return NextResponse.json({ error: "Failed to load servers.", detail: message }, { status: 500 });
  }
}
