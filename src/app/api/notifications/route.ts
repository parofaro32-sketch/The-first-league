import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { processDueScoutingJobs } from "@/lib/free-agents";
import { logger } from "@/lib/logger";

export async function GET(request: Request) {
  try {
    await ensureBootstrapped();
    await processDueScoutingJobs().catch(() => {});
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const url = new URL(request.url);
    const unreadOnly = url.searchParams.get("unread") === "1";
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));

    const [notifications, unreadCount] = await Promise.all([
      db.notification.findMany({
        where: { userId: user.id, ...(unreadOnly ? { read: false } : {}) },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      db.notification.count({ where: { userId: user.id, read: false } }),
    ]);

    return NextResponse.json({
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        data: n.data ? safeParse(n.data) : null,
        read: n.read,
        createdAt: n.createdAt,
      })),
      unreadCount,
    });
  } catch (error) {
    logger.error("api.notifications.get: failed", error);
    return NextResponse.json({ error: "Failed to load notifications." }, { status: 500 });
  }
}

function safeParse(s: string) {
  try { return JSON.parse(s); } catch { return null; }
}
