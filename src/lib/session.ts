import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { db } from "./db";

export const SESSION_COOKIE = "fm_session";
const SESSION_DAYS = 30;
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * SESSION_DAYS;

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

      if (!session) return null;

      if (session.expiresAt.getTime() <= Date.now()) {
        await db.session.delete({ where: { id: session.id } }).catch(() => {});
        return null;
      }

      const user = await getUserById(session.userId);
      return user;
    } catch (err) {
      lastError = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
    }
  }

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
