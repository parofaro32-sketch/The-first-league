import { PrismaClient } from "@prisma/client";
import { generateServers, generateClubsForServer, generateSquadForClub } from "../src/lib/generators";
import { DEFAULT_FORMATION_ID, getFormation } from "../src/lib/formations";

const db = new PrismaClient();

function scoreFit(slotPosition: string, main: string, secondary: string): number {
  const slot = slotPosition.toUpperCase();
  const mainU = main.toUpperCase();
  const secU = secondary.toUpperCase();
  if (slot === "GK") return mainU === "GK" ? 1000 : -1000;
  if (mainU === "GK") return -1000;
  const fitMap: Record<string, string[]> = {
    LB: ["LB"], RB: ["RB"], CB: ["CB"],
    LWB: ["LB", "RB", "LW", "RW"], RWB: ["RB", "LB", "RW", "LW"],
    CDM: ["CDM", "CM"], CM: ["CM", "CDM", "CAM"], CAM: ["CAM", "CM", "ST"],
    LM: ["LW", "LB", "CM", "CAM", "RW"], RM: ["RW", "RB", "CM", "CAM", "LW"],
    LW: ["LW", "RW", "ST", "CAM"], RW: ["RW", "LW", "ST", "CAM"],
    ST: ["ST", "CAM", "LW", "RW"], LAM: ["CAM", "LW", "ST", "CM"], RAM: ["CAM", "RW", "ST", "CM"],
  };
  const fit = fitMap[slot] || [slot];
  if (fit[0] === mainU) return 200;
  if (fit.includes(mainU)) return 150;
  if (fit.includes(secU)) return 100;
  const defs = ["LB", "RB", "CB", "LWB", "RWB"];
  const mids = ["CDM", "CM", "CAM", "LM", "RM"];
  const atts = ["LW", "RW", "ST", "LAM", "RAM"];
  const groupOf = (p: string) => (defs.includes(p) ? "D" : mids.includes(p) ? "M" : atts.includes(p) ? "A" : "X");
  if (groupOf(slot) === groupOf(mainU)) return 40;
  return 10;
}

async function createDefaultLineup(clubId: string) {
  const existing = await db.lineup.findUnique({ where: { clubId } });
  if (existing) return;
  const players = await db.player.findMany({ where: { clubId }, orderBy: [{ sortOrder: "asc" }] });
  if (players.length < 25) return;
  const formation = getFormation(DEFAULT_FORMATION_ID);
  const used = new Set<string>();
  const starters: Array<{ playerId: string; slotIndex: number; position: string }> = [];

  for (const slot of formation.slots) {
    const candidates = players
      .filter((p) => !used.has(p.id))
      .map((p) => ({ p, fit: scoreFit(slot.position, p.mainPosition, p.secondaryPosition) }))
      .sort((a, b) => (b.fit !== a.fit ? b.fit - a.fit : b.p.ovr - a.p.ovr));
    const chosen = candidates[0]?.p;
    if (chosen) {
      used.add(chosen.id);
      starters.push({ playerId: chosen.id, slotIndex: slot.slotIndex, position: slot.position });
    }
  }

  const benchPlayers = players.filter((p) => !used.has(p.id));
  benchPlayers.sort((a, b) => {
    if (a.mainPosition === "GK" && b.mainPosition !== "GK") return -1;
    if (b.mainPosition === "GK" && a.mainPosition !== "GK") return 1;
    return b.ovr - a.ovr;
  });

  await db.lineup.create({
    data: {
      clubId,
      formation: DEFAULT_FORMATION_ID,
      slots: {
        create: [
          ...starters.map((s) => ({ playerId: s.playerId, slotType: "STARTER", slotIndex: s.slotIndex, position: s.position })),
          ...benchPlayers.map((p, idx) => ({ playerId: p.id, slotType: "BENCH", slotIndex: idx, position: p.mainPosition })),
        ],
      },
    },
  });
}

async function main() {
  const serverCount = await db.server.count();
  if (serverCount >= 30) {
    const clubCount = await db.club.count();
    const playerCount = await db.player.count();
    if (clubCount >= 300 && playerCount >= 7500) {
      console.log("Seed already present. Skipping.");
      return;
    }
  }

  const servers = generateServers();
  console.log(`Seeding ${servers.length} servers...`);

  for (let sIdx = 0; sIdx < servers.length; sIdx++) {
    const serverDef = servers[sIdx];
    const server = await db.server.upsert({
      where: { slug: serverDef.slug },
      update: { name: serverDef.name, sortOrder: serverDef.sortOrder },
      create: { name: serverDef.name, slug: serverDef.slug, sortOrder: serverDef.sortOrder },
    });

    const existingClubs = await db.club.count({ where: { serverId: server.id } });
    if (existingClubs >= 10) continue;

    const clubDefs = generateClubsForServer(serverDef.name, sIdx);
    for (let cIdx = 0; cIdx < clubDefs.length; cIdx++) {
      const c = clubDefs[cIdx];
      const existingClub = await db.club.findFirst({ where: { serverId: server.id, name: c.name } });
      const club = existingClub ?? await db.club.create({
        data: {
          serverId: server.id,
          name: c.name,
          shortName: c.shortName,
          abbreviation: c.abbreviation,
          primaryColor: c.primaryColor,
          secondaryColor: c.secondaryColor,
          accentColor: c.accentColor,
          badgeShape: c.badgeShape,
          city: c.city,
          foundedYear: c.foundedYear,
          sortOrder: c.sortOrder,
        },
      });

      const playerCount = await db.player.count({ where: { clubId: club.id } });
      if (playerCount < 25) {
        if (playerCount > 0) {
          await db.lineupSlot.deleteMany({ where: { lineup: { clubId: club.id } } });
          await db.lineup.deleteMany({ where: { clubId: club.id } });
          await db.player.deleteMany({ where: { clubId: club.id } });
        }
        const squad = generateSquadForClub(club.id, sIdx, cIdx);
        await db.player.createMany({
          data: squad.map((p) => ({
            clubId: club.id,
            firstName: p.firstName,
            lastName: p.lastName,
            age: p.age,
            nationality: p.nationality,
            ovr: p.ovr,
            mainPosition: p.mainPosition,
            secondaryPosition: p.secondaryPosition,
            pace: p.pace,
            shooting: p.shooting,
            passing: p.passing,
            dribbling: p.dribbling,
            defending: p.defending,
            physical: p.physical,
            goalkeeping: p.goalkeeping,
            sortOrder: p.sortOrder,
          })),
        });
        await createDefaultLineup(club.id);
      } else {
        const lineup = await db.lineup.findUnique({ where: { clubId: club.id } });
        if (!lineup) await createDefaultLineup(club.id);
      }
    }
    console.log(`  Server ${sIdx + 1}/30: ${serverDef.name}`);
  }

  console.log("Seed complete.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
