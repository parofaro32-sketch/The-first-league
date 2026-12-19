import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === "string" ? body.id : "";
    if (!id) return NextResponse.json({ error: "Missing notification id." }, { status: 400 });

    const result = await db.notification.updateMany({
      where: { id, userId: user.id },
      data: { read: true },
    });

    return NextResponse.json({ ok: true, updated: result.count });
  } catch (error) {
    logger.error("api.notifications.read: failed", error);
    return NextResponse.json({ error: "Failed to mark notification as read." }, { status: 500 });
  }
}
