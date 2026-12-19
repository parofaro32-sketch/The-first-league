import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { logger } from "@/lib/logger";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const nextRaw = url.searchParams.get("next") || "";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "";
  const origin = url.origin;

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const supabaseKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ""
  ).trim();

  const redirectTo = (path: string) => NextResponse.redirect(new URL(path, origin));

  if (!supabaseUrl || !supabaseKey) {
    return redirectTo(`/login?error=${encodeURIComponent("Supabase is not configured.")}`);
  }

  // Prepare a redirect response so we can attach cookies to it.
  let response = NextResponse.redirect(new URL(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`, origin));

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.redirect(new URL(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`, origin));
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  try {
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        logger.error("auth.callback: code exchange failed", { message: error.message });
        return redirectTo(`/login?error=${encodeURIComponent("Email verification failed. Please try signing in again.")}${next ? `&next=${encodeURIComponent(next)}` : ""}`);
      }
      return response;
    }

    if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({
        type: type as any,
        token_hash: tokenHash,
      });
      if (error) {
        logger.error("auth.callback: token_hash verify failed", { message: error.message, type });
        return redirectTo(`/login?error=${encodeURIComponent("Email verification failed. Please try signing in again.")}${next ? `&next=${encodeURIComponent(next)}` : ""}`);
      }
      return response;
    }

    // No recognizable auth params - just go to login.
    return redirectTo(`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`);
  } catch (error) {
    logger.error("auth.callback: unexpected error", error);
    return redirectTo(`/login?error=${encodeURIComponent("Email verification failed. Please try again.")}${next ? `&next=${encodeURIComponent(next)}` : ""}`);
  }
}
