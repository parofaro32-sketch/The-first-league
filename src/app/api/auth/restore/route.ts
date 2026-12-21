import { NextResponse } from "next/server";
import { ensureSchemaReady } from "@/lib/bootstrap";
import { getCurrentUser, tryRestoreSessionFromRecovery, displayName, buildRecoveryTokenForUser, syncRecoveryCookieFromUser, createSession } from "@/lib/session";
import { logger } from "@/lib/logger";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export async function POST(request: Request) {
  try {
    await ensureSchemaReady();

    // If already authenticated, return current user.
    const existing = await getCurrentUser();
    if (existing) {
      await syncRecoveryCookieFromUser(existing);
      return NextResponse.json({
        ok: true,
        restored: false,
        authenticated: true,
        configured: isSupabaseConfigured(),
        recoveryToken: buildRecoveryTokenForUser(existing) ?? undefined,
        user: {
          id: existing.id,
          email: existing.email,
          managerName: displayName(existing),
          username: existing.username,
          createdAt: existing.createdAt,
          club: existing.ownership
            ? {
                id: existing.ownership.club.id,
                name: existing.ownership.club.name,
                abbreviation: existing.ownership.club.abbreviation,
                primaryColor: existing.ownership.club.primaryColor,
                secondaryColor: existing.ownership.club.secondaryColor,
                accentColor: existing.ownership.club.accentColor,
                badgeShape: existing.ownership.club.badgeShape,
                serverId: existing.ownership.club.server.id,
                serverName: existing.ownership.club.server.name,
              }
            : null,
        },
      });
    }

    const body = await request.json().catch(() => ({} as Record<string, unknown>));
    const token = typeof body?.recoveryToken === "string" ? body.recoveryToken : null;

    const restoredUser = await tryRestoreSessionFromRecovery({
      reason: "explicit-restore",
      token,
      createSessionCookie: false,
    });

    if (!restoredUser) {
      return NextResponse.json({
        ok: false,
        restored: false,
        authenticated: false,
        configured: isSupabaseConfigured(),
      });
    }

    const payload = {
      ok: true,
      restored: true,
      authenticated: true,
      configured: isSupabaseConfigured(),
      recoveryToken: buildRecoveryTokenForUser(restoredUser) ?? undefined,
      user: {
        id: restoredUser.id,
        email: restoredUser.email,
        managerName: displayName(restoredUser),
        username: restoredUser.username,
        createdAt: restoredUser.createdAt,
        club: restoredUser.ownership
          ? {
              id: restoredUser.ownership.club.id,
              name: restoredUser.ownership.club.name,
              abbreviation: restoredUser.ownership.club.abbreviation,
              primaryColor: restoredUser.ownership.club.primaryColor,
              secondaryColor: restoredUser.ownership.club.secondaryColor,
              accentColor: restoredUser.ownership.club.accentColor,
              badgeShape: restoredUser.ownership.club.badgeShape,
              serverId: restoredUser.ownership.club.server.id,
              serverName: restoredUser.ownership.club.server.name,
            }
          : null,
      },
    };

    const finalResponse = NextResponse.json(payload);
    await createSession(restoredUser.id, finalResponse);
    await syncRecoveryCookieFromUser(restoredUser, finalResponse);
    return finalResponse;
  } catch (err) {
    logger.error("api.auth.restore: failed", err);
    return NextResponse.json(
      { ok: false, restored: false, authenticated: false, error: "Restore failed." },
      { status: 500 }
    );
  }
}
