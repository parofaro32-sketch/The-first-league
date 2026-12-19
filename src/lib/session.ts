import crypto from "crypto";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { db } from "./db";

export const SESSION_COOKIE = "fm_session";
const SESSION_DAYS = 30;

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

export async function createSession(userId: string): Promise<string> {
  const token = newToken();
  const expiresAt = sessionExpiry();
  await db.session.create({
    data: { token, userId, expiresAt },
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });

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
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await db.session.findUnique({
    where: { token },
    select: { id: true, userId: true, expiresAt: true },
  });

  if (!session) return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    await db.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  return getUserById(session.userId);
}

export async function getCurrentUser() {
  // 1) Supabase-authenticated user (email OTP flow)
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

  // 2) DB cookie session (Discord OAuth / legacy session)
  return getUserFromCookieSession();
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHORIZED");
  return user;
}

export async function clearSession() {
  // Clear DB cookie session
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE)?.value;
    if (token) {
      await db.session.deleteMany({ where: { token } });
    }
    cookieStore.set(SESSION_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      expires: new Date(0),
    });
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
