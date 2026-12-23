import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/session";
import { getFormation } from "@/lib/formations";
import { createDefaultLineup, ensureSchemaReady } from "@/lib/bootstrap";
import { logger } from "@/lib/logger";
import { parsePlaystyles, playstyleDisplayName } from "@/lib/playstyles";
import { parseTacticsJson, normalizeTactics, tacticsToJson } from "@/lib/tactics";

type StarterInput = {
  slotIndex: number;
  playerId: string;
  position: string;
  customX?: number | null;
  customY?: number | null;
};

type BenchInput = {
  slotIndex: number;
  playerId: string;
};

export async function GET() {
  try {
    await ensureSchemaReady();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: {
        club: {
          include: {
            server: true,
            players: { orderBy: [{ sortOrder: "asc" }] },
            lineup: { include: { slots: true } },
          },
        },
      },
    });

    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 404 });

    let lineup = ownership.club.lineup;
    if (!lineup) {
      await createDefaultLineup(ownership.club.id);
      lineup = await db.lineup.findUnique({ where: { clubId: ownership.club.id }, include: { slots: true } });
    }

    const club = ownership.club;
    const playerIds = new Set(club.players.map((p) => p.id));
    const slots = (lineup?.slots ?? [])
      .filter((s) => playerIds.has(s.playerId))
      .map((s) => ({
        playerId: s.playerId,
        slotType: s.slotType as "STARTER" | "BENCH",
        slotIndex: s.slotIndex,
        position: s.position,
        customX: s.customX,
        customY: s.customY,
      }));

    // Append any newly-acquired squad players missing from saved lineup slots.
    const slottedIds = new Set(slots.map((s) => s.playerId));
    const missing = club.players.filter((p) => !slottedIds.has(p.id));
    if (missing.length > 0) {
      const maxBench = slots.filter((s) => s.slotType === "BENCH").reduce((m, s) => Math.max(m, s.slotIndex), -1);
      missing.forEach((p, i) => {
        slots.push({ playerId: p.id, slotType: "BENCH", slotIndex: maxBench + 1 + i, position: p.mainPosition, customX: null, customY: null });
      });
    }

    return NextResponse.json({
      user: { id: user.id, username: user.username, managerName: user.managerName || user.username || user.email?.split('@')[0] || 'Manager' },
      club: {
        id: club.id,
        name: club.name,
        abbreviation: club.abbreviation,
        primaryColor: club.primaryColor,
        secondaryColor: club.secondaryColor,
        accentColor: club.accentColor,
        badgeShape: club.badgeShape,
        serverId: club.server.id,
        serverName: club.server.name,
        budget: club.budget,
      },
      players: club.players.map((p) => ({
        id: p.id,
        firstName: p.firstName,
        lastName: p.lastName,
        name: `${p.firstName} ${p.lastName}`,
        age: p.age,
        nationality: p.nationality,
        ovr: p.ovr,
        mainPosition: p.mainPosition,
        secondaryPosition: p.secondaryPosition,
        pace: p.pace,
        shooting: p.shooting,
        passing: p.passing,
        dribbling: p.dribbling,
        defending: p.defending,
        physical: p.physical,
        goalkeeping: p.goalkeeping,
        playstyles: parsePlaystyles((p as any).playstyles).map((id) => playstyleDisplayName(id)),
      })),
      lineup: lineup
        ? {
            formation: lineup.formation,
            tactics: parseTacticsJson((lineup as any).tacticsJson),
            captainPlayerId: (lineup as any).captainPlayerId ?? null,
            updatedAt: lineup.updatedAt,
            slots,
          }
        : { formation: "4-3-3", tactics: parseTacticsJson("{}"), captainPlayerId: null, updatedAt: new Date().toISOString(), slots },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.lineup.get: failed to load lineup", error);
    return NextResponse.json({ error: "Failed to load lineup.", detail: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchemaReady();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json().catch(() => null);
    const formationId = typeof body?.formation === "string" ? body.formation : "";
    const startersInput = Array.isArray(body?.starters) ? (body.starters as StarterInput[]) : null;
    const benchInput = Array.isArray(body?.bench) ? (body.bench as BenchInput[]) : null;
    const tacticsJson = tacticsToJson(normalizeTactics(body?.tactics));
    const captainPlayerId = typeof body?.captainPlayerId === "string" && body.captainPlayerId ? body.captainPlayerId : null;

    if (!formationId || !startersInput || !benchInput) {
      return NextResponse.json({ error: "Invalid lineup payload." }, { status: 400 });
    }

    const formation = getFormation(formationId);
    if (formation.id !== formationId) {
      return NextResponse.json({ error: "Unknown formation." }, { status: 400 });
    }

    if (startersInput.length !== 11) {
      return NextResponse.json({ error: "Starting XI must contain exactly 11 players." }, { status: 400 });
    }

    // Validate starter slots map to formation slots 0-10 exactly once.
    const formationSlotIndexes = new Set(formation.slots.map((s) => s.slotIndex));
    const seenStarterSlots = new Set<number>();
    for (const s of startersInput) {
      if (!Number.isInteger(s.slotIndex) || !formationSlotIndexes.has(s.slotIndex)) {
        return NextResponse.json({ error: "Invalid starter slot index." }, { status: 400 });
      }
      if (seenStarterSlots.has(s.slotIndex)) {
        return NextResponse.json({ error: "Duplicate starter slot." }, { status: 400 });
      }
      if (typeof s.playerId !== "string" || !s.playerId) {
        return NextResponse.json({ error: "Missing starter player." }, { status: 400 });
      }
      seenStarterSlots.add(s.slotIndex);
    }
    if (seenStarterSlots.size !== 11) {
      return NextResponse.json({ error: "Starting XI must cover all 11 formation slots." }, { status: 400 });
    }

    // Validate bench: remaining squad players after starters.
    // (Squad size may vary after transfers; bench = squadSize - 11.)
    const seenBenchSlots = new Set<number>();
    for (const b of benchInput) {
      if (!Number.isInteger(b.slotIndex) || b.slotIndex < 0) {
        return NextResponse.json({ error: "Invalid bench slot index." }, { status: 400 });
      }
      if (seenBenchSlots.has(b.slotIndex)) {
        return NextResponse.json({ error: "Duplicate bench slot." }, { status: 400 });
      }
      if (typeof b.playerId !== "string" || !b.playerId) {
        return NextResponse.json({ error: "Missing bench player." }, { status: 400 });
      }
      seenBenchSlots.add(b.slotIndex);
    }

    // No duplicate players across starters+bench.
    const allPlayerIds = [...startersInput.map((s) => s.playerId), ...benchInput.map((b) => b.playerId)];
    const uniquePlayerIds = new Set(allPlayerIds);
    if (uniquePlayerIds.size !== allPlayerIds.length) {
      return NextResponse.json({ error: "A player cannot appear more than once in the lineup." }, { status: 400 });
    }

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { players: { select: { id: true, mainPosition: true } } } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 404 });

    const clubPlayers = ownership.club.players;
    if (clubPlayers.length < 11) {
      return NextResponse.json({ error: "Your squad does not have enough players to field a lineup." }, { status: 400 });
    }
    const expectedBenchCount = clubPlayers.length - 11;
    if (benchInput.length !== expectedBenchCount) {
      return NextResponse.json({ error: `Bench must contain exactly ${expectedBenchCount} players for your current squad size.` }, { status: 400 });
    }
    for (const b of benchInput) {
      if (b.slotIndex >= expectedBenchCount) {
        return NextResponse.json({ error: "Invalid bench slot index." }, { status: 400 });
      }
    }

    const clubPlayerIds = new Set(clubPlayers.map((p) => p.id));
    for (const pid of allPlayerIds) {
      if (!clubPlayerIds.has(pid)) {
        return NextResponse.json({ error: "Lineup contains a player that does not belong to your club." }, { status: 400 });
      }
    }

    // Ensure every squad player is included.
    if (uniquePlayerIds.size !== clubPlayers.length) {
      return NextResponse.json({ error: "Lineup must include every player in your current squad." }, { status: 400 });
    }
    for (const p of clubPlayers) {
      if (!uniquePlayerIds.has(p.id)) {
        return NextResponse.json({ error: "Lineup is missing one or more squad players." }, { status: 400 });
      }
    }

    // GK rule: exactly one starter assigned to GK slot, and that player must be a GK.
    const gkSlot = formation.slots.find((s) => s.position === "GK");
    if (!gkSlot) {
      return NextResponse.json({ error: "Formation is missing a goalkeeper slot." }, { status: 400 });
    }
    const gkStarter = startersInput.find((s) => s.slotIndex === gkSlot.slotIndex);
    if (!gkStarter) {
      return NextResponse.json({ error: "A goalkeeper must be assigned to the GK slot." }, { status: 400 });
    }
    const gkPlayer = clubPlayers.find((p) => p.id === gkStarter.playerId);
    if (!gkPlayer || gkPlayer.mainPosition !== "GK") {
      return NextResponse.json({ error: "The GK slot must be filled by a goalkeeper." }, { status: 400 });
    }
    // Also ensure no other GK-position player is in starting XI? No - spec says "Prevent more than one goalkeeper in the starting XI".
    const starterPlayerRecords = startersInput.map((s) => clubPlayers.find((p) => p.id === s.playerId)!);
    const gkCount = starterPlayerRecords.filter((p) => p.mainPosition === "GK").length;
    if (gkCount !== 1) {
      return NextResponse.json({ error: "Starting XI must contain exactly one goalkeeper." }, { status: 400 });
    }

    // Captain must be in starting XI (if provided)
    if (captainPlayerId && !startersInput.some((s) => s.playerId === captainPlayerId)) {
      return NextResponse.json({ error: "Captain must be selected from the starting XI." }, { status: 400 });
    }

    // Build slot payloads
    const starterSlots = startersInput.map((s) => {
      const slotDef = formation.slots.find((fs) => fs.slotIndex === s.slotIndex)!;
      const customX = typeof s.customX === "number" && Number.isFinite(s.customX) ? Math.min(100, Math.max(0, s.customX)) : null;
      const customY = typeof s.customY === "number" && Number.isFinite(s.customY) ? Math.min(100, Math.max(0, s.customY)) : null;
      return {
        playerId: s.playerId,
        slotType: "STARTER" as const,
        slotIndex: s.slotIndex,
        position: slotDef.position,
        customX,
        customY,
      };
    });

    const benchSlots = benchInput.map((b) => {
      const player = clubPlayers.find((p) => p.id === b.playerId)!;
      return {
        playerId: b.playerId,
        slotType: "BENCH" as const,
        slotIndex: b.slotIndex,
        position: player.mainPosition,
        customX: null as number | null,
        customY: null as number | null,
      };
    });

    const saved = await db.$transaction(async (tx) => {
      const lineup = await tx.lineup.upsert({
        where: { clubId: ownership.club.id },
        update: { formation: formation.id, tacticsJson, captainPlayerId } as any,
        create: { clubId: ownership.club.id, formation: formation.id, tacticsJson, captainPlayerId } as any,
        select: { id: true },
      });

      await tx.lineupSlot.deleteMany({ where: { lineupId: lineup.id } });
      await tx.lineupSlot.createMany({
        data: [...starterSlots, ...benchSlots].map((s) => ({
          lineupId: lineup.id,
          playerId: s.playerId,
          slotType: s.slotType,
          slotIndex: s.slotIndex,
          position: s.position,
          customX: s.customX,
          customY: s.customY,
        })),
      });

      const updated = await tx.lineup.findUnique({
        where: { id: lineup.id },
        select: { formation: true, updatedAt: true, tacticsJson: true, captainPlayerId: true } as any,
      });
      return updated;
    });

    // Notify opponent for next scheduled fixture (idempotent-ish, best effort).
    try {
      const nextMatch: any = await (db.leagueMatch as any).findFirst({
        where: {
          status: "SCHEDULED",
          OR: [{ homeClubId: ownership.club.id }, { awayClubId: ownership.club.id }],
        },
        orderBy: [{ scheduledKickoffAt: "asc" }, { matchweek: "asc" }],
        select: { id: true, homeClubId: true, awayClubId: true, matchweek: true },
      });
      if (nextMatch) {
        const opponentClubId = nextMatch.homeClubId === ownership.club.id ? nextMatch.awayClubId : nextMatch.homeClubId;
        const oppOwner = await db.clubOwnership.findUnique({ where: { clubId: opponentClubId }, select: { userId: true } });
        if (oppOwner?.userId) {
          const existing: any = await (db.notification as any).findFirst({
            where: {
              userId: oppOwner.userId,
              type: "OPPONENT_LINEUP_SUBMITTED",
              data: { contains: nextMatch.id },
            },
            select: { id: true, createdAt: true },
            orderBy: { createdAt: "desc" },
          }).catch(() => null);
          const recent = existing && (Date.now() - new Date(existing.createdAt).getTime() < 6 * 60 * 60 * 1000);
          if (!recent) {
            await db.notification.create({
              data: {
                userId: oppOwner.userId,
                type: "OPPONENT_LINEUP_SUBMITTED" as any,
                title: "Opponent lineup updated",
                message: `Your opponent has saved their lineup for Matchweek ${nextMatch.matchweek ?? ""}.`,
                data: JSON.stringify({ matchId: nextMatch.id, matchweek: nextMatch.matchweek ?? null }),
                read: false,
              } as any,
            }).catch(() => {});
          }
        }
      }
    } catch {}

    return NextResponse.json({
      ok: true,
      lineup: {
        formation: saved?.formation ?? formation.id,
        tactics: parseTacticsJson((saved as any)?.tacticsJson ?? tacticsJson),
        captainPlayerId: (saved as any)?.captainPlayerId ?? captainPlayerId ?? null,
        updatedAt: saved?.updatedAt ?? new Date().toISOString(),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.lineup.post: failed to save lineup", error);
    return NextResponse.json({ error: "Failed to save lineup.", detail: message }, { status: 500 });
  }
}
