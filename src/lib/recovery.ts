import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const RECOVERY_COOKIE = "fm_recovery";
const RECOVERY_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year

export type RecoveryPayload = {
  v: 1;
  discordId: string;
  uid: string;
  mn?: string | null;
  un?: string | null;
  em?: string | null;
  cid?: string | null; // clubId
  cn?: string | null;  // club name fallback
  sn?: string | null;  // server name fallback
  iat: number;
  exp: number;
};

function getRecoverySecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.RECOVERY_SECRET?.trim() ||
    process.env.DISCORD_CLIENT_SECRET?.trim() ||
    "pitch-dominion-recovery-v1"
  );
}

function b64urlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function b64urlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

function sign(data: string): string {
  return crypto.createHmac("sha256", getRecoverySecret()).update(data).digest("base64url");
}

export function createRecoveryToken(payload: Omit<RecoveryPayload, "v" | "iat" | "exp">): string {
  const now = Math.floor(Date.now() / 1000);
  const full: RecoveryPayload = {
    v: 1,
    discordId: payload.discordId,
    uid: payload.uid,
    mn: payload.mn ?? null,
    un: payload.un ?? null,
    em: payload.em ?? null,
    cid: payload.cid ?? null,
    cn: payload.cn ?? null,
    sn: payload.sn ?? null,
    iat: now,
    exp: now + RECOVERY_MAX_AGE_SECONDS,
  };
  const body = b64urlEncode(JSON.stringify(full));
  const sig = sign(body);
  return `${body}.${sig}`;
}

export function verifyRecoveryToken(token: string | undefined | null): RecoveryPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expected = sign(body);
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  try {
    const parsed = JSON.parse(b64urlDecode(body)) as RecoveryPayload;
    if (!parsed || parsed.v !== 1) return null;
    if (typeof parsed.discordId !== "string" || !parsed.discordId) return null;
    if (typeof parsed.uid !== "string" || !parsed.uid) return null;
    if (typeof parsed.exp !== "number" || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function recoveryCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: RECOVERY_MAX_AGE_SECONDS,
  };
}

export async function setRecoveryCookie(token: string, response?: NextResponse): Promise<void> {
  const opts = recoveryCookieOptions();
  try {
    const cookieStore = await cookies();
    cookieStore.set(RECOVERY_COOKIE, token, opts);
  } catch {
    // ignore
  }
  if (response) {
    response.cookies.set(RECOVERY_COOKIE, token, opts);
  }
}

export async function readRecoveryCookie(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    return cookieStore.get(RECOVERY_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

export async function clearRecoveryCookie(response?: NextResponse): Promise<void> {
  const expired = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
    expires: new Date(0),
  };
  try {
    const cookieStore = await cookies();
    cookieStore.set(RECOVERY_COOKIE, "", expired);
  } catch {
    // ignore
  }
  if (response) response.cookies.set(RECOVERY_COOKIE, "", expired);
}
