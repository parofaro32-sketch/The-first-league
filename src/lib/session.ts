import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { db, isEphemeralVercelSqlite } from "./db";
import { createRecoveryToken, readRecoveryCookie, setRecoveryCookie, verifyRecoveryToken, clearRecoveryCookie, type RecoveryPayload } from "./recovery";
import { logger } from "./logger";

export const SESSION_COOKIE = "fm_session";
const SESSION_DAYS = 30;
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * SESSION_DAYS;

type CurrentUser = NonNullable<Awaited<ReturnType<typeof getUserById>>>;

export function displayName(user: { managerName?: string | null; username?: string | null; email?: string | null }): string {
  return (
    user.managerName?.trim() ||
    user.username?.trim() ||
    (user.email ? user.email.split("@")[0] : "") ||
    "Manager"
  );
}

function newToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

function sessionExpiry(): Date {
  const d = new Date();
  d.setDate(d.getDate() + SESSION_DAYS);
  return d;
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export function buildRecoveryTokenForUser(user: {
  id: string;
  discordId?: string | null;
  managerName?: string | null;
  username?: string | null;
  email?: string | null;
  ownership?: { clubId: string; club?: { name?: string | null; server?: { name?: string | null } | null } | null } | null;
}): string | null {
  if (!user.discordId) return null;
  return createRecoveryToken({
    discordId: user.discordId,
    uid: user.id,
    mn: user.managerName ?? null,
    un: user.username ?? null,
    em: user.email ?? null,
    cid: user.ownership?.clubId ?? null,
    cn: user.ownership?.club?.name ?? null,
    sn: user.ownership?.club?.server?.name ?? null,
  });
}

export async function refreshRecoveryCookieForUser(
  user: {
    id: string;
    discordId?: string | null;
    managerName?: string | null;
    username?: string | null;
    email?: string | null;
    ownership?: { clubId: string } | null;
  },
  response?: NextResponse,
): Promise<void> {
  const token = buildRecoveryTokenForUser(user);
  if (!token) return;
  await setRecoveryCookie(token, response);
}

async function ensureSchemaForRecovery(): Promise<void> {
  try {
    const mod = await import("./bootstrap");
    await mod.ensureSchemaReady();
  } catch (err) {
    // Best effort; the DB may already be ready.
    logger.warn("session.ensureSchemaForRecovery: failed (continuing)", err);
  }
}

async function getUserById(userId: string) {
  return db.user.findUnique({
    where: { id: userId },
    include: {
      ownership: {
        include: { club: { include: { server: true } } },
      },
    },
  });
}

async function getUserByDiscordId(discordId: string) {
  return db.user.findUnique({
    where: { discordId },
    include: {
      ownership: {
        include: { club: { include: { server: true } } },
      },
    },
  });
}

async function restoreOwnershipIfMissing(user: CurrentUser, recovery: RecoveryPayload): Promise<CurrentUser> {
  if (user.ownership?.clubId) return user;
  const clubId = recovery.cid;
  const clubName = recovery.cn ?? null;
  const serverName = recovery.sn ?? null;
  if (!clubId && !(clubName && serverName)) return user;

  try {
    // Confirm the club exists in this DB (seed may differ in edge cases).
    let club = clubId
      ? await db.club.findUnique({ where: { id: clubId }, select: { id: true, serverId: true, name: true } })
      : null;

    // Fallback for fresh-bootstrapped DBs where IDs differ: match by server+club name.
    if (!club && clubName && serverName) {
      club = await db.club.findFirst({
        where: { name: clubName, server: { name: serverName } },
        select: { id: true, serverId: true, name: true },
      });
      if (club) {
        logger.info("session.restoreOwnershipIfMissing: matched club by name fallback", { clubId: club.id, clubName, serverName, userId: user.id });
      }
    }

    if (!club) {
      logger.warn("session.restoreOwnershipIfMissing: recovery club not found in DB", { clubId, clubName, serverName, userId: user.id });
      return user;
    }

    // Never steal an owned club.
    const existingOwner = await db.clubOwnership.findUnique({ where: { clubId: club.id }, select: { userId: true } });
    if (existingOwner && existingOwner.userId !== user.id) {
      logger.warn("session.restoreOwnershipIfMissing: club already owned by another user", { clubId: club.id, ownerId: existingOwner.userId, userId: user.id });
      return user;
    }

    // If this user already owns a different club in DB, keep DB truth.
    const own = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true } });
    if (own && own.clubId !== club.id) {
      return (await getUserById(user.id)) ?? user;
    }

    if (!existingOwner) {
      await db.clubOwnership.create({
        data: {
          userId: user.id,
          clubId: club.id,
        },
      });
      logger.info("session.restoreOwnershipIfMissing: restored ownership from recovery cookie", {
        userId: user.id,
        discordId: user.discordId,
        clubId: club.id,
      });
    }

    return (await getUserById(user.id)) ?? user;
  } catch (err) {
    // Unique constraint races are safe to ignore; re-read.
    logger.warn("session.restoreOwnershipIfMissing: failed (non-fatal)", {
      userId: user.id,
      clubId,
      error: err instanceof Error ? err.message : String(err),
    });
    return (await getUserById(user.id)) ?? user;
  }
}

async function upsertUserFromRecovery(recovery: RecoveryPayload): Promise<CurrentUser | null> {
  const discordId = recovery.discordId;
  if (!discordId) return null;

  const existing = await getUserByDiscordId(discordId);
  if (existing) {
    // Refresh profile fields if missing (non-destructive).
    const needsUpdate = (!existing.managerName && recovery.mn) || (!existing.username && recovery.un) || (!existing.email && recovery.em);
    if (needsUpdate) {
      try {
        const updated = await db.user.update({
          where: { id: existing.id },
          data: {
            managerName: existing.managerName || recovery.mn || null,
            username: existing.username || recovery.un || null,
            email: existing.email || recovery.em || null,
          },
          include: { ownership: { include: { club: { include: { server: true } } } } },
        });
        return updated;
      } catch {
        return (await getUserByDiscordId(discordId)) ?? existing;
      }
    }
    return existing;
  }

  // Re-create user in fresh/reset DB. Handle username/email conflicts defensively.
  const baseUsername = (recovery.un || `discord_${discordId}`).replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 20) || `d_${discordId.slice(-8)}`;
  let username = baseUsername;

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const data: {
        discordId: string;
        username: string;
        managerName?: string | null;
        email?: string | null;
      } = {
        discordId,
        username,
        managerName: recovery.mn || null,
        email: recovery.em || null,
      };

      // Avoid unique-email conflict with an unrelated account.
      if (data.email) {
        const byEmail = await db.user.findUnique({ where: { email: data.email }, select: { id: true, discordId: true } });
        if (byEmail && byEmail.discordId !== discordId) {
          data.email = null;
        }
      }

      const created = await db.user.create({
        data,
        include: { ownership: { include: { club: { include: { server: true } } } } },
      });
      logger.info("session.upsertUserFromRecovery: recreated user from recovery cookie", {
        userId: created.id,
        discordId,
        hadClubId: !!recovery.cid,
      });
      return created;
    } catch (err: any) {
      // Prisma unique constraint conflict: retry with different username or fall back to lookup.
      const code = err?.code;
      if (code === "P2002") {
        const found = await getUserByDiscordId(discordId);
        if (found) return found;
        username = `${baseUsername.slice(0, 14)}_${Math.floor(Math.random() * 9999)}`;
        continue;
      }
      throw err;
    }
  }

  return await getUserByDiscordId(discordId);
}

export async function tryRestoreSessionFromRecovery(opts?: {
  reason?: string;
  response?: NextResponse;
  token?: string | null;
  createSessionCookie?: boolean;
}): Promise<CurrentUser | null> {
  try {
    const recoveryToken = opts?.token ?? (await readRecoveryCookie());
    const recovery = verifyRecoveryToken(recoveryToken);
    if (!recovery) return null;

    await ensureSchemaForRecovery();

    let user = await upsertUserFromRecovery(recovery);
    if (!user) return null;

    user = await restoreOwnershipIfMissing(user, recovery);

    // Create a fresh session so the user is logged in again.
    if (opts?.createSessionCookie !== false) {
      await createSession(user.id, opts?.response);
    }

    // Refresh recovery cookie with current DB state.
    await refreshRecoveryCookieForUser(user, opts?.response);

    logger.info("session.tryRestoreSessionFromRecovery: restored session", {
      reason: opts?.reason ?? "unknown",
      userId: user.id,
      discordId: user.discordId,
      clubId: user.ownership?.clubId ?? null,
      ephemeral: isEphemeralVercelSqlite(),
    });

    return (await getUserById(user.id)) ?? user;
  } catch (err) {
    logger.warn("session.tryRestoreSessionFromRecovery: failed (non-fatal)", {
      reason: opts?.reason ?? "unknown",
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export async function syncRecoveryCookieFromUser(
  user: {
    id: string;
    discordId?: string | null;
    managerName?: string | null;
    username?: string | null;
    email?: string | null;
    ownership?: { clubId: string } | null;
  },
  response?: NextResponse,
): Promise<void> {
  try {
    await refreshRecoveryCookieForUser(user, response);
  } catch (err) {
    logger.warn("session.syncRecoveryCookieFromUser: failed (non-fatal)", err);
  }
}

export async function restoreOwnershipForDiscordUser(
  user: CurrentUser,
  response?: NextResponse,
): Promise<CurrentUser> {
  if (user.ownership?.clubId) {
    await syncRecoveryCookieFromUser(user, response);
    return user;
  }
  try {
    const recoveryToken = await readRecoveryCookie();
    const recovery = verifyRecoveryToken(recoveryToken);
    if (!recovery) return user;
    if (!user.discordId || recovery.discordId !== user.discordId) return user;
    const restored = await restoreOwnershipIfMissing(user, recovery);
    await syncRecoveryCookieFromUser(restored, response);
    return restored;
  } catch (err) {
    logger.warn("session.restoreOwnershipForDiscordUser: failed (non-fatal)", err);
    return user;
  }
}

export async function createSession(userId: string, response?: NextResponse): Promise<string> {
  const token = newToken();
  const expiresAt = sessionExpiry();
  await db.session.create({
    data: { token, userId, expiresAt },
  });

  const opts = { ...sessionCookieOptions(), expires: expiresAt };

  // Set via cookies() API (Server Components / Route Handlers)
  try {
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, token, opts);
  } catch {
    // ignore - response cookie below is the critical one for redirects
  }

  // Also set explicitly on the response when provided (most reliable for redirects)
  if (response) {
    response.cookies.set(SESSION_COOKIE, token, opts);
  }

  return token;
}

export async function getSupabaseAuthUser() {
  if (!isSupabaseConfigured()) return null;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return data.user;
  } catch {
    return null;
  }
}

async function getUserFromCookieSession() {
  let token: string | undefined;
  try {
    const cookieStore = await cookies();
    token = cookieStore.get(SESSION_COOKIE)?.value;
  } catch {
    // Cannot read request cookies in this context.
    return null;
  }
  if (!token) return null;

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const session = await db.session.findUnique({
        where: { token },
        select: { id: true, userId: true, expiresAt: true },
      });

      if (!session) {
        // Session cookie exists but DB session is missing. This is the classic
        // ephemeral-DB-reset symptom (or natural expiry after row cleanup).
        // Try to restore from signed recovery cookie so the user is not logged out.
        const recovered = await tryRestoreSessionFromRecovery({ reason: "missing-session" });
        if (recovered) return recovered;
        return null;
      }

      if (session.expiresAt.getTime() <= Date.now()) {
        await db.session.delete({ where: { id: session.id } }).catch(() => {});
        const recovered = await tryRestoreSessionFromRecovery({ reason: "expired-session" });
        if (recovered) return recovered;
        return null;
      }

      let user = await getUserById(session.userId);
      if (!user) {
        // Session points to a missing user (DB reset) - recover.
        const recovered = await tryRestoreSessionFromRecovery({ reason: "missing-user" });
        if (recovered) return recovered;
        return null;
      }
      // If DB was partially reset and ownership is missing, try recovery cookie.
      if (!user.ownership && user.discordId) {
        user = await restoreOwnershipForDiscordUser(user);
      }
      // Keep recovery cookie in sync on normal authenticated requests.
      void syncRecoveryCookieFromUser(user);
      return user;
    } catch (err) {
      lastError = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
    }
  }

  // Transient DB/infra failure: before throwing (which causes 503), try
  // recovery-cookie restore as a last-resort fallback for ephemeral mode.
  const recovered = await tryRestoreSessionFromRecovery({ reason: "session-lookup-error" }).catch(() => null);
  if (recovered) return recovered;

  // Transient DB/infra failure: throw so callers return 5xx (retryable)
  // instead of a false 401 that logs the user out on the client.
  throw lastError instanceof Error ? lastError : new Error("Session lookup failed");
}

export async function getCurrentUser() {
  // 1) DB cookie session first (Discord / legacy) - fast, no external network call.
  const cookieUser = await getUserFromCookieSession();
  if (cookieUser) return cookieUser;

  // 2) Supabase-authenticated user (email OTP flow)
  const authUser = await getSupabaseAuthUser();
  if (authUser) {
    let user = await db.user.findUnique({
      where: { supabaseAuthId: authUser.id },
      include: {
        ownership: {
          include: { club: { include: { server: true } } },
        },
      },
    });

    if (user) return user;

    // Safe fallback: link by verified email only if that email is already on the account.
    const email = authUser.email?.toLowerCase().trim();
    if (email) {
      const byEmail = await db.user.findUnique({
        where: { email },
        include: {
          ownership: {
            include: { club: { include: { server: true } } },
          },
        },
      });

      if (byEmail && !byEmail.supabaseAuthId) {
        user = await db.user.update({
          where: { id: byEmail.id },
          data: {
            supabaseAuthId: authUser.id,
            email,
          },
          include: {
            ownership: {
              include: { club: { include: { server: true } } },
            },
          },
        });
        return user;
      }
    }
  }

  return null;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHORIZED");
  return user;
}

export async function clearSession(response?: NextResponse) {
  // Clear DB cookie session
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE)?.value;
    if (token) {
      await db.session.deleteMany({ where: { token } });
    }
    const expired = {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
      expires: new Date(0),
    };
    cookieStore.set(SESSION_COOKIE, "", expired);
    if (response) response.cookies.set(SESSION_COOKIE, "", expired);
  } catch {
    // ignore
  }

  // NOTE: We intentionally do NOT clear the fm_recovery cookie on logout.
  // In no-DATABASE_URL ephemeral fallback mode, the recovery cookie is the only
  // durable proof of Discord identity + club ownership across /tmp DB resets.
  // Clearing it on logout would cause "club reset" after the next reset.
  // Explicit logout still works because we clear the session cookie; recovery
  // only auto-restores when a stale session cookie is present (DB reset case).

  // Clear Supabase session if configured
  if (isSupabaseConfigured()) {
    try {
      const supabase = await createSupabaseServerClient();
      await supabase.auth.signOut();
    } catch {
      // ignore
    }
  }
}
