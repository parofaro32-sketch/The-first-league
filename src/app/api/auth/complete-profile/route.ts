import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { db } from "@/lib/db";
import { getUsernameModerationError } from "@/lib/moderation";
import { displayName } from "@/lib/session";

const schema = z.object({
  managerName: z
    .string()
    .trim()
    .min(2, "Manager name must be at least 2 characters.")
    .max(24, "Manager name must be at most 24 characters.")
    .regex(/^[a-zA-Z0-9 _'-]+$/, "Manager name can only contain letters, numbers, spaces, underscores, apostrophes, and hyphens."),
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

    const supabase = await createSupabaseServerClient();
    const { data, error: authError } = await supabase.auth.getUser();
    if (authError || !data.user) {
      return NextResponse.json({ error: "You must be signed in to complete your profile." }, { status: 401 });
    }

    const authUser = data.user;
    const email = authUser.email?.toLowerCase().trim() || null;

    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid manager name." }, { status: 400 });
    }

    const managerName = parsed.data.managerName.trim().replace(/\s+/g, " ");
    const moderationError = getUsernameModerationError(managerName);
    if (moderationError) {
      return NextResponse.json({ error: moderationError }, { status: 400 });
    }

    // If profile already exists for this Supabase auth user, return it.
    const existingByAuth = await db.user.findUnique({
      where: { supabaseAuthId: authUser.id },
      include: { ownership: { include: { club: { include: { server: true } } } } },
    });
    if (existingByAuth) {
      // Allow updating manager name (idempotent / profile edit via same endpoint is fine).
      const updated = await db.user.update({
        where: { id: existingByAuth.id },
        data: { managerName, email: email ?? existingByAuth.email },
        include: { ownership: { include: { club: { include: { server: true } } } } },
      });
      return NextResponse.json({ ok: true, user: serializeUser(updated) });
    }

    // Safe legacy link: if a local user was pre-assigned this verified email (manual migration path), link it.
    if (email) {
      const byEmail = await db.user.findUnique({
        where: { email },
        include: { ownership: { include: { club: { include: { server: true } } } } },
      });
      if (byEmail) {
        if (byEmail.supabaseAuthId && byEmail.supabaseAuthId !== authUser.id) {
          return NextResponse.json(
            { error: "This email is already linked to a different account. Contact support." },
            { status: 409 }
          );
        }
        const linked = await db.user.update({
          where: { id: byEmail.id },
          data: { supabaseAuthId: authUser.id, email, managerName: managerName || byEmail.managerName },
          include: { ownership: { include: { club: { include: { server: true } } } } },
        });
        return NextResponse.json({ ok: true, user: serializeUser(linked), linkedLegacy: true });
      }
    }

    // Create new local profile bound to this Supabase auth user.
    const created = await db.user.create({
      data: {
        email,
        supabaseAuthId: authUser.id,
        managerName,
      },
      include: { ownership: { include: { club: { include: { server: true } } } } },
    });

    return NextResponse.json({ ok: true, user: serializeUser(created), created: true });
  } catch (error: any) {
    // Unique constraint (race: two tabs)
    if (error?.code === "P2002") {
      try {
        const supabase = await createSupabaseServerClient();
        const { data } = await supabase.auth.getUser();
        if (data.user) {
          const existing = await db.user.findUnique({
            where: { supabaseAuthId: data.user.id },
            include: { ownership: { include: { club: { include: { server: true } } } } },
          });
          if (existing) return NextResponse.json({ ok: true, user: serializeUser(existing) });
        }
      } catch {
        // ignore
      }
      return NextResponse.json({ error: "This account already exists. Please refresh and try again." }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.auth.complete-profile: failed", error);
    return NextResponse.json({ error: "Failed to save profile.", detail: message }, { status: 500 });
  }
}

function serializeUser(user: any) {
  return {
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
  };
}
