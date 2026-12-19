import { NextResponse, type NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const clientId = (process.env.DISCORD_CLIENT_ID || "").trim();
  if (!clientId) {
    return NextResponse.redirect(new URL("/login?error=discord_not_configured", request.url));
  }

  const origin = new URL(request.url).origin;
  const redirectUri = `${origin}/api/auth/callback/discord`;
  const nextRaw = request.nextUrl.searchParams.get("next") || "";
  const next = nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "";

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "identify email",
    prompt: "consent",
  });
  if (next) {
    params.set("state", encodeURIComponent(next));
  }

  return NextResponse.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
}
