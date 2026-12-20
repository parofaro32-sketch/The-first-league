import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";
import { newId, scoutingDelayMs, processDueScoutingJobs } from "@/lib/free-agents";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    await processDueScoutingJobs().catch(() => {});

    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: true },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const body = await request.json().catch(() => ({}));
    const freeAgentId = typeof body.freeAgentId === "string" ? body.freeAgentId : "";
    if (!freeAgentId) return NextResponse.json({ error: "Missing freeAgentId." }, { status: 400 });

    const agent = await db.freeAgent.findUnique({ where: { id: freeAgentId } });
    if (!agent || agent.serverId !== ownership.club.serverId) {
      return NextResponse.json({ error: "Free agent not found in your server." }, { status: 404 });
    }
    if (agent.status !== "AVAILABLE") {
      return NextResponse.json({ error: "This player is no longer available as a free agent." }, { status: 409 });
    }

    // Prevent duplicates.
    const existing = await db.scoutingJob.findFirst({
      where: { managerId: user.id, freeAgentId: agent.id },
      orderBy: { requestedAt: "desc" },
    });
    if (existing) {
      // If it was completed, return it. If pending, return it.
      if (existing.status === "COMPLETED") {
        return NextResponse.json({
          ok: true,
          job: {
            id: existing.id,
            status: existing.status,
            requestedAt: existing.requestedAt,
            readyAt: existing.readyAt,
            completedAt: existing.completedAt,
          },
          alreadyScouted: true,
        });
      }
      // Pending - process if due now, otherwise return pending.
      if (existing.status === "PENDING" && existing.readyAt <= new Date()) {
        await processDueScoutingJobs(50).catch(() => {});
        const refreshed = await db.scoutingJob.findUnique({ where: { id: existing.id } });
        if (refreshed?.status === "COMPLETED") {
          return NextResponse.json({
            ok: true,
            job: { id: refreshed.id, status: refreshed.status, requestedAt: refreshed.requestedAt, readyAt: refreshed.readyAt, completedAt: refreshed.completedAt },
            alreadyScouted: true,
          });
        }
      }
      return NextResponse.json({
        ok: true,
        job: {
          id: existing.id,
          status: existing.status,
          requestedAt: existing.requestedAt,
          readyAt: existing.readyAt,
          completedAt: existing.completedAt,
        },
        alreadyPending: existing.status === "PENDING",
      });
    }

    const readyAt = new Date(Date.now() + scoutingDelayMs());
    const job = await db.scoutingJob.create({
      data: {
        id: newId(),
        serverId: ownership.club.serverId,
        clubId: ownership.club.id,
        managerId: user.id,
        freeAgentId: agent.id,
        status: "PENDING",
        readyAt,
      },
    });

    // Immediate confirmation notification (not the report itself).
    await db.notification.create({
      data: {
        id: newId(),
        userId: user.id,
        type: "SCOUTING_REQUESTED",
        title: "Scouting request sent",
        message: `Scouting report requested for ${agent.firstName} ${agent.lastName} (${agent.mainPosition}). Expected in 1-2 hours.`,
        data: JSON.stringify({ scoutingJobId: job.id, freeAgentId: agent.id, href: "/dashboard/scouting" }),
        read: false,
      },
    });

    return NextResponse.json({
      ok: true,
      job: {
        id: job.id,
        status: job.status,
        requestedAt: job.requestedAt,
        readyAt: job.readyAt,
        completedAt: job.completedAt,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.free-agents.scout: failed", error);
    return NextResponse.json({ error: "Failed to request scouting report.", detail: message }, { status: 500 });
  }
}
