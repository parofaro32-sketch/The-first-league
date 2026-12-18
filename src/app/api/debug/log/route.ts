import { NextResponse } from "next/server";
import fs from "fs";
import { logger } from "@/lib/logger";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const linesParam = Number(searchParams.get("lines") || "200");
    const lines = Number.isFinite(linesParam) ? Math.min(1000, Math.max(10, linesParam)) : 200;

    const paths = logger.getLogPaths();
    let content = "";
    let source = "";

    for (const p of [paths.LOG_FILE, paths.TMP_LOG_FILE]) {
      try {
        if (fs.existsSync(p)) {
          content = fs.readFileSync(p, "utf8");
          source = p;
          if (content.trim().length > 0) break;
        }
      } catch {
        // try next
      }
    }

    if (!content) {
      return NextResponse.json({
        ok: true,
        source: null,
        message: "No log entries yet.",
        lines: [],
      });
    }

    const allLines = content.split(/\r?\n/).filter((l) => l.length > 0);
    const tail = allLines.slice(-lines);

    return NextResponse.json({
      ok: true,
      source,
      count: tail.length,
      lines: tail,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error("api.debug.log: failed to read log", error);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
