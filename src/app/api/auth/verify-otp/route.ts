import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { db } from "@/lib/db";
import { displayName } from "@/lib/session";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  code: z.string().trim().min(4, "Enter the verification code.").max(12, "Invalid code."),
});

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        { error: "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY." },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input." }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const code = parsed.data.code.trim();
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token: code,
      type: "email",
    });

    if (error || !data.user) {
      logger.warn("api.auth.verify-otp: verification failed", { message: error?.message, status: error?.status });
      const msg = (error?.message || "").toLowerCase();
      if (msg.includes("expired")) {
        return NextResponse.json({ error: "This code has expired. Please request a new one." }, { status: 400 });
      }
      if (msg.includes("invalid") || msg.includes("token")) {
        return NextResponse.json({ error: "Incorrect verification code. Please check and try again." }, { status: 400 });
      }
      return NextResponse.json({ error: "Verification failed. Please try again.", detail: error?.message }, { status: 400 });
    }

    const authUser = data.user;
    const authEmail = (authUser.email || email).toLowerCase().trim();

    // Find existing local profile by Supabase auth ID.
    let user = await db.user.findUnique({
      where: { supabaseAuthId: authUser.id },
      include: { ownership: { include: { club: { include: { server: true } } } } },
    });

    // Safe link: if a local user already has this verified email stored (and no supabase id), link it.
    if (!user) {
      const byEmail = await db.user.findUnique({
        where: { email: authEmail },
        include: { ownership: { include: { club: { include: { server: true } } } } },
      });
      if (byEmail && !byEmail.supabaseAuthId) {
        user = await db.user.update({
          where: { id: byEmail.id },
          data: { supabaseAuthId: authUser.id, email: authEmail },
          include: { ownership: { include: { club: { include: { server: true } } } } },
        });
      }
    }

    if (!user) {
      // Authenticated in Supabase, but no local manager profile yet.
      return NextResponse.json({
        ok: true,
        needsProfile: true,
        email: authEmail,
        supabaseAuthId: authUser.id,
      });
    }

    return NextResponse.json({
      ok: true,
      needsProfile: false,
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
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.auth.verify-otp: failed", error);
    return NextResponse.json({ error: "Verification failed.", detail: message }, { status: 500 });
  }
}
