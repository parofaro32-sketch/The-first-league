import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { loginSchema, verifyPassword, normalizeUsername } from "@/lib/auth";
import { createSession } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const body = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues[0]?.message || "Invalid login details.";
      return NextResponse.json({ error: message }, { status: 400 });
    }

    const username = normalizeUsername(parsed.data.username);
    const password = parsed.data.password;

    // Case-insensitive lookup for user convenience.
    const matches = await db.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "User" WHERE lower("username") = lower(${username}) LIMIT 1
    `;
    const match = matches[0];

    if (!match) {
      return NextResponse.json(
        { error: "No account found for this username. Please check your username or create a new account." },
        { status: 401 }
      );
    }

    const record = await db.user.findUnique({
      where: { id: match.id },
      select: { id: true, username: true, passwordHash: true, createdAt: true },
    });

    if (!record) {
      return NextResponse.json({ error: "Incorrect username or password." }, { status: 401 });
    }

    const valid = await verifyPassword(password, record.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: "Incorrect password. Please try again." }, { status: 401 });
    }

    await createSession(record.id);

    // Load club ownership for response.
    const ownership = await db.clubOwnership.findUnique({
      where: { userId: record.id },
      include: { club: { include: { server: true } } },
    });

    return NextResponse.json({
      ok: true,
      user: {
        id: record.id,
        username: record.username,
        createdAt: record.createdAt,
        club: ownership
          ? {
              id: ownership.club.id,
              name: ownership.club.name,
              abbreviation: ownership.club.abbreviation,
              primaryColor: ownership.club.primaryColor,
              secondaryColor: ownership.club.secondaryColor,
              accentColor: ownership.club.accentColor,
              badgeShape: ownership.club.badgeShape,
              serverId: ownership.club.server.id,
              serverName: ownership.club.server.name,
            }
          : null,
      },
    });
  } catch (error) {
    logger.error("Login error:", error);
    return NextResponse.json(
      { error: "Login failed due to a server error. Please try again." },
      { status: 500 }
    );
  }
}
