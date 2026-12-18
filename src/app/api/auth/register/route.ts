import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { registerSchema, hashPassword, normalizeUsername } from "@/lib/auth";
import { createSession } from "@/lib/session";
import { Prisma } from "@prisma/client";
import { logger } from "@/lib/logger";
import { getUsernameModerationError } from "@/lib/moderation";
import { ensureBootstrapped } from "@/lib/bootstrap";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message || "Invalid registration details.";
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const username = normalizeUsername(parsed.data.username);
    const password = parsed.data.password;

    const moderationError = getUsernameModerationError(username);
    if (moderationError) {
      return NextResponse.json({ error: moderationError }, { status: 400 });
    }

    // Case-insensitive duplicate check (SQLite unique is case-sensitive by default).
    const existing = await db.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "User" WHERE lower("username") = lower(${username}) LIMIT 1
    `;
    if (existing.length > 0) {
      return NextResponse.json({ error: "That username is already taken." }, { status: 409 });
    }

    const passwordHash = await hashPassword(password);

    const user = await db.user.create({
      data: {
        username,
        passwordHash,
      },
      select: { id: true, username: true, createdAt: true },
    });

    await createSession(user.id);

    return NextResponse.json({
      ok: true,
      user: {
        id: user.id,
        username: user.username,
        createdAt: user.createdAt,
        club: null,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json({ error: "That username is already taken." }, { status: 409 });
    }
    logger.error("Register error:", error);
    return NextResponse.json(
      { error: "Registration failed due to a server error. Please try again." },
      { status: 500 }
    );
  }
}
