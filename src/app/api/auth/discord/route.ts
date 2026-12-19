import { NextResponse, type NextRequest } from "next/server";
import { getDiscordRedirectUri, getDiscordOAuthOrigin } from "@/lib/discord-oauth";

export async function GET(request: NextRequest) {
  const clientId = (process.env.DISCORD_CLIENT_ID || "").trim();
  const clientSecret = (process.env.DISCORD_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    const missing = [
      !clientId ? "DISCORD_CLIENT_ID" : null,
      !clientSecret ? "DISCORD_CLIENT_SECRET" : null,
    ].filter(Boolean).join(", ");
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(`Discord sign-in is not configured (missing: ${missing}). Add the env vars in Vercel and redeploy.`)}`, request.url));
  }

  const origin = getDiscordOAuthOrigin(request);
  const redirectUri = getDiscordRedirectUri(request);
  const nextRaw = request.nextUrl.searchParams.get("next") || "";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "";

  // Debug helper: /api/auth/discord?debug=1 shows the computed redirect URI.
  // Does not expose the client secret.
  if (request.nextUrl.searchParams.get("debug") === "1") {
    const requestHost = (request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host);
    return NextResponse.json({
      ok: true,
      clientId,
      redirectUri,
      origin,
      requestHost,
      vercelProjectProductionUrl: process.env.VERCEL_PROJECT_PRODUCTION_URL || null,
      note: "Add this exact redirectUri in Discord Developer Portal > OAuth2 > Redirects, then Save Changes.",
    });
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "identify email",
    prompt: "consent",
  });
  if (next) {
    params.set("state", next);
  }

  return NextResponse.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
}
