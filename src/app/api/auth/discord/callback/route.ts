import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { createSession, syncRecoveryCookieFromUser, restoreOwnershipForDiscordUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { getDiscordOAuthOrigin, getDiscordRedirectUri } from "@/lib/discord-oauth";

function safeNext(value: string | null): string {
  const nextRaw = value || "";
  let decoded = nextRaw;
  try { decoded = decodeURIComponent(nextRaw); } catch { /* ignore */ }
  return decoded.startsWith("/") && !decoded.startsWith("//") ? decoded : "";
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = getDiscordOAuthOrigin(request);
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
    return redirectLoginError("Missing Discord authorization code. Please try again.");
  }

  const clientId = process.env.DISCORD_CLIENT_ID?.trim();
  const clientSecret = process.env.DISCORD_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    logger.error("api.auth.discord.callback: missing DISCORD_CLIENT_ID/SECRET env vars");
    return redirectLoginError("Discord login is not configured. Please contact support.");
  }

  const redirectUri = getDiscordRedirectUri(request);

  try {
    await ensureBootstrapped();

    // 1) Exchange code for access token
    const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenRes.ok) {
      const text = await tokenRes.text().catch(() => "");
      logger.error("api.auth.discord.callback: token exchange failed", { status: tokenRes.status, body: text.slice(0, 500) });
      return redirectLoginError("Discord sign-in failed. Please try again.");
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string; token_type?: string };
    const accessToken = tokenJson.access_token;
    if (!accessToken) {
      logger.error("api.auth.discord.callback: no access_token in response");
      return redirectLoginError("Discord sign-in failed. Please try again.");
    }

    // 2) Fetch Discord user profile
    const userRes = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!userRes.ok) {
      const text = await userRes.text().catch(() => "");
      logger.error("api.auth.discord.callback: users/@me failed", { status: userRes.status, body: text.slice(0, 500) });
      return redirectLoginError("Discord sign-in failed. Please try again.");
    }

    const profile = (await userRes.json()) as {
      id: string;
      username?: string;
      global_name?: string | null;
      email?: string | null;
      verified?: boolean;
    };

    const discordId = profile.id;
    if (!discordId) {
      return redirectLoginError("Discord sign-in failed. Please try again.");
    }

    const discordUsername = (profile.username || "").trim() || null;
    const managerName = (profile.global_name || profile.username || "Manager").trim().slice(0, 32);
    const email = (profile.email || "").trim().toLowerCase() || null;

    // 3) Find or create app user
    let user = await db.user.findUnique({
      where: { discordId },
      include: { ownership: { include: { club: { include: { server: true } } } } },
    });

    if (!user && email) {
      // Safe merge: only link by email if the existing account has no discordId.
      // (Avoid taking over an email/password account automatically.)
      const byEmail = await db.user.findUnique({
        where: { email },
        include: { ownership: { include: { club: { include: { server: true } } } } },
      });
      if (byEmail && !byEmail.discordId) {
        user = await db.user.update({
          where: { id: byEmail.id },
          data: {
            discordId,
            managerName: byEmail.managerName || managerName,
            username: byEmail.username || discordUsername,
          },
          include: { ownership: { include: { club: { include: { server: true } } } } },
        });
      } else if (byEmail && byEmail.discordId && byEmail.discordId !== discordId) {
        // Email belongs to a different Discord-linked account. Do not merge.
        logger.warn("api.auth.discord.callback: email conflict with different discordId", { email });
        return redirectLoginError("This email is already linked to a different account.");
      } else if (byEmail && byEmail.discordId === discordId) {
        user = byEmail;
      }
      // If byEmail has supabaseAuthId but no discordId, do not auto-merge.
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
        include: { ownership: { include: { club: { include: { server: true } } } } },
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
        include: { ownership: { include: { club: { include: { server: true } } } } },
      });
    }

    // 4) Restore ownership from signed recovery cookie if DB was reset.
    user = await restoreOwnershipForDiscordUser(user);

    // 5) Create app session (DB cookie) and attach to redirect response
    const dest = next || (user.ownership?.club ? "/dashboard" : "/servers");
    const response = NextResponse.redirect(new URL(dest, origin));
    await createSession(user.id, response);
    await syncRecoveryCookieFromUser(user, response);
    return response;
  } catch (err) {
    logger.error("api.auth.discord.callback: unexpected error", err);
    return redirectLoginError("Discord sign-in failed. Please try again.");
  }
}
