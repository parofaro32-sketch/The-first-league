import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function POST() {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const result = await db.notification.updateMany({
      where: { userId: user.id, read: false },
      data: { read: true },
    });

    return NextResponse.json({ ok: true, updated: result.count });
  } catch (error) {
    logger.error("api.notifications.read_all: failed", error);
    return NextResponse.json({ error: "Failed to mark notifications as read." }, { status: 500 });
  }
}
