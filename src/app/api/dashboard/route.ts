import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser, displayName } from "@/lib/session";
import { createDefaultLineup, ensureBootstrapped } from "@/lib/bootstrap";
import { logger } from "@/lib/logger";
import { processDueScoutingJobs } from "@/lib/free-agents";
import { ensurePlayerProfiles, ensureFreeAgentProfiles } from "@/lib/game-bootstrap";
import { parsePlaystyles, playstyleDisplayName } from "@/lib/playstyles";

export async function GET() {
  try {
    await ensureBootstrapped();
    // Non-blocking: due scouting completion should not delay dashboard load.
    void processDueScoutingJobs().catch(() => {});
    // Non-blocking: profile backfill is additive/idempotent and must not slow page loads.
    void Promise.all([ensurePlayerProfiles().catch(() => {}), ensureFreeAgentProfiles().catch(() => {})]);
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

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

    if (!ownership) {
      return NextResponse.json({ error: "NO_CLUB" }, { status: 404 });
    }

    let lineup = ownership.club.lineup;
    if (!lineup) {
      await createDefaultLineup(ownership.club.id);
      lineup = await db.lineup.findUnique({
        where: { clubId: ownership.club.id },
        include: { slots: true },
      });
    }

    const club = ownership.club;
    const playerIds = new Set(club.players.map((p) => p.id));
    const players = club.players.map((p) => ({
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
    }));

    // Only keep slots that reference players still owned by this club.
    const slotPayload = (lineup?.slots ?? [])
      .filter((s) => playerIds.has(s.playerId))
      .map((s) => ({
        playerId: s.playerId,
        slotType: s.slotType as "STARTER" | "BENCH",
        slotIndex: s.slotIndex,
        position: s.position,
        customX: s.customX,
        customY: s.customY,
      }));

    // Ensure any squad players not present in lineup slots are surfaced as bench.
    const slottedIds = new Set(slotPayload.map((s) => s.playerId));
    const missing = club.players.filter((p) => !slottedIds.has(p.id));
    if (missing.length > 0) {
      const maxBench = slotPayload
        .filter((s) => s.slotType === "BENCH")
        .reduce((m, s) => Math.max(m, s.slotIndex), -1);
      missing.forEach((p, i) => {
        slotPayload.push({
          playerId: p.id,
          slotType: "BENCH",
          slotIndex: maxBench + 1 + i,
          position: p.mainPosition,
          customX: null,
          customY: null,
        });
      });
    }

    return NextResponse.json({
      user: { id: user.id, username: user.username, managerName: displayName(user) },
      club: {
        id: club.id,
        name: club.name,
        shortName: club.shortName,
        abbreviation: club.abbreviation,
        primaryColor: club.primaryColor,
        secondaryColor: club.secondaryColor,
        accentColor: club.accentColor,
        badgeShape: club.badgeShape,
        city: club.city,
        foundedYear: club.foundedYear,
        serverId: club.server.id,
        serverName: club.server.name,
        budget: club.budget,
      },
      players,
      lineup: lineup
        ? {
            formation: lineup.formation,
            updatedAt: lineup.updatedAt,
            slots: slotPayload,
          }
        : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.dashboard: failed to load dashboard", error);
    return NextResponse.json({ error: "Failed to load dashboard.", detail: message }, { status: 500 });
  }
}
