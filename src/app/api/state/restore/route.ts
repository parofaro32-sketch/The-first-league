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

    // Restore accepted free-agent signings (idempotent, no negotiation reroll)
    const signings = Array.isArray(snapshot?.freeAgentSignings) ? snapshot.freeAgentSignings : [];
    let faRestored = 0;
    for (const b of signings.slice(0, 30)) {
      try {
        const freeAgentId = typeof b?.freeAgentId === "string" ? b.freeAgentId : null;
        if (!freeAgentId) continue;
        const weeklyWage = Math.max(1000, Math.floor(Number(b.weeklyWage) || 0));
        const signingBonus = Math.max(0, Math.floor(Number(b.signingBonus) || 0));
        const guaranteedMatches = Math.max(0, Math.min(60, Math.floor(Number(b.guaranteedMatches) || 0)));
        const contractLength = Math.max(1, Math.min(5, Math.floor(Number(b.contractLength) || 1)));
        const squadRole = typeof b.squadRole === "string" ? b.squadRole : "ROTATION";
        const role = ["KEY_PLAYER","STARTER","ROTATION","BACKUP","PROSPECT"].includes(squadRole) ? squadRole : "ROTATION";

        const agent = await db.freeAgent.findUnique({ where: { id: freeAgentId } });
        if (!agent || (agent as any).serverId !== club.serverId) continue;

        const existingPlayers = await db.player.findMany({ where: { clubId: club.id }, select: { id: true, firstName: true, lastName: true, age: true, ovr: true, mainPosition: true } });
        const alreadyOnClub = existingPlayers.some((p: any) => p.firstName === agent.firstName && p.lastName === agent.lastName && p.age === agent.age && p.ovr === agent.ovr && p.mainPosition === agent.mainPosition);
        if (alreadyOnClub) continue;
        if (agent.status !== "AVAILABLE") {
          // If signed by us, but player missing (unlikely), skip to avoid conflict.
          continue;
        }

        const freshClub = await db.club.findUnique({ where: { id: club.id }, select: { id: true, name: true, budget: true, serverId: true } });
        if (!freshClub) continue;
        if (freshClub.budget < signingBonus) continue;

        const playerName = `${agent.firstName} ${agent.lastName}`;
        await db.$transaction(async (tx) => {
          const freshAgent = await tx.freeAgent.findUnique({ where: { id: agent.id } });
          if (!freshAgent || freshAgent.status !== "AVAILABLE" || freshAgent.serverId !== club.serverId) throw new Error("AGENT_UNAVAILABLE");
          const fc = await tx.club.findUnique({ where: { id: club.id }, select: { id: true, name: true, budget: true } });
          if (!fc) throw new Error("CLUB_NOT_FOUND");
          if (fc.budget < signingBonus) throw new Error("INSUFFICIENT_BUDGET");

          const claimed = await tx.freeAgent.updateMany({ where: { id: freshAgent.id, status: "AVAILABLE" }, data: { status: "SIGNED", signedByClubId: fc.id, signedAt: new Date() } });
          if (claimed.count !== 1) throw new Error("AGENT_UNAVAILABLE");

          const nextBudget = fc.budget - signingBonus;
          const maxSort = await tx.player.aggregate({ where: { clubId: fc.id }, _max: { sortOrder: true } });
          const sortOrder = (maxSort._max.sortOrder ?? 0) + 1;
          const player = await tx.player.create({
            data: {
              id: `fa-${freshAgent.id}`,
              clubId: fc.id,
              firstName: freshAgent.firstName,
              lastName: freshAgent.lastName,
              age: freshAgent.age,
              nationality: freshAgent.nationality,
              ovr: freshAgent.ovr,
              mainPosition: freshAgent.mainPosition,
              secondaryPosition: freshAgent.secondaryPosition,
              pace: (freshAgent as any).pace,
              shooting: (freshAgent as any).shooting,
              passing: (freshAgent as any).passing,
              dribbling: (freshAgent as any).dribbling,
              defending: (freshAgent as any).defending,
              physical: (freshAgent as any).physical,
              goalkeeping: (freshAgent as any).goalkeeping,
              ambition: (freshAgent as any).ambition ?? 50,
              loyalty: (freshAgent as any).loyalty ?? 50,
              professionalism: (freshAgent as any).professionalism ?? 50,
              wageDemand: (freshAgent as any).wageDemand ?? 50,
              playingTimeDemand: (freshAgent as any).playingTimeDemand ?? 50,
              developmentFocus: (freshAgent as any).developmentFocus ?? 50,
              competitiveDrive: (freshAgent as any).competitiveDrive ?? 50,
              roleAmbition: (freshAgent as any).roleAmbition ?? 50,
              contractSecurity: (freshAgent as any).contractSecurity ?? 50,
              riskTolerance: (freshAgent as any).riskTolerance ?? 50,
              signingBonusValue: (freshAgent as any).signingBonusValue ?? 50,
              negotiationPatience: (freshAgent as any).negotiationPatience ?? 50,
              playstyles: (freshAgent as any).playstyles ?? "[]",
              sortOrder,
            } as any,
          });

          await tx.club.update({ where: { id: fc.id }, data: { budget: nextBudget } });
          await tx.financialTransaction.create({
            data: {
              id: `ft-restore-${freshAgent.id}`,
              clubId: fc.id,
              amount: -signingBonus,
              balanceAfter: nextBudget,
              type: "FREE_AGENT_SIGNING_BONUS",
              description: `Signing bonus for free agent ${playerName} (restored from backup)`,
            } as any,
          });
          await tx.playerContract.create({
            data: {
              id: `pc-restore-${freshAgent.id}`,
              playerId: player.id,
              clubId: fc.id,
              weeklyWage,
              signingBonus,
              guaranteedMatches,
              contractLength,
              squadRole: role,
            } as any,
          });
        });
        faRestored++;
      } catch {
        // ignore individual restore failures
      }
    }
    result.restored.freeAgents = faRestored;

    return NextResponse.json(result);
  } catch (error) {
    logger.error("api.state.restore.post: failed", error);
    return NextResponse.json({ error: "Failed to restore snapshot." }, { status: 500 });
  }
}
