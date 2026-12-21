import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { ensureGameFeatures } from "@/lib/game-bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";

export async function GET() {
  try {
    await ensureBootstrapped();
    await ensureGameFeatures().catch(() => {});
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: true },
    });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const [kits, selection] = await Promise.all([
      db.clubKit.findMany({ where: { clubId: ownership.clubId, season: "2026/27" }, orderBy: { type: "asc" } }),
      db.clubKitSelection.findUnique({ where: { clubId_season: { clubId: ownership.clubId, season: "2026/27" } } }),
    ]);

    return NextResponse.json({
      club: {
        id: ownership.club.id,
        name: ownership.club.name,
        abbreviation: ownership.club.abbreviation,
        primaryColor: ownership.club.primaryColor,
        secondaryColor: ownership.club.secondaryColor,
        accentColor: ownership.club.accentColor,
        badgeShape: ownership.club.badgeShape,
      },
      season: "2026/27",
      activeType: selection?.activeType || "HOME",
      kits: kits.map((k) => ({
        id: k.id,
        type: k.type,
        name: k.name,
        style: k.style,
        pattern: k.pattern,
        collar: k.collar,
        sleeveTrim: k.sleeveTrim,
        primaryColor: k.primaryColor,
        secondaryColor: k.secondaryColor,
        accentColor: k.accentColor,
        shortsColor: k.shortsColor,
        socksColor: k.socksColor,
        numberColor: k.numberColor,
        badgePosition: k.badgePosition,
      })),
    });
  } catch (error) {
    logger.error("api.kits.get: failed", error);
    return NextResponse.json({ error: "Failed to load kits." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureBootstrapped();
    await ensureGameFeatures().catch(() => {});
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({ where: { userId: user.id }, select: { clubId: true } });
    if (!ownership) return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });

    const body = await request.json().catch(() => ({} as any));
    const type = String(body?.activeType || "").toUpperCase();
    if (!["HOME", "AWAY", "THIRD"].includes(type)) {
      return NextResponse.json({ error: "Invalid kit type." }, { status: 400 });
    }

    const kit = await db.clubKit.findUnique({
      where: { clubId_season_type: { clubId: ownership.clubId, season: "2026/27", type } },
      select: { id: true },
    });
    if (!kit) return NextResponse.json({ error: "Kit not found." }, { status: 404 });

    await db.clubKitSelection.upsert({
      where: { clubId_season: { clubId: ownership.clubId, season: "2026/27" } },
      update: { activeType: type },
      create: { clubId: ownership.clubId, season: "2026/27", activeType: type },
    });

    return NextResponse.json({ ok: true, activeType: type });
  } catch (error) {
    logger.error("api.kits.post: failed", error);
    return NextResponse.json({ error: "Failed to save kit selection." }, { status: 500 });
  }
}
