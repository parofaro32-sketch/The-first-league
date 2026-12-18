import { NextResponse } from "next/server";
import { clearSession } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function POST() {
  try {
    await clearSession();
    return NextResponse.json({ ok: true });
  } catch (error) {
    logger.error("Logout error:", error);
    return NextResponse.json({ error: "Failed to log out. Please try again." }, { status: 500 });
  }
}
