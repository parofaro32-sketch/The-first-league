import { NextResponse } from "next/server";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { processDueScoutingJobs } from "@/lib/free-agents";

export async function GET(request: Request) {
  // Optional secret protection for cron.
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  await ensureBootstrapped();
  const completed = await processDueScoutingJobs(50);
  return NextResponse.json({ ok: true, completed });
}
