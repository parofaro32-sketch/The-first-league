import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/bootstrap";

export async function GET() {
  try {
    await ensureBootstrapped();
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Bootstrap error:", error);
    return NextResponse.json(
      { ok: false, error: "Failed to initialize game data. Please try again." },
      { status: 500 }
    );
  }
}
