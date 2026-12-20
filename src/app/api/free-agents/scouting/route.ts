import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { processDueScoutingJobs } from "@/lib/free-agents";

export async function GET() {
  try {
    await ensureBootstrapped();
    await processDueScoutingJobs().catch(() => {});

    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const jobs = await db.scoutingJob.findMany({
      where: { managerId: user.id },
      include: {
        freeAgent: {
          select: { id: true, firstName: true, lastName: true, age: true, nationality: true, mainPosition: true, secondaryPosition: true, status: true, ovr: true, potential: true },
        },
      },
      orderBy: [{ requestedAt: "desc" }],
      take: 100,
    });

    const items = jobs.map((j) => {
      const isComplete = j.status === "COMPLETED";
      let report: any = null;
      if (isComplete && j.report) {
        try { report = JSON.parse(j.report); } catch { report = null; }
      }
      return {
        id: j.id,
        status: j.status,
        requestedAt: j.requestedAt,
        readyAt: j.readyAt,
        completedAt: j.completedAt,
        freeAgent: {
          id: j.freeAgent.id,
          name: `${j.freeAgent.firstName} ${j.freeAgent.lastName}`,
          age: j.freeAgent.age,
          nationality: j.freeAgent.nationality,
          mainPosition: j.freeAgent.mainPosition,
          secondaryPosition: j.freeAgent.secondaryPosition,
          status: j.freeAgent.status,
          // Only expose OVR/potential on completed reports
          ovr: isComplete ? j.freeAgent.ovr : null,
          potential: isComplete ? j.freeAgent.potential : null,
        },
        report,
      };
    });

    return NextResponse.json({ jobs: items });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.free-agents.scouting.list: failed", error);
    return NextResponse.json({ error: "Failed to load scouting reports.", detail: message }, { status: 500 });
  }
}
