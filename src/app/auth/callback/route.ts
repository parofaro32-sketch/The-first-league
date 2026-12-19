import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state") || "";

  if (!code) {
    return NextResponse.redirect("/login?error=discord_no_code");
  }

  // Exchange code for access token
  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${Buffer.from(
        process.env.DISCORD_CLIENT_ID + ":" + process.env.DISCORD_CLIENT_SECRET
      ).toString("base64")}`,
    },
    body: new URLSearchParams({
      code,
      grant_type: "authorization_code",
      redirect_uri: "http://localhost:3000/api/auth/callback/discord",
    }),
  });

  const tokenData = await tokenResponse.json();

  if (!tokenResponse.ok) {
    console.error("Discord token exchange error:", tokenData);
    return NextResponse.redirect("/login?error=discord_token_exchange");
  }

  // Get user info with the access token
  const userResponse = await fetch("https://discord.com/api/users/@me", {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
    },
  });

  const userData = await userResponse.json();

  if (!userResponse.ok) {
    console.error("Discord user info error:", userData);
    return NextResponse.redirect("/login?error=discord_user_info");
  }

  // Create a session or JWT for our app
  // For now, create a simple session and redirect
  const payload = {
    user: {
      id: userData.id.toString(),
      username: userData.username,
      discriminator: userData.discriminator,
      avatar: userData.avatar,
    },
    expires: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
  };

  // Create a session cookie - simplified approach
  const sessionId = Buffer.from(JSON.stringify(payload)).toString("base64");

  return NextResponse.redirect(
    `/login?discord_login=1&session=${sessionId}&discord_id=${userData.id}`
  );
}
