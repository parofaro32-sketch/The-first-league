import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function GET() {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: {
        club: {
          include: {
            server: { select: { name: true } },
            lineup: { include: { slots: true } } as any,
            players: { select: { id: true, firstName: true, lastName: true } },
          } as any,
        },
      },
    });

    if (!ownership) {
      return NextResponse.json({
        ok: true,
        snapshot: {
          v: 1,
          savedAt: Date.now(),
          user: { id: user.id, discordId: (user as any).discordId ?? null, managerName: (user as any).managerName ?? null, username: (user as any).username ?? null, email: (user as any).email ?? null },
          club: null,
        },
      });
    }

    const club = ownership.club as any;
    const lineupSlots = Array.isArray(club.lineup?.slots) ? club.lineup.slots : [];
    const starters = lineupSlots
      .filter((s: any) => s.slotType === "STARTER")
      .sort((a: any, b: any) => a.slotIndex - b.slotIndex)
      .map((s: any) => ({ slotIndex: s.slotIndex, playerId: s.playerId, customX: s.customX ?? null, customY: s.customY ?? null }));
    const bench = lineupSlots
      .filter((s: any) => s.slotType === "BENCH")
      .sort((a: any, b: any) => a.slotIndex - b.slotIndex)
      .map((s: any) => ({ slotIndex: s.slotIndex, playerId: s.playerId }));

    // Accepted free-agent signings for this manager (for replay on reset)
    const acceptedFreeAgentSignings = await db.contractNegotiation.findMany({
      where: { managerId: user.id, context: "FREE_AGENT", decision: "ACCEPTED", freeAgentId: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        freeAgentId: true,
        weeklyWage: true,
        signingBonus: true,
        guaranteedMatches: true,
        contractLength: true,
        squadRole: true,
        createdAt: true,
      },
    });

    // Resolve names for signed free agents
    const faIds = Array.from(new Set(acceptedFreeAgentSignings.map((r) => r.freeAgentId).filter(Boolean))) as string[];
    const faRows = faIds.length > 0 ? await db.freeAgent.findMany({
      where: { id: { in: faIds } },
      select: { id: true, firstName: true, lastName: true, mainPosition: true, ovr: true, age: true, status: true, signedByClubId: true },
    }) : [];
    const faById = new Map(faRows.map((f) => [f.id, f]));

    const freeAgentSignings = acceptedFreeAgentSignings
      .filter((r) => r.freeAgentId)
      .map((r) => {
        const fa = faById.get(r.freeAgentId as string);
        return {
          freeAgentId: r.freeAgentId,
          playerName: fa ? `${fa.firstName} ${fa.lastName}` : undefined,
          mainPosition: fa?.mainPosition ?? undefined,
          ovr: fa?.ovr ?? undefined,
          weeklyWage: r.weeklyWage,
          signingBonus: r.signingBonus,
          guaranteedMatches: r.guaranteedMatches,
          contractLength: r.contractLength,
          squadRole: r.squadRole,
          accepted: true,
          acceptedAt: new Date(r.createdAt).getTime(),
          // Only useful if it was signed for this club (or still available in a reset world)
          signedByThisClub: fa ? fa.signedByClubId === club.id : true,
        };
      })
      // keep the ones that are relevant (signed by this club or unknown)
      .filter((r) => r.signedByThisClub);

    const kitSelection = await db.clubKitSelection.findUnique({ where: { clubId_season: { clubId: club.id, season: "2026/27" } } }).catch(() => null);

    return NextResponse.json({
      ok: true,
      snapshot: {
        v: 1,
        savedAt: Date.now(),
        user: {
          id: user.id,
          discordId: (user as any).discordId ?? null,
          managerName: (user as any).managerName ?? null,
          username: (user as any).username ?? null,
          email: (user as any).email ?? null,
          name: displayName(user as any),
        },
        club: {
          id: club.id,
          name: club.name,
          serverId: club.serverId,
          serverName: club.server?.name ?? null,
          activeKitType: (kitSelection as any)?.activeType || "HOME",
        },
        lineup: club.lineup ? {
          formation: club.lineup.formation,
          tactics: (() => { try { return JSON.parse(club.lineup.tacticsJson || "{}"); } catch { return {}; } })(),
          starters,
          bench,
        } : null,
        freeAgentSignings,
      },
    });
  } catch (error) {
    logger.error("api.state.backup.get: failed", error);
    return NextResponse.json({ error: "Failed to create backup snapshot." }, { status: 500 });
  }
}
