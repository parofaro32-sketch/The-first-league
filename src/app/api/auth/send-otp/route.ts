import { NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(254),
  next: z.string().optional(),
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
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid email." }, { status: 400 });
    }

    const email = parsed.data.email.toLowerCase().trim();
    const nextRaw = typeof parsed.data.next === "string" ? parsed.data.next : "";
    const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "";

    const origin = new URL(request.url).origin;
    const callbackUrl = new URL("/auth/callback", origin);
    if (next) callbackUrl.searchParams.set("next", next);

    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: callbackUrl.toString(),
      },
    });

    if (error) {
      logger.error("api.auth.send-otp: supabase error", { message: error.message, status: error.status });
      const msg = (error.message || "").toLowerCase();
      if (msg.includes("rate") || msg.includes("too many") || msg.includes("security purposes")) {
        return NextResponse.json(
          { error: "Too many requests. Please wait a moment before requesting another code." },
          { status: 429 }
        );
      }
      return NextResponse.json(
        { error: "Could not send verification code. Please try again.", detail: error.message },
        { status: 400 }
      );
    }

    return NextResponse.json({ ok: true, email });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.auth.send-otp: failed", error);
    return NextResponse.json({ error: "Failed to send verification code.", detail: message }, { status: 500 });
  }
}
