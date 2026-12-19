import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureBootstrapped } from "@/lib/bootstrap";
import { getCurrentUser } from "@/lib/session";
import { logger } from "@/lib/logger";
import { derivePotential } from "@/lib/transfer-market";

export async function GET(request: Request) {
  try {
    await ensureBootstrapped();
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const ownership = await db.clubOwnership.findUnique({
      where: { userId: user.id },
      include: { club: { include: { server: true } } },
    });
    if (!ownership) {
      return NextResponse.json({ error: "NO_CLUB" }, { status: 400 });
    }

    const myClub = ownership.club;
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    const position = (url.searchParams.get("position") || "").trim().toUpperCase();
    const minOvr = Number(url.searchParams.get("minOvr") || 0);
    const maxOvr = Number(url.searchParams.get("maxOvr") || 99);
    const minAge = Number(url.searchParams.get("minAge") || 0);
    const maxAge = Number(url.searchParams.get("maxAge") || 99);
    const sort = (url.searchParams.get("sort") || "ovr_desc").trim();
    const mine = url.searchParams.get("mine") === "1";

    const listings = await db.transferListing.findMany({
      where: {
        serverId: myClub.serverId,
        status: "LISTED",
        ...(mine ? { sellerClubId: myClub.id } : {}),
      },
      include: {
        player: true,
        sellerClub: { select: { id: true, name: true, abbreviation: true, primaryColor: true, secondaryColor: true, accentColor: true, badgeShape: true } },
        offers: {
          where: { status: { in: ["PENDING_SELLER", "ACCEPTED_BY_SELLER", "AWAITING_PLAYER_CONTRACT"] } },
          select: { id: true, buyerClubId: true, status: true, fee: true },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });

    let items = listings.map((l) => ({
      id: l.id,
      status: l.status,
      createdAt: l.createdAt,
      player: {
        id: l.player.id,
        name: `${l.player.firstName} ${l.player.lastName}`,
        firstName: l.player.firstName,
        lastName: l.player.lastName,
        age: l.player.age,
        nationality: l.player.nationality,
        ovr: l.player.ovr,
        potential: derivePotential(l.player),
        mainPosition: l.player.mainPosition,
        secondaryPosition: l.player.secondaryPosition,
        pace: l.player.pace,
        shooting: l.player.shooting,
        passing: l.player.passing,
        dribbling: l.player.dribbling,
        defending: l.player.defending,
        physical: l.player.physical,
        goalkeeping: l.player.goalkeeping,
      },
      sellerClub: l.sellerClub,
      isMine: l.sellerClubId === myClub.id,
      activeOfferCount: l.offers.length,
      hasActiveOfferFromMe: l.offers.some((o) => o.buyerClubId === myClub.id),
    }));

    if (q) {
      items = items.filter((it) =>
        it.player.name.toLowerCase().includes(q) ||
        it.sellerClub.name.toLowerCase().includes(q)
      );
    }
    if (position) {
      items = items.filter((it) => it.player.mainPosition === position || it.player.secondaryPosition === position);
    }
    if (!Number.isNaN(minOvr) && minOvr > 0) items = items.filter((it) => it.player.ovr >= minOvr);
    if (!Number.isNaN(maxOvr) && maxOvr < 99) items = items.filter((it) => it.player.ovr <= maxOvr);
    if (!Number.isNaN(minAge) && minAge > 0) items = items.filter((it) => it.player.age >= minAge);
    if (!Number.isNaN(maxAge) && maxAge < 99) items = items.filter((it) => it.player.age <= maxAge);

    items.sort((a, b) => {
      switch (sort) {
        case "ovr_asc": return a.player.ovr - b.player.ovr;
        case "age_asc": return a.player.age - b.player.age;
        case "age_desc": return b.player.age - a.player.age;
        case "name_asc": return a.player.name.localeCompare(b.player.name);
        case "newest": return +new Date(b.createdAt) - +new Date(a.createdAt);
        case "ovr_desc":
        default: return b.player.ovr - a.player.ovr || a.player.age - b.player.age;
      }
    });

    return NextResponse.json({
      server: { id: myClub.serverId, name: myClub.server.name },
      myClub: {
        id: myClub.id,
        name: myClub.name,
        abbreviation: myClub.abbreviation,
        budget: myClub.budget,
      },
      listings: items,
    });
  } catch (error) {
    logger.error("api.transfer_market.list: failed", error);
    return NextResponse.json({ error: "Failed to load transfer market." }, { status: 500 });
  }
}
