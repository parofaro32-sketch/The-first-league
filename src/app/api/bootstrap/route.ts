import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { logger } from "@/lib/logger";

export async function GET() {
  try {
    await ensureBootstrapped();
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.bootstrap: initialization failed", error);
    return NextResponse.json(
      {
        ok: false,
        error: "Failed to initialize game data. Please try again.",
        detail: message,
      },
      { status: 500 }
    );
  }
}
