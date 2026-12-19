import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { createSession } from "@/lib/session";
import { logger } from "@/lib/logger";

function getOrigin(request: NextRequest): string {
  const proto = (request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "") || "https").split(",")[0].trim();
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host).split(",")[0].trim();
  if (host) return `${proto}://${host}`;
  return request.nextUrl.origin;
}

function safeNext(value: string | null): string {
  const nextRaw = value || "";
  let decoded = nextRaw;
  try { decoded = decodeURIComponent(nextRaw); } catch { /* ignore */ }
  return decoded.startsWith("/") && !decoded.startsWith("//") ? decoded : "";
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = getOrigin(request);
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");
  const state = url.searchParams.get("state");
  const next = safeNext(state);

  const redirectLoginError = (msg: string) =>
    NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(msg)}`, origin));

  if (error) {
    logger.warn("api.auth.discord.callback: discord returned error", { error });
    return redirectLoginError("Discord sign-in was cancelled or failed. Please try again.");
  }

  if (!code) {
    return redirectLoginError("Discord sign-in failed (missing code). Please try again.");
  }

  const clientId = (process.env.DISCORD_CLIENT_ID || "").trim();
  const clientSecret = (process.env.DISCORD_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return redirectLoginError("Discord is not configured on the server.");
  }

  // Must match the redirect_uri used in the authorize request exactly.
  const redirectUri = `${origin}/api/auth/callback/discord`;

  try {
    await ensureBootstrapped();

    // 1) Exchange code for token
    const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }),
    });

    const tokenData = await tokenRes.json().catch(() => ({} as any));
    if (!tokenRes.ok || !tokenData?.access_token) {
      logger.error("api.auth.discord.callback: token exchange failed", {
        status: tokenRes.status,
        data: tokenData,
        redirectUri,
      });
      return redirectLoginError("Discord sign-in failed during authorization. Please try again.");
    }

    // 2) Fetch Discord user
    const userRes = await fetch("https://discord.com/api/users/@me", {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
      },
    });
    const discordUser = await userRes.json().catch(() => ({} as any));
    if (!userRes.ok || !discordUser?.id) {
      logger.error("api.auth.discord.callback: user fetch failed", { status: userRes.status, data: discordUser });
      return redirectLoginError("Could not read your Discord account. Please try again.");
    }

    const discordId = String(discordUser.id);
    const discordUsername = typeof discordUser.username === "string" ? discordUser.username : null;
    const globalName = typeof discordUser.global_name === "string" ? discordUser.global_name : null;
    const email = typeof discordUser.email === "string" && discordUser.email.includes("@")
      ? discordUser.email.toLowerCase().trim()
      : null;
    const managerName = (globalName || discordUsername || "Manager").trim().slice(0, 24) || "Manager";

    // 3) Find or create local user
    // Priority: discordId link (authoritative)
    let user = await db.user.findUnique({
      where: { discordId },
      include: { ownership: { include: { club: true } } },
    });

    if (!user) {
      // Safe fallback: only link by email when the local record is not already
      // linked to a different Discord/Supabase identity.
      if (email) {
        const byEmail = await db.user.findUnique({
          where: { email },
          include: { ownership: { include: { club: true } } },
        });
        if (byEmail && !byEmail.discordId && !byEmail.supabaseAuthId) {
          user = await db.user.update({
            where: { id: byEmail.id },
            data: {
              discordId,
              email,
              managerName: byEmail.managerName || managerName,
              username: byEmail.username || discordUsername,
            },
            include: { ownership: { include: { club: true } } },
          });
        } else if (byEmail && byEmail.discordId && byEmail.discordId !== discordId) {
          // Email belongs to a different discord-linked account; do not merge.
          return redirectLoginError("This email is already linked to a different account.");
        } else if (byEmail && byEmail.discordId === discordId) {
          user = byEmail;
        }
        // If byEmail has supabaseAuthId but no discordId, do not auto-merge.
      }
    }

    if (!user) {
      // Create a new user for this Discord identity.
      const baseUsername = (discordUsername || `discord_${discordId}`).replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 20) || `d_${discordId.slice(-8)}`;
      let username = baseUsername;
      for (let i = 0; i < 5; i++) {
        const conflict = await db.user.findUnique({ where: { username } });
        if (!conflict) break;
        username = `${baseUsername.slice(0, 16)}_${Math.floor(Math.random() * 9999)}`;
        if (i === 4) username = `d_${discordId.slice(-10)}_${Date.now().toString().slice(-4)}`;
      }

      user = await db.user.create({
        data: {
          discordId,
          email,
          username,
          managerName,
        },
        include: { ownership: { include: { club: true } } },
      });
    } else {
      // Keep profile fresh (non-destructive)
      user = await db.user.update({
        where: { id: user.id },
        data: {
          managerName: user.managerName || managerName,
          username: user.username || discordUsername,
          // only set email if missing
          email: user.email || email,
        },
        include: { ownership: { include: { club: true } } },
      });
    }

    // 4) Create app session (DB cookie)
    await createSession(user.id);

    // 5) Redirect
    const dest = next || (user.ownership?.club ? "/dashboard" : "/servers");
    return NextResponse.redirect(new URL(dest, origin));
  } catch (err) {
    logger.error("api.auth.discord.callback: unexpected error", err);
    return redirectLoginError("Discord sign-in failed. Please try again.");
  }
}
