import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { processDueScoutingJobs } from "@/lib/free-agents";
import { ensurePlayerProfiles, ensureFreeAgentProfiles } from "@/lib/game-bootstrap";
import { parsePlaystyles, playstyleDisplayName } from "@/lib/playstyles";

export async function GET(request: Request) {
  try {
    await ensureBootstrapped();
    await processDueScoutingJobs().catch(() => {});
    // Non-blocking: profile backfill is additive/idempotent and must not slow page loads.
    void Promise.all([ensurePlayerProfiles().catch(() => {}), ensureFreeAgentProfiles().catch(() => {})]);

    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { server: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const serverId = ownership.club.serverId;
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const position = (url.searchParams.get("position") || "").trim().toUpperCase();
    const minAge = Number(url.searchParams.get("minAge") || 0);
    const maxAge = Number(url.searchParams.get("maxAge") || 99);
    const sort = (url.searchParams.get("sort") || "age_asc").trim();

    const agents = await db.freeAgent.findMany({
      where: { serverId, status: "AVAILABLE" },
      orderBy: [{ ovr: "desc" }, { age: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        age: true,
        nationality: true,
        mainPosition: true,
        secondaryPosition: true,
        ovr: true,
        potential: true,
        playstyles: true,
        status: true,
        createdAt: true,
      },
    });

    // Only reveal OVR/potential if this manager has a completed scouting report.
    const reports = await db.scoutingJob.findMany({
      where: { managerId: user.id, serverId, status: "COMPLETED" },
      select: { freeAgentId: true, id: true, completedAt: true },
    });
    const scoutedMap = new Map(reports.map((r) => [r.freeAgentId, r]));

    let items = agents.map((a) => {
      const report = scoutedMap.get(a.id);
      const scouted = !!report;
      return {
        id: a.id,
        name: `${a.firstName} ${a.lastName}`,
        firstName: a.firstName,
        lastName: a.lastName,
        age: a.age,
        nationality: a.nationality,
        mainPosition: a.mainPosition,
        secondaryPosition: a.secondaryPosition,
        status: a.status,
        scouted,
        scoutingJobId: report?.id ?? null,
        // OVR/potential/playstyles only when scouted (backend-enforced; not just hidden in UI)
        ovr: scouted ? a.ovr : null,
        potential: scouted ? a.potential : null,
        playstyles: scouted ? parsePlaystyles((a as any).playstyles).map((id) => playstyleDisplayName(id)) : [],
      };
    });

    if (q) items = items.filter((p) => p.name.toLowerCase().includes(q));
    if (position) items = items.filter((p) => p.mainPosition === position || p.secondaryPosition === position);
    if (minAge) items = items.filter((p) => p.age >= minAge);
    if (maxAge < 99) items = items.filter((p) => p.age <= maxAge);

    items.sort((a, b) => {
      switch (sort) {
        case "age_desc": return b.age - a.age || a.name.localeCompare(b.name);
        case "name_asc": return a.name.localeCompare(b.name);
        case "name_desc": return b.name.localeCompare(a.name);
        case "ovr_desc": return (b.ovr ?? -1) - (a.ovr ?? -1) || a.age - b.age;
        case "ovr_asc": return (a.ovr ?? 999) - (b.ovr ?? 999) || a.age - b.age;
        case "age_asc":
        default: return a.age - b.age || a.name.localeCompare(b.name);
      }
    });

    return NextResponse.json({
      server: { id: ownership.club.server.id, name: ownership.club.server.name },
      myClub: {
        id: ownership.club.id,
        name: ownership.club.name,
        abbreviation: ownership.club.abbreviation,
        budget: ownership.club.budget,
      },
      totalAvailable: agents.length,
      agents: items,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.free-agents.list: failed", error);
    return NextResponse.json({ error: "Failed to load free agents.", detail: message }, { status: 500 });
  }
}
