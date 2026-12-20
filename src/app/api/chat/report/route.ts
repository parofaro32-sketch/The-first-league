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

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      select: { club: { select: { serverId: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const body = await request.json().catch(() => ({} as any));
    const messageId = typeof body.messageId === "string" ? body.messageId : "";
    if (!messageId) return NextResponse.json({ error: "Missing messageId." }, { status: 400 });

    const msg = await db.chatMessage.findUnique({ where: { id: messageId } });
    if (!msg || msg.serverId !== ownership.club.serverId) {
      return NextResponse.json({ error: "Message not found." }, { status: 404 });
    }

    // Moderation-ready: log the report. A dedicated moderation table can be added later.
    logger.warn("chat.report", {
      reporterUserId: user.id,
      messageId: msg.id,
      serverId: msg.serverId,
      senderUserId: msg.userId,
      body: msg.body.slice(0, 200),
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error("api.chat.report: failed", error);
    return NextResponse.json({ error: "Failed to report message." }, { status: 500 });
  }
}
