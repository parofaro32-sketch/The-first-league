import { NextResponse } from "next/server";
import { getCurrentUser, getSupabaseAuthUser, displayName } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export async function GET() {
  try {
    await ensureBootstrapped();

    const configured = isSupabaseConfigured();
    const user = await getCurrentUser();

    if (user) {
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
    logger.error("Auth me error:", error);
    return NextResponse.json({ user: null, configured: isSupabaseConfigured(), authenticated: false });
  }
}
