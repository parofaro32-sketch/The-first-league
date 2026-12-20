import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";

export async function POST() {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      select: { club: { select: { serverId: true } } },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const now = new Date();
    await db.chatReadState.upsert({
      where: { serverId_userId: { serverId: ownership.club.serverId, userId: user.id } },
      update: { lastReadAt: now },
      create: { serverId: ownership.club.serverId, userId: user.id, lastReadAt: now },
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to mark chat as read." }, { status: 500 });
  }
}
