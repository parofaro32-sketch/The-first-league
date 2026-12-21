import { NextResponse } from "next/server";
import { getCurrentUser, getSupabaseAuthUser, displayName, buildRecoveryTokenForUser, syncRecoveryCookieFromUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureSchemaReady } from "@/lib/bootstrap";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export async function GET() {
  try {
    await ensureSchemaReady();

    const configured = isSupabaseConfigured();
    const user = await getCurrentUser();

    if (user) {
      // Keep signed recovery cookie in sync (ultra-backup for no-DATABASE_URL mode).
      await syncRecoveryCookieFromUser(user);

      const recoveryToken = buildRecoveryTokenForUser(user);

      return NextResponse.json({
        user: {
          id: user.id,
          email: user.email,
          managerName: displayName(user),
          username: user.username,
          createdAt: user.createdAt,
          club: user.ownership
            ? {
                id: user.ownership.club.id,
                name: user.ownership.club.name,
                abbreviation: user.ownership.club.abbreviation,
                primaryColor: user.ownership.club.primaryColor,
                secondaryColor: user.ownership.club.secondaryColor,
                accentColor: user.ownership.club.accentColor,
                badgeShape: user.ownership.club.badgeShape,
                serverId: user.ownership.club.server.id,
                serverName: user.ownership.club.server.name,
              }
            : null,
        },
        configured,
        authenticated: true,
        needsProfile: false,
        recoveryToken: recoveryToken ?? undefined,
      });
    }

    // Supabase-authenticated but no local profile row yet (OTP flow).
    const authUser = await getSupabaseAuthUser();
    if (authUser) {
      return NextResponse.json({
        user: null,
        configured,
        authenticated: true,
        needsProfile: true,
        email: authUser.email ?? null,
      });
    }

    return NextResponse.json({ user: null, configured, authenticated: false, needsProfile: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.auth.me: transient auth check failure", { error: message });
    // Do NOT report authenticated:false on transient DB/infra errors.
    // That would make the client treat a temporary failure as logout.
    return NextResponse.json(
      { error: "Temporary auth check failed. Please retry.", transient: true, configured: isSupabaseConfigured() },
      { status: 503 }
    );
  }
}
