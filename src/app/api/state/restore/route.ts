import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { parseTacticsJson } from "@/lib/tactics";
import { getFormation, DEFAULT_FORMATION_ID } from "@/lib/formations";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json().catch(() => ({} as any));
    const snapshot = body?.snapshot;
    if (!snapshot || typeof snapshot !== "object") {
      return NextResponse.json({ error: "Missing snapshot." }, { status: 400 });
    }

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { players: { select: { id: true } }, lineup: { include: { slots: true } } as any } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const club = ownership.club as any;
    const result: any = { ok: true, restored: { lineup: false, kit: false, tactics: false } };

    // Restore lineup/tactics if snapshot belongs to same club and lineup is valid
    const snapClubId = snapshot?.club?.id;
    const snapLineup = snapshot?.lineup;
    if (snapLineup && (!snapClubId || snapClubId === club.id)) {
      const playerIds = new Set((club.players || []).map((p: any) => p.id));
      const formation = getFormation(snapLineup.formation || DEFAULT_FORMATION_ID);
      const starters = Array.isArray(snapLineup.starters) ? snapLineup.starters : [];
      const bench = Array.isArray(snapLineup.bench) ? snapLineup.bench : [];
      const starterOk = starters.length === 11 && starters.every((s: any) => playerIds.has(s.playerId) && Number.isInteger(s.slotIndex));
      const benchIds = bench.map((b: any) => b.playerId).filter((id: any) => playerIds.has(id));
      const all = new Set([...starters.map((s: any) => s.playerId), ...benchIds]);
      const samePlayerSet = starterOk && all.size === playerIds.size && [...playerIds].every((id) => all.has(id));

      if (starterOk && samePlayerSet) {
        const tactics = parseTacticsJson(snapLineup.tactics ? JSON.stringify(snapLineup.tactics) : (snapLineup.tacticsJson || "{}"));
        // Only restore when different from current DB state (avoid unnecessary writes)
        const currentSlots = Array.isArray(club.lineup?.slots) ? club.lineup.slots : [];
        const serverStarters = currentSlots.filter((s: any) => s.slotType === "STARTER").map((s: any) => `${s.slotIndex}:${s.playerId}`).sort().join("|");
        const snapStarters = starters.map((s: any) => `${s.slotIndex}:${s.playerId}`).sort().join("|");
        const serverBench = currentSlots.filter((s: any) => s.slotType === "BENCH").map((s: any) => `${s.slotIndex}:${s.playerId}`).sort().join("|");
        const snapBench = bench.map((b: any, idx: number) => `${idx}:${b.playerId}`).sort().join("|");
        const sameLineup = serverStarters === snapStarters && serverBench === snapBench && (club.lineup?.formation || "") === formation.id;
        const sameTactics = JSON.stringify(parseTacticsJson(club.lineup?.tacticsJson || "{}")) === JSON.stringify(tactics);

        if (!sameLineup || !sameTactics) {
          await db.lineup.upsert({
            where: { clubId: club.id },
            create: { clubId: club.id, formation: formation.id, tacticsJson: JSON.stringify(tactics) } as any,
            update: { formation: formation.id, tacticsJson: JSON.stringify(tactics) } as any,
          });
          const lineup = await db.lineup.findUnique({ where: { clubId: club.id } });
          if (lineup) {
            await db.lineupSlot.deleteMany({ where: { lineupId: lineup.id } });
            const rows: any[] = [];
            for (const st of starters) {
              const pos = formation.slots.find((sl: any) => sl.slotIndex === st.slotIndex) ?? formation.slots[st.slotIndex] ?? formation.slots[0];
              rows.push({
                lineupId: lineup.id,
                playerId: st.playerId,
                slotType: "STARTER",
                slotIndex: st.slotIndex,
                position: pos.position,
                customX: typeof st.customX === "number" ? st.customX : null,
                customY: typeof st.customY === "number" ? st.customY : null,
              });
            }
            for (let i = 0; i < bench.length; i++) {
              const b = bench[i];
              if (!playerIds.has(b.playerId)) continue;
              rows.push({
                lineupId: lineup.id,
                playerId: b.playerId,
                slotType: "BENCH",
                slotIndex: i,
                position: "BENCH",
                customX: null,
                customY: null,
              });
            }
            if (rows.length > 0) {
              await db.lineupSlot.createMany({ data: rows });
            }
          }
          result.restored.lineup = !sameLineup;
          result.restored.tactics = !sameTactics;
        }
      }
    }

    // Restore active kit selection
    const snapKitType = snapshot?.club?.activeKitType;
    if (snapKitType && ["HOME", "AWAY", "THIRD"].includes(snapKitType)) {
      try {
        const existing = await db.clubKitSelection.findUnique({ where: { clubId_season: { clubId: club.id, season: "2026/27" } } }).catch(() => null);
        if (!existing || (existing as any).activeType !== snapKitType) {
          await db.clubKitSelection.upsert({
            where: { clubId_season: { clubId: club.id, season: "2026/27" } },
            update: { activeType: snapKitType } as any,
            create: { clubId: club.id, season: "2026/27", activeType: snapKitType } as any,
          });
          result.restored.kit = true;
        }
      } catch {
        // ignore
      }
    }

    return NextResponse.json(result);
  } catch (error) {
    logger.error("api.state.restore.post: failed", error);
    return NextResponse.json({ error: "Failed to restore snapshot." }, { status: 500 });
  }
}
