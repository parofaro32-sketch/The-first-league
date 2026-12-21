import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser, syncRecoveryCookieFromUser, buildRecoveryTokenForUser } from "@/lib/session";
import { Prisma } from "@prisma/client";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { logger } from "@/lib/logger";

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "You must be signed in to claim a club." }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const clubId = typeof body?.clubId === "string" ? body.clubId : "";
    if (!clubId) {
      return NextResponse.json({ error: "Missing club selection." }, { status: 400 });
    }

    const result = await db.$transaction(async (tx) => {
      const existingOwnership = await tx.clubOwnership.findUnique({
        where: { userId: user.id },
        include: { club: { select: { id: true, name: true, serverId: true, server: { select: { name: true } } } } },
      });
      if (existingOwnership) {
        if (existingOwnership.clubId === clubId) {
          return {
            ok: true as const,
            club: {
              id: existingOwnership.club.id,
              name: existingOwnership.club.name,
              serverId: existingOwnership.club.serverId,
              serverName: existingOwnership.club.server.name,
            },
          };
        }
        return {
          ok: false as const,
          status: 409,
          error: `You already manage ${existingOwnership.club.name}. Resign from your current club before joining another.`,
        };
      }

      const club = await tx.club.findUnique({
        where: { id: clubId },
        include: {
          ownership: true,
          server: { select: { id: true, name: true } },
          _count: { select: { players: true } },
        },
      });

      if (!club) {
        return { ok: false as const, status: 404, error: "Club not found." };
      }

      if (club.ownership) {
        return {
          ok: false as const,
          status: 409,
          error: "This club has just been taken by another manager. Please choose another club.",
          code: "CLUB_TAKEN",
        };
      }

      if (club._count.players < 25) {
        return {
          ok: false as const,
          status: 500,
          error: "This club squad is not ready yet. Please try another club or retry in a moment.",
        };
      }

      await tx.clubOwnership.create({
        data: {
          userId: user.id,
          clubId: club.id,
        },
      });

      return {
        ok: true as const,
        club: {
          id: club.id,
          name: club.name,
          serverId: club.server.id,
          serverName: club.server.name,
        },
      };
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error, code: (result as { code?: string }).code },
        { status: result.status }
      );
    }

    const recoveryPayload = {
      id: user.id,
      discordId: user.discordId,
      managerName: user.managerName,
      username: user.username,
      email: user.email,
      ownership: {
        clubId: result.club.id,
        club: { name: result.club.name, server: { name: result.club.serverName } },
      },
    };
    const response = NextResponse.json({
      ok: true,
      club: result.club,
      recoveryToken: buildRecoveryTokenForUser(recoveryPayload) ?? undefined,
    });
    // Persist ownership in the signed recovery cookie (ultra-backup for no-DATABASE_URL mode).
    await syncRecoveryCookieFromUser(recoveryPayload, response);
    return response;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Unique constraint violation from race condition.
      const target = (error.meta?.target as string[] | string | undefined) ?? "";
      const targetStr = Array.isArray(target) ? target.join(",") : String(target);
      if (targetStr.includes("userId")) {
        return NextResponse.json(
          { error: "You already manage a club. Resign from your current club before joining another." },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { error: "This club has just been taken by another manager. Please choose another club.", code: "CLUB_TAKEN" },
        { status: 409 }
      );
    }
    logger.error("Claim club error:", error);
    return NextResponse.json({ error: "Failed to claim club due to a server error." }, { status: 500 });
  }
}
