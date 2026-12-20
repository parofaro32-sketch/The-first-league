import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";

function sanitizeMessage(input: string): string {
  // Plain text only. Strip control chars, collapse whitespace, trim.
  return input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function GET(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { server: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const url = new URL(request.url);
    const after = url.searchParams.get("after");
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));

    const where: any = { serverId: ownership.club.serverId };
    if (after) {
      const afterMsg = await db.chatMessage.findUnique({ where: { id: after }, select: { createdAt: true } });
      if (afterMsg) where.createdAt = { gt: afterMsg.createdAt };
    }

    const messages = await db.chatMessage.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        userId: true,
        managerName: true,
        clubName: true,
        body: true,
        createdAt: true,
      },
    });

    // Return ascending for chat display.
    const ordered = messages.reverse();

    const readState = await db.chatReadState.findUnique({
      where: { serverId_userId: { serverId: ownership.club.serverId, userId: user.id } },
      select: { lastReadAt: true },
    });

    const lastReadAt = readState?.lastReadAt ?? new Date(0);
    const unreadCount = await db.chatMessage.count({
      where: {
        serverId: ownership.club.serverId,
        createdAt: { gt: lastReadAt },
        userId: { not: user.id },
      },
    });

    return NextResponse.json({
      server: { id: ownership.club.serverId, name: ownership.club.server.name },
      me: {
        userId: user.id,
        managerName: displayName(user),
        clubName: ownership.club.name,
        clubAbbreviation: ownership.club.abbreviation,
      },
      messages: ordered,
      unreadCount,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.chat.get: failed", error);
    return NextResponse.json({ error: "Failed to load chat.", detail: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { server: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const body = await request.json().catch(() => ({} as any));
    const raw = typeof body.body === "string" ? body.body : "";
    const text = sanitizeMessage(raw);

    if (!text) return NextResponse.json({ error: "Message cannot be empty." }, { status: 400 });
    if (text.length > 500) return NextResponse.json({ error: "Message is too long (max 500 characters)." }, { status: 400 });

    // Basic rate limit: max 1 message per 2 seconds, 20 per minute (DB-backed).
    const now = new Date();
    const twoSecondsAgo = new Date(now.getTime() - 2000);
    const oneMinuteAgo = new Date(now.getTime() - 60_000);

    const [recent, lastMinuteCount] = await Promise.all([
      db.chatMessage.findFirst({
        where: { userId: user.id, serverId: ownership.club.serverId, createdAt: { gt: twoSecondsAgo } },
        select: { id: true },
      }),
      db.chatMessage.count({
        where: { userId: user.id, serverId: ownership.club.serverId, createdAt: { gt: oneMinuteAgo } },
      }),
    ]);

    if (recent) return NextResponse.json({ error: "You're sending messages too quickly. Please wait a moment." }, { status: 429 });
    if (lastMinuteCount >= 20) return NextResponse.json({ error: "Rate limit reached. Please wait before sending more messages." }, { status: 429 });

    // Identity is derived from authenticated user + ownership. Never trust client-supplied name/club.
    const msg = await db.chatMessage.create({
      data: {
        serverId: ownership.club.serverId,
        userId: user.id,
        managerName: displayName(user),
        clubName: ownership.club.name,
        body: text,
      },
      select: {
        id: true,
        userId: true,
        managerName: true,
        clubName: true,
        body: true,
        createdAt: true,
      },
    });

    // Update read state for sender.
    await db.chatReadState.upsert({
      where: { serverId_userId: { serverId: ownership.club.serverId, userId: user.id } },
      update: { lastReadAt: msg.createdAt },
      create: { serverId: ownership.club.serverId, userId: user.id, lastReadAt: msg.createdAt },
    });

    return NextResponse.json({ ok: true, message: msg });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.chat.post: failed", error);
    return NextResponse.json({ error: "Failed to send message.", detail: message }, { status: 500 });
  }
}
