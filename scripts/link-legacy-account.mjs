/**
 * Safe manual migration helper.
 *
 * Usage:
 *   node scripts/link-legacy-account.mjs --username <legacy_username> --email <verified_email>
 *
 * What it does:
 * - Finds the existing local user by legacy username (case-insensitive).
 * - Sets the user's email (lowercased) IF no other user already owns that email.
 * - Does NOT guess ownership, merge accounts, or modify club/lineup data.
 *
 * After running this, the user can sign in via Supabase email OTP using that same
 * verified email. On successful OTP verification, the app links the Supabase auth ID
 * to this existing user record and restores the existing club/dashboard.
 */
import { PrismaClient } from "@prisma/client";

const args = process.argv.slice(2);
function arg(name) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : null;
}

const username = arg("username");
const emailRaw = arg("email");
if (!username || !emailRaw) {
  console.error("Usage: node scripts/link-legacy-account.mjs --username <legacy_username> --email <verified_email>");
  process.exit(1);
}
const email = emailRaw.toLowerCase().trim();

const db = new PrismaClient();
try {
  const matches = await db.$queryRawUnsafe(
    `SELECT id, username, email, "supabaseAuthId", "managerName" FROM "User" WHERE lower(username) = lower(?) LIMIT 1`,
    username
  );
  const user = matches[0];
  if (!user) {
    console.error("No legacy user found for username:", username);
    process.exit(2);
  }
  if (user.supabaseAuthId) {
    console.error("This user is already linked to a Supabase auth identity.");
    process.exit(3);
  }
  const emailOwner = await db.user.findUnique({ where: { email } });
  if (emailOwner && emailOwner.id !== user.id) {
    console.error("That email is already assigned to another user record. No changes made.");
    process.exit(4);
  }

  const updated = await db.user.update({
    where: { id: user.id },
    data: { email, managerName: user.managerName || user.username || null },
    select: { id: true, username: true, email: true, managerName: true },
  });
  console.log("Linked legacy account (email set). No ownership/club data changed.");
  console.log(updated);
  console.log("Next: the user signs in with this email via Supabase OTP; the app will bind supabaseAuthId on verification.");
} finally {
  await db.$disconnect();
}
