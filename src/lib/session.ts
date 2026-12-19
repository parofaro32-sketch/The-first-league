import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { db } from "./db";

export function displayName(user: { managerName?: string | null; username?: string | null; email?: string | null }): string {
  return (
    user.managerName?.trim() ||
    user.username?.trim() ||
    (user.email ? user.email.split("@")[0] : "") ||
    "Manager"
  );
}

export async function getSupabaseAuthUser() {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}

export async function getCurrentUser() {
  const authUser = await getSupabaseAuthUser();
  if (!authUser) return null;

  // 1) Find by Supabase auth ID (primary)
  let user = await db.user.findUnique({
    where: { supabaseAuthId: authUser.id },
    include: {
      ownership: {
        include: { club: { include: { server: true } } },
      },
    },
  });

  if (user) return user;

  // 2) Safe fallback: link by verified email only if that email is already on the account.
  // (Do not guess ownership; this only links when the email was previously stored.)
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

  return null;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHORIZED");
  return user;
}

export async function clearSession() {
  if (!isSupabaseConfigured()) return;
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
}
