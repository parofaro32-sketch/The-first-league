import { NextResponse } from "next/server";
import { clearSession } from "@/lib/session";
import { logger } from "@/lib/logger";
import { ensureBootstrapped } from "@/lib/bootstrap";

export async function POST() {
  try {
    await ensureBootstrapped();
    const response = NextResponse.json({ ok: true });
    await clearSession(response);
    return response;
  } catch (error) {
    logger.error("Logout error:", error);
    return NextResponse.json({ error: "Failed to log out. Please try again." }, { status: 500 });
  }
}
