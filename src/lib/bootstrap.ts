import crypto from "crypto";
import { db, getDatabaseUrl } from "./db";
import { generateServers, generateClubsForServer, generateSquadForClub, generateFreeAgentsForServer } from "./generators";
import { DEFAULT_FORMATION_ID, getFormation } from "./formations";
import { logger } from "./logger";
import { getSqliteInitStatements } from "./sqlite-schema";
import { ensureGameFeatures, ensurePlayerProfiles, ensureFreeAgentProfiles } from "./game-bootstrap";

let bootstrapPromise: Promise<void> | null = null;
let schemaInitPromise: Promise<void> | null = null;

function isSqliteUrl(url: string): boolean {
  return url.startsWith("file:");
}

function newId(stableKey?: string): string {
  if (stableKey) {
    // Deterministic ID for bootstrap/seed entities so no-DB fallback resets recreate the same world.
    return "pd_" + crypto.createHash("sha256").update("pitchdominion:v1:" + stableKey).digest("hex").slice(0, 24);
  }
  return crypto.randomUUID();
}

async function ensureSqliteSchema(): Promise<void> {
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      const url = getDatabaseUrl();
      if (!isSqliteUrl(url)) {
        return;
      }
      logger.info("bootstrap.ensureSqliteSchema: checking sqlite schema", { url });
      const statements = getSqliteInitStatements();
      for (const statement of statements) {
        try {
          await db.$executeRawUnsafe(statement);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          // Ignore duplicate-column errors from additive ALTER TABLE migrations.
          if (/duplicate column name|already exists/i.test(msg)) {
            continue;
          }
          throw err;
        }
      }
      logger.info("bootstrap.ensureSqliteSchema: sqlite schema ready", {
        statements: statements.length,
      });
    })().catch((err) => {
      schemaInitPromise = null;
      logger.error("bootstrap.ensureSqliteSchema: failed", err);
      throw err;
    });
  }
  return schemaInitPromise;
}

export async function ensureSchemaReady(): Promise<void> {
  await ensureSqliteSchema();
}

export async function ensureBootstrapped(force = false): Promise<void> {
  if (force) bootstrapPromise = null;
  if (!bootstrapPromise) {
    bootstrapPromise = doBootstrap().catch((err) => {
      // Allow retry on next call if bootstrap failed (e.g. DB not ready yet).
      bootstrapPromise = null;
      logger.error("bootstrap.ensureBootstrapped: failed", err);
      throw err;
    });
  }
  return bootstrapPromise;
}

async function ensureClubBudgets(): Promise<void> {
  // Assign starting budget only once per club. Never overwrite an existing balance
  // or erase previous financial transactions.
  const unassigned = await db.club.findMany({
    where: { initialBudgetAssigned: false },
    select: { id: true, name: true, budget: true },
  });
  if (unassigned.length === 0) return;

  logger.info("bootstrap.ensureClubBudgets: assigning starting budgets", { count: unassigned.length });
  for (const club of unassigned) {
    const existingTx = await db.financialTransaction.findFirst({
      where: { clubId: club.id, type: "STARTING_BUDGET" },
      select: { id: true },
    });
    await db.$transaction(async (tx) => {
      await tx.club.update({
        where: { id: club.id },
        data: {
          budget: 100000000,
          initialBudgetAssigned: true,
        },
      });
      if (!existingTx) {
        await tx.financialTransaction.create({
          data: {
            id: newId(),
            clubId: club.id,
            amount: 100000000,
            balanceAfter: 100000000,
            type: "STARTING_BUDGET",
            description: "Initial club transfer budget",
          },
        });
      }
    });
  }
}

async function doBootstrap(): Promise<void> {
  logger.info("bootstrap: start", { databaseUrl: getDatabaseUrl(), vercel: !!process.env.VERCEL });

  await ensureSqliteSchema();

  const existing = await db.server.count();
  if (existing >= 30) {
    // Ensure no missing clubs/players in case of partial previous seed.
    const [clubCount, playerCount, freeAgentCount] = await Promise.all([
      db.club.count(),
      db.player.count(),
      db.freeAgent.count(),
    ]);
    logger.info("bootstrap: existing data found", { servers: existing, clubs: clubCount, players: playerCount, freeAgents: freeAgentCount });

    if (clubCount >= 300 && playerCount >= 7500) {
      // Core data is healthy. Return fast; do additive work in background.
      try {
        await ensureClubBudgets();
      } catch (err) {
        logger.warn("bootstrap: ensureClubBudgets failed (non-fatal)", err);
      }
      if (freeAgentCount < 1500) {
        void ensureFreeAgents().catch((err) => logger.warn("bootstrap: ensureFreeAgents failed (non-fatal)", err));
      }
      // Game features (kits/league/youth camp) are ensured by their own APIs too.
      void ensureGameFeatures().catch((err) => logger.warn("bootstrap: ensureGameFeatures failed (non-fatal)", err));
      return;
    }
    // If partially seeded, fall through to repair missing pieces only.
  }

  const servers = generateServers();
  logger.info("bootstrap: seeding servers", { count: servers.length });

  for (let sIdx = 0; sIdx < servers.length; sIdx++) {
    const serverDef = servers[sIdx];
    const server = await db.server.upsert({
      where: { slug: serverDef.slug },
      update: { name: serverDef.name, sortOrder: serverDef.sortOrder },
      create: {
        id: newId("server:" + serverDef.slug),
        name: serverDef.name,
        slug: serverDef.slug,
        sortOrder: serverDef.sortOrder,
      },
    });

    const existingClubs = await db.club.count({ where: { serverId: server.id } });
    if (existingClubs >= 10) continue;

    const clubDefs = generateClubsForServer(serverDef.name, sIdx);

    // Create missing clubs.
    const clubsToCreate: Array<{
      id: string;
      serverId: string;
      name: string;
      shortName: string;
      abbreviation: string;
      primaryColor: string;
      secondaryColor: string;
      accentColor: string;
      badgeShape: string;
      city: string;
      foundedYear: number;
      sortOrder: number;
    }> = [];

    for (let cIdx = 0; cIdx < clubDefs.length; cIdx++) {
      const c = clubDefs[cIdx];
      const existingClub = await db.club.findFirst({
        where: { serverId: server.id, name: c.name },
        select: { id: true },
      });
      if (existingClub) {
        clubsToCreate.push({
          id: existingClub.id,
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
        });
        continue;
      }
      clubsToCreate.push({
        id: newId("club:" + server.id + ":" + c.name),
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
      });
    }

    // Insert clubs that don't exist yet
    for (const clubRow of clubsToCreate) {
      await db.club.upsert({
        where: { serverId_name: { serverId: clubRow.serverId, name: clubRow.name } },
        update: {},
        create: clubRow,
      });
    }

    const clubs = await db.club.findMany({
      where: { serverId: server.id },
      orderBy: { sortOrder: "asc" },
      select: { id: true, sortOrder: true },
    });

    for (const club of clubs) {
      const playerCount = await db.player.count({ where: { clubId: club.id } });
      if (playerCount < 25) {
        if (playerCount > 0) {
          await db.lineupSlot.deleteMany({ where: { lineup: { clubId: club.id } } });
          await db.lineup.deleteMany({ where: { clubId: club.id } });
          await db.player.deleteMany({ where: { clubId: club.id } });
        }

        const squad = generateSquadForClub(club.id, sIdx, Math.max(0, club.sortOrder - 1));
        const playerRows = squad.map((p) => ({
          id: newId("player:" + club.id + ":" + p.sortOrder + ":" + p.firstName + ":" + p.lastName),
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
          ambition: p.personality.ambition,
          loyalty: p.personality.loyalty,
          professionalism: p.personality.professionalism,
          wageDemand: p.personality.wageDemand,
          playingTimeDemand: p.personality.playingTimeDemand,
          developmentFocus: p.personality.developmentFocus,
          competitiveDrive: p.personality.competitiveDrive,
          roleAmbition: p.personality.roleAmbition,
          contractSecurity: p.personality.contractSecurity,
          riskTolerance: p.personality.riskTolerance,
          signingBonusValue: p.personality.signingBonusValue,
          negotiationPatience: p.personality.negotiationPatience,
          playstyles: JSON.stringify(p.playstyles),
        }));

        await db.player.createMany({ data: playerRows });
        await createDefaultLineup(club.id);
      } else {
        const lineup = await db.lineup.findUnique({ where: { clubId: club.id }, select: { id: true } });
        if (!lineup) {
          await createDefaultLineup(club.id);
        }
      }
    }
  }

  try { await ensureFreeAgents(); } catch (err) { logger.warn("bootstrap: ensureFreeAgents failed (non-fatal)", err); }
  try { await ensureClubBudgets(); } catch (err) { logger.warn("bootstrap: ensureClubBudgets failed (non-fatal)", err); }
  try { await ensureGameFeatures(); } catch (err) { logger.warn("bootstrap: ensureGameFeatures failed (non-fatal)", err); }
  logger.info("bootstrap: complete");
}



async function ensureFreeAgents(): Promise<void> {
  const servers = await db.server.findMany({
    select: { id: true, name: true, sortOrder: true },
    orderBy: { sortOrder: "asc" },
  });

  for (let i = 0; i < servers.length; i++) {
    const server = servers[i];
    const existingCount = await db.freeAgent.count({ where: { serverId: server.id } });
    if (existingCount >= 50) continue;

    // If there are some but fewer than 50 (partial previous run), top up to 50.
    // Do NOT delete existing ones (they may have been scouted/signed).
    const toCreate = 50 - existingCount;
    const generated = generateFreeAgentsForServer(server.name, Math.max(0, server.sortOrder - 1));
    // Pick agents that don't collide by identity within this server.
    const existing = await db.freeAgent.findMany({
      where: { serverId: server.id },
      select: { firstName: true, lastName: true, age: true, mainPosition: true },
    });
    const existingKeys = new Set(existing.map((p) => `${p.firstName}|${p.lastName}|${p.age}|${p.mainPosition}`));

    const rows: Array<any> = [];

    for (const g of generated) {
      if (rows.length >= toCreate) break;
      const key = `${g.firstName}|${g.lastName}|${g.age}|${g.mainPosition}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      rows.push({
        id: newId("fa:" + server.id + ":" + g.firstName + ":" + g.lastName + ":" + g.age + ":" + g.mainPosition),
        serverId: server.id,
        firstName: g.firstName,
        lastName: g.lastName,
        age: g.age,
        nationality: g.nationality,
        ovr: g.ovr,
        potential: g.potential,
        mainPosition: g.mainPosition,
        secondaryPosition: g.secondaryPosition,
        pace: g.pace,
        shooting: g.shooting,
        passing: g.passing,
        dribbling: g.dribbling,
        defending: g.defending,
        physical: g.physical,
        goalkeeping: g.goalkeeping,
        ambition: g.personality.ambition,
        loyalty: g.personality.loyalty,
        professionalism: g.personality.professionalism,
        wageDemand: g.personality.wageDemand,
        playingTimeDemand: g.personality.playingTimeDemand,
        developmentFocus: g.personality.developmentFocus,
        competitiveDrive: g.personality.competitiveDrive,
        roleAmbition: g.personality.roleAmbition,
        contractSecurity: g.personality.contractSecurity,
        riskTolerance: g.personality.riskTolerance,
        signingBonusValue: g.personality.signingBonusValue,
        negotiationPatience: g.personality.negotiationPatience,
        playstyles: JSON.stringify(g.playstyles),
        status: "AVAILABLE",
      });
    }

    // If we still need more (name collisions), generate extra with an offset.
    let extraAttempt = 0;
    while (rows.length < toCreate && extraAttempt < 10) {
      extraAttempt++;
      const more = generateFreeAgentsForServer(server.name + "-x" + extraAttempt, Math.max(0, server.sortOrder - 1) + extraAttempt * 100);
      for (const g of more) {
        if (rows.length >= toCreate) break;
        const key = `${g.firstName}|${g.lastName}|${g.age}|${g.mainPosition}|${extraAttempt}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        rows.push({
          id: newId("fa:" + server.id + ":extra:" + extraAttempt + ":" + g.firstName + ":" + g.lastName + ":" + g.age + ":" + g.mainPosition),
          serverId: server.id,
          firstName: g.firstName,
          lastName: g.lastName,
          age: g.age,
          nationality: g.nationality,
          ovr: g.ovr,
          potential: g.potential,
          mainPosition: g.mainPosition,
          secondaryPosition: g.secondaryPosition,
          pace: g.pace,
          shooting: g.shooting,
          passing: g.passing,
          dribbling: g.dribbling,
          defending: g.defending,
          physical: g.physical,
          goalkeeping: g.goalkeeping,
          status: "AVAILABLE",
        });
      }
    }

    if (rows.length > 0) {
      await db.freeAgent.createMany({ data: rows });
      logger.info("bootstrap.ensureFreeAgents: created free agents", { server: server.name, created: rows.length });
    }
  }
}
export async function createDefaultLineup(clubId: string): Promise<void> {
  const existing = await db.lineup.findUnique({ where: { clubId }, select: { id: true } });
  if (existing) return;

  const players = await db.player.findMany({
    where: { clubId },
    orderBy: [{ sortOrder: "asc" }],
  });
  if (players.length < 25) return;

  const formation = getFormation(DEFAULT_FORMATION_ID);
  const used = new Set<string>();

  const starters: Array<{ playerId: string; slotIndex: number; position: string }> = [];

  // Assign best-fitting players for each slot.
  for (const slot of formation.slots) {
    const candidates = players
      .filter((p) => !used.has(p.id))
      .map((p) => {
        const fit = scoreFit(slot.position, p.mainPosition, p.secondaryPosition);
        return { p, fit };
      })
      .sort((a, b) => {
        if (b.fit !== a.fit) return b.fit - a.fit;
        return b.p.ovr - a.p.ovr;
      });

    const chosen = candidates[0]?.p;
    if (chosen) {
      used.add(chosen.id);
      starters.push({ playerId: chosen.id, slotIndex: slot.slotIndex, position: slot.position });
    }
  }

  // Fallback: fill any missing starter slots with remaining best players.
  if (starters.length < 11) {
    const remaining = players.filter((p) => !used.has(p.id)).sort((a, b) => b.ovr - a.ovr);
    for (const p of remaining) {
      if (starters.length >= 11) break;
      const missingIndex = formation.slots.find((s) => !starters.some((st) => st.slotIndex === s.slotIndex));
      if (!missingIndex) break;
      used.add(p.id);
      starters.push({ playerId: p.id, slotIndex: missingIndex.slotIndex, position: missingIndex.position });
    }
  }

  const benchPlayers = players.filter((p) => !used.has(p.id));
  // Order bench: GK first among bench if any, then by OVR desc
  benchPlayers.sort((a, b) => {
    if (a.mainPosition === "GK" && b.mainPosition !== "GK") return -1;
    if (b.mainPosition === "GK" && a.mainPosition !== "GK") return 1;
    return b.ovr - a.ovr;
  });

  await db.lineup.create({
    data: {
      id: newId("lineup:" + clubId),
      clubId,
      formation: DEFAULT_FORMATION_ID,
      slots: {
        create: [
          ...starters.map((s) => ({
            id: newId("ls:" + clubId + ":STARTER:" + s.slotIndex + ":" + s.playerId),
            playerId: s.playerId,
            slotType: "STARTER",
            slotIndex: s.slotIndex,
            position: s.position,
          })),
          ...benchPlayers.map((p, idx) => ({
            id: newId("ls:" + clubId + ":BENCH:" + idx + ":" + p.id),
            playerId: p.id,
            slotType: "BENCH",
            slotIndex: idx,
            position: p.mainPosition,
          })),
        ],
      },
    },
  });
}

function scoreFit(slotPosition: string, main: string, secondary: string): number {
  const slot = slotPosition.toUpperCase();
  const mainU = main.toUpperCase();
  const secU = secondary.toUpperCase();

  if (slot === "GK") return mainU === "GK" ? 1000 : -1000;
  if (mainU === "GK") return -1000;

  const fitMap: Record<string, string[]> = {
    LB: ["LB"],
    RB: ["RB"],
    CB: ["CB"],
    LWB: ["LB", "RB", "LW", "RW"],
    RWB: ["RB", "LB", "RW", "LW"],
    CDM: ["CDM", "CM"],
    CM: ["CM", "CDM", "CAM"],
    CAM: ["CAM", "CM", "ST"],
    LM: ["LW", "LB", "CM", "CAM", "RW"],
    RM: ["RW", "RB", "CM", "CAM", "LW"],
    LW: ["LW", "RW", "ST", "CAM"],
    RW: ["RW", "LW", "ST", "CAM"],
    ST: ["ST", "CAM", "LW", "RW"],
    LAM: ["CAM", "LW", "ST", "CM"],
    RAM: ["CAM", "RW", "ST", "CM"],
  };

  const fit = fitMap[slot] || [slot];
  if (fit[0] === mainU) return 200;
  if (fit.includes(mainU)) return 150;
  if (fit.includes(secU)) return 100;
  // same general band
  const defs = ["LB", "RB", "CB", "LWB", "RWB"];
  const mids = ["CDM", "CM", "CAM", "LM", "RM"];
  const atts = ["LW", "RW", "ST", "LAM", "RAM"];
  const groupOf = (p: string) => (defs.includes(p) ? "D" : mids.includes(p) ? "M" : atts.includes(p) ? "A" : "X");
  if (groupOf(slot) === groupOf(mainU)) return 40;
  return 10;
}
