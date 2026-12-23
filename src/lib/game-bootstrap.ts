import crypto from 'crypto';
import { db } from './db';
import { logger } from './logger';
import { ensureLeagueFixtures } from './league';
import { generatePlaystylesForPlayer } from './playstyles';
import { generatePersonality } from './player-personality';

function newId(stableKey?: string): string {
  if (stableKey) {
    return "pd_" + crypto.createHash("sha256").update("pitchdominion:v1:" + stableKey).digest("hex").slice(0, 24);
  }
  return crypto.randomUUID();
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) { h ^= input.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick<T>(rng: () => number, arr: T[]): T { return arr[Math.floor(rng() * arr.length)]; }
function int(rng: () => number, min: number, max: number) { return Math.floor(rng() * (max - min + 1)) + min; }

const KIT_PALETTES = [
  ['#0f1f3d','#f4f4f4','#d4a54a'], ['#7a1e2c','#f2e7d5','#d4a54a'], ['#0e5a3a','#f4f1e8','#d9c06a'],
  ['#111111','#f0d35b','#f0d35b'], ['#1d4e89','#f7f7f2','#f28f3b'], ['#4a1f6b','#f4eef8','#d6b25e'],
  ['#0b6e69','#f2fbfa','#f2c57c'], ['#8b2e1a','#f6eBDD','#f2c14e'], ['#2b3a67','#f6f7fb','#e76f51'],
  ['#6b1f3a','#faf1f4','#e8c872'], ['#1b5e4b','#f1f8f5','#e4b363'], ['#274060','#eff3f8','#f4b860'],
  ['#5a3a22','#f8f2ea','#d9a441'], ['#145c74','#f0f8fa','#f0c987'], ['#7a2e4a','#f9f2f5','#e7c27a'],
  ['#2e5c3a','#f4f8f2','#d8c36a'], ['#3a3f7a','#f3f4fa','#f2b880'], ['#183b2b','#f2f6f3','#c6a85a'],
  ['#5c1a1a','#f7f1e8','#d9b06a'], ['#1a3a5c','#eef4fb','#f0c46c'],
];
const PATTERNS = ['solid','hoops','stripes','sash','half','gradient','quarters','pinstripes'];
const COLLARS = ['crew','vneck','polo','mandarin'];
const SLEEVE_TRIMS = ['solid','cuff','striped','contrast'];

function normalizeHex(hex: string): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
  return m ? `#${m[1].toLowerCase()}` : '#888888';
}

function makeKitDesign(seedKey: string, type: 'HOME'|'AWAY'|'THIRD', club: { name: string; primaryColor: string; secondaryColor: string; accentColor: string }) {
  const rng = mulberry32(hashSeed(seedKey));
  const base = [normalizeHex(club.primaryColor), normalizeHex(club.secondaryColor), normalizeHex(club.accentColor)];
  const alt = KIT_PALETTES[int(rng, 0, KIT_PALETTES.length - 1)].map(normalizeHex);

  let primary = base[0], secondary = base[1], accent = base[2];
  if (type === 'AWAY') { primary = base[1]; secondary = base[0]; accent = base[2]; }
  if (type === 'THIRD') { primary = alt[0]; secondary = alt[1]; accent = alt[2]; }
  // Ensure not identical to home/each other by nudging
  const pattern = pick(rng, PATTERNS);
  const collar = pick(rng, COLLARS);
  const sleeveTrim = pick(rng, SLEEVE_TRIMS);
  const shortsColor = type === 'HOME' ? (rng() > 0.5 ? base[0] : base[1]) : (type === 'AWAY' ? (rng() > 0.5 ? base[0] : '#f2f2f2') : alt[1]);
  const socksColor = type === 'THIRD' ? alt[0] : primary;
  const numberColor = (primary.toLowerCase() === '#111111' || primary.toLowerCase() === '#0f1f3d' || primary.toLowerCase() === '#1a3a5c') ? '#f5f5f5' : (type === 'HOME' ? secondary : accent);
  const name = type === 'HOME' ? `${club.name} Home` : type === 'AWAY' ? `${club.name} Away` : `${club.name} Third`;
  const style = `${type.toLowerCase()}-${pattern}`;
  return {
    type, name, style, pattern, collar, sleeveTrim,
    primaryColor: primary, secondaryColor: secondary, accentColor: accent,
    shortsColor: normalizeHex(shortsColor), socksColor: normalizeHex(socksColor), numberColor: normalizeHex(numberColor),
    badgePosition: 'left_chest',
  };
}

let playerProfilesDone = false;
export async function ensurePlayerProfiles(): Promise<void> {
  if (playerProfilesDone) return;
  // Backfill players that still have default personality (all 50s) - indicates pre-feature rows.
  // Small bounded batch; uses transactions to stay fast on remote Postgres (Neon/Vercel).
  const batchSize = 50;
  const maxPerInvocation = 100;
  let total = 0;
  while (total < maxPerInvocation) {
    const players: any[] = await db.player.findMany({
      where: {
        ambition: 50, loyalty: 50, professionalism: 50, wageDemand: 50, playingTimeDemand: 50,
        developmentFocus: 50, competitiveDrive: 50, roleAmbition: 50, contractSecurity: 50,
        riskTolerance: 50, signingBonusValue: 50, negotiationPatience: 50,
      },
      take: batchSize,
      orderBy: { id: 'asc' },
      select: {
        id: true, age: true, ovr: true, mainPosition: true,
        pace: true, shooting: true, passing: true, dribbling: true, defending: true, physical: true, goalkeeping: true,
        playstyles: true,
      },
    });
    if (players.length === 0) { playerProfilesDone = true; break; }

    const updates = players.map((p) => {
      const potential = Math.max(p.ovr, Math.min(99, Math.round(p.ovr + Math.max(0, 27 - p.age) * 1.2 + (p.ovr >= 85 ? 3 : p.ovr >= 78 ? 2 : p.ovr >= 72 ? 1 : 0))));
      const personality = generatePersonality(p.id, { ovr: p.ovr, age: p.age, potential, position: p.mainPosition });
      const playstyles = (p.playstyles && p.playstyles !== '[]') ? p.playstyles : JSON.stringify(generatePlaystylesForPlayer({
        id: p.id, mainPosition: p.mainPosition, ovr: p.ovr, age: p.age,
        pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling, defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
      }, p.id));
      return db.player.update({ where: { id: p.id }, data: { ...personality, playstyles } });
    });
    await db.$transaction(updates);

    total += players.length;
    if (players.length < batchSize) break;
  }
  if (total > 0) logger.info('bootstrap: backfilled player profiles batch', { total, cappedAt: maxPerInvocation });
  if (total < maxPerInvocation) playerProfilesDone = true;
}

let freeAgentProfilesDone = false;
export async function ensureFreeAgentProfiles(): Promise<void> {
  if (freeAgentProfilesDone) return;
  const batchSize = 50;
  const maxPerInvocation = 100;
  let total = 0;
  while (total < maxPerInvocation) {
    const agents: any[] = await db.freeAgent.findMany({
      where: {
        ambition: 50, loyalty: 50, professionalism: 50, wageDemand: 50, playingTimeDemand: 50,
        developmentFocus: 50, competitiveDrive: 50, roleAmbition: 50, contractSecurity: 50,
        riskTolerance: 50, signingBonusValue: 50, negotiationPatience: 50,
      },
      take: batchSize,
      orderBy: { id: 'asc' },
      select: {
        id: true, age: true, ovr: true, potential: true, mainPosition: true,
        pace: true, shooting: true, passing: true, dribbling: true, defending: true, physical: true, goalkeeping: true,
        playstyles: true,
      },
    });
    if (agents.length === 0) { freeAgentProfilesDone = true; break; }
    const updates = agents.map((p) => {
      const potential = p.potential ?? Math.max(p.ovr, Math.min(99, Math.round(p.ovr + Math.max(0, 27 - p.age) * 1.2)));
      const personality = generatePersonality(p.id, { ovr: p.ovr, age: p.age, potential, position: p.mainPosition });
      const playstyles = (p.playstyles && p.playstyles !== '[]') ? p.playstyles : JSON.stringify(generatePlaystylesForPlayer({
        id: p.id, mainPosition: p.mainPosition, ovr: p.ovr, age: p.age,
        pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling, defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
      }, p.id));
      return db.freeAgent.update({ where: { id: p.id }, data: { ...personality, playstyles } });
    });
    await db.$transaction(updates);
    total += agents.length;
    if (agents.length < batchSize) break;
  }
  if (total > 0) logger.info('bootstrap: backfilled free agent profiles batch', { total, cappedAt: maxPerInvocation });
  if (total < maxPerInvocation) freeAgentProfilesDone = true;
}

export async function ensureClubKits(): Promise<void> {
  const [kitCount, selectionCount, clubCount] = await Promise.all([
    db.clubKit.count({ where: { season: '2026/27' } }),
    db.clubKitSelection.count({ where: { season: '2026/27' } }),
    db.club.count(),
  ]);
  if (clubCount === 0) return;
  if (kitCount >= clubCount * 3 && selectionCount >= clubCount) return;

  const clubs = await db.club.findMany({
    select: { id: true, name: true, primaryColor: true, secondaryColor: true, accentColor: true },
    orderBy: { id: 'asc' },
  });

  const existingKits = await db.clubKit.findMany({
    where: { season: '2026/27' },
    select: { clubId: true, type: true },
  });
  const existingKitKeys = new Set(existingKits.map((k) => `${k.clubId}:${k.type}`));

  const existingSelections = await db.clubKitSelection.findMany({
    where: { season: '2026/27' },
    select: { clubId: true },
  });
  const existingSelectionClubIds = new Set(existingSelections.map((s) => s.clubId));

  const kitRows: any[] = [];
  const selectionRows: any[] = [];

  for (const club of clubs) {
    for (const type of ['HOME', 'AWAY', 'THIRD'] as const) {
      const key = `${club.id}:${type}`;
      if (existingKitKeys.has(key)) continue;
      const design = makeKitDesign(`${club.id}-${type}`, type, club);
      kitRows.push({
        id: newId(),
        clubId: club.id,
        season: '2026/27',
        type,
        name: design.name,
        style: design.style,
        pattern: design.pattern,
        collar: design.collar,
        sleeveTrim: design.sleeveTrim,
        primaryColor: design.primaryColor,
        secondaryColor: design.secondaryColor,
        accentColor: design.accentColor,
        shortsColor: design.shortsColor,
        socksColor: design.socksColor,
        numberColor: design.numberColor,
        badgePosition: design.badgePosition,
      });
    }
    if (!existingSelectionClubIds.has(club.id)) {
      selectionRows.push({ id: newId(), clubId: club.id, season: '2026/27', activeType: 'HOME' });
    }
  }

  for (let i = 0; i < kitRows.length; i += 200) {
    await db.clubKit.createMany({ data: kitRows.slice(i, i + 200) });
  }
  for (let i = 0; i < selectionRows.length; i += 200) {
    await db.clubKitSelection.createMany({ data: selectionRows.slice(i, i + 200) });
  }

  if (kitRows.length > 0 || selectionRows.length > 0) {
    logger.info('bootstrap: ensured club kits', { clubs: clubs.length, createdKits: kitRows.length, createdSelections: selectionRows.length });
  }
}

export async function ensureLeagueSeasons(): Promise<void> {
  const servers = await db.server.findMany({
    select: { id: true, name: true, clubs: { select: { id: true, sortOrder: true }, orderBy: { sortOrder: 'asc' } } },
    orderBy: { sortOrder: 'asc' },
  });
  if (servers.length === 0) return;

  // Fast path: if every server has a current season, all standings, and fixtures, skip.
  const seasonCount = await db.leagueSeason.count({ where: { isCurrent: true } });
  const standingCount = await db.leagueStanding.count();
  const matchCount = await db.leagueMatch.count();
  const totalClubs = servers.reduce((n, s) => n + s.clubs.length, 0);
  const expectedMatches = servers.reduce((n, s) => {
    const c = s.clubs.length;
    // single round-robin n*(n-1)/2, double round-robin n*(n-1); we use double
    return n + (c > 1 ? c * (c - 1) : 0);
  }, 0);
  if (seasonCount >= servers.length && standingCount >= totalClubs && matchCount >= expectedMatches) {
    return;
  }

  for (const server of servers) {
    let season = await db.leagueSeason.findFirst({ where: { serverId: server.id, isCurrent: true } });
    if (!season) {
      season = await db.leagueSeason.create({
        data: {
          id: newId(),
          serverId: server.id,
          name: 'Season 1',
          status: 'PRESEASON',
          isCurrent: true,
        },
      });
    }

    const existingStandings = await db.leagueStanding.findMany({
      where: { seasonId: season.id },
      select: { clubId: true },
    });
    const existingClubIds = new Set(existingStandings.map((r) => r.clubId));
    const missing = server.clubs.filter((c) => !existingClubIds.has(c.id));
    if (missing.length > 0) {
      await db.leagueStanding.createMany({
        data: missing.map((club) => ({
          id: newId(),
          seasonId: season!.id,
          clubId: club.id,
          played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDifference: 0, points: 0,
        })),
      });
    }

    await ensureLeagueFixtures(season.id);
  }
  logger.info('bootstrap: ensured league seasons', { servers: servers.length });
}

const YOUTH_FIRST = ['Leo','Milan','Noah','Oscar','Hugo','Finn','Aron','Luca','Ezra','Nico','Iker','Rayan','Sami','Timo','Jude','Enzo','Kian','Mateo','Owen','Yanis','Amir','Ivan','Dani','Pavel','Soren','Bram','Elias','Rui','Marco','Ari','Kenji','Harun','Omar','Liam','Theo','Nils','Viktor','Rafa','Joel','Musa'];
const YOUTH_LAST = ['Sato','Novak','Mendes','Keller','Rossi','Silva','Berg','Lind','Moreau','Costa','Varga','Petrov','Haddad','Nielsen','Bauer','Marin','Ilic','Khan','Dubois','Santos','Weber','Stein','Ramos','Okafor','Jensen','Cerny','Moro','Diallo','Popov','Arslan','Tanaka','Fischer','Ortiz','Lopes','Kowalski','Demir','Meyer','Kovac','Sousa','Navarro'];
const YOUTH_NATIONS = ['England','Spain','France','Germany','Italy','Portugal','Netherlands','Belgium','Sweden','Norway','Denmark','Croatia','Serbia','Poland','Czechia','Turkey','Morocco','Senegal','Nigeria','Brazil','Argentina','Japan','USA','Mexico','Colombia'];

function youthOvrForAge(rng: () => number, age: number): number {
  // Youth prospects: mostly solid prospects, a few standout gems. Not ready-made superstars.
  const baseMin = age <= 15 ? 56 : age === 16 ? 58 : age === 17 ? 60 : age === 18 ? 62 : 64;
  const baseMax = age <= 15 ? 66 : age === 16 ? 68 : age === 17 ? 71 : age === 18 ? 74 : 76;
  let ovr = int(rng, baseMin, baseMax);
  // rare gem (small chance)
  const roll = rng();
  if (roll > 0.965) ovr += int(rng, 3, 5);
  else if (roll > 0.90) ovr += int(rng, 1, 3);
  return Math.max(55, Math.min(80, ovr));
}

export async function ensureYouthCamp(): Promise<void> {
  let season = await db.youthCampSeason.findFirst({ where: { status: 'UPCOMING' }, orderBy: { createdAt: 'desc' } });
  if (!season) {
    season = await db.youthCampSeason.create({
      data: {
        id: newId(),
        name: 'Youth Camp Season 1',
        status: 'UPCOMING',
        biddingPointsDefault: 60, // single authoritative value; visible in UI
      },
    });
  }
  const existingPlayers = await db.youthCampPlayer.findMany({
    where: { seasonId: season.id },
    select: { id: true, ovr: true, potential: true, age: true, mainPosition: true, pace: true, shooting: true, passing: true, dribbling: true, defending: true, physical: true, goalkeeping: true },
  });
  if (existingPlayers.length > 0) {
    // One-time safety rebalance for previously overpowered youth camp generation (73-90).
    // Only applies to the UPCOMING season and only when the pool is clearly in the old OP range.
    const avgOvr = existingPlayers.reduce((s, p) => s + p.ovr, 0) / existingPlayers.length;
    const maxOvr = existingPlayers.reduce((m, p) => Math.max(m, p.ovr), 0);
    if (season.status === 'UPCOMING' && (avgOvr >= 78 || maxOvr >= 87)) {
      const rng = mulberry32(hashSeed(`youth-camp-rebalance-${season.id}-v2`));
      const updates = existingPlayers.map((p) => {
        const target = youthOvrForAge(rng, p.age);
        // Blend toward target but keep relative identity a bit; hard-cap at 80.
        const newOvr = Math.max(55, Math.min(80, Math.round((p.ovr * 0.25) + (target * 0.75))));
        const newPotential = Math.max(newOvr + 4, Math.min(90, Math.round((p.potential * 0.35) + ((newOvr + int(rng, 6, 14)) * 0.65))));
        const delta = newOvr - p.ovr;
        const clampAttr = (v: number) => Math.max(20, Math.min(92, v));
        const gk = (p.mainPosition || '').toUpperCase() === 'GK';
        return {
          id: p.id,
          ovr: newOvr,
          potential: newPotential,
          pace: clampAttr(p.pace + (gk ? Math.round(delta * 0.2) : Math.round(delta * 0.7))),
          shooting: clampAttr(p.shooting + (gk ? Math.round(delta * 0.1) : Math.round(delta * 0.8))),
          passing: clampAttr(p.passing + Math.round(delta * 0.7)),
          dribbling: clampAttr(p.dribbling + (gk ? Math.round(delta * 0.1) : Math.round(delta * 0.7))),
          defending: clampAttr(p.defending + Math.round(delta * 0.6)),
          physical: clampAttr(p.physical + Math.round(delta * 0.6)),
          goalkeeping: gk ? clampAttr(p.goalkeeping + Math.round(delta * 0.9)) : Math.max(5, Math.min(25, p.goalkeeping)),
        };
      });
      for (let i = 0; i < updates.length; i += 25) {
        const chunk = updates.slice(i, i + 25);
        await db.$transaction(chunk.map((u) => db.youthCampPlayer.update({
          where: { id: u.id },
          data: { ovr: u.ovr, potential: u.potential, pace: u.pace, shooting: u.shooting, passing: u.passing, dribbling: u.dribbling, defending: u.defending, physical: u.physical, goalkeeping: u.goalkeeping },
        })));
      }
      logger.info('bootstrap: rebalanced overpowered youth camp players', { seasonId: season.id, count: updates.length, avgBefore: Math.round(avgOvr * 10) / 10, maxBefore: maxOvr });
    }
    return; // already seeded; do not duplicate
  }

  const rng = mulberry32(hashSeed(`youth-camp-${season.id}-v2`));
  const positions = ['GK','GK','GK','GK','LB','LB','RB','RB','CB','CB','CB','CB','CB','CB','CDM','CDM','CDM','CDM','CM','CM','CM','CM','CM','CM','CAM','CAM','CAM','CAM','LW','LW','LW','LW','RW','RW','RW','RW','ST','ST','ST','ST','ST','ST','ST','ST','ST','ST','ST','ST','CB','CM','CAM','LW','RW','ST','GK','LB','RB','CDM','CM','CAM','LW','RW','ST','CB','CDM','CM','ST','RW','LW'];
  const used = new Set<string>();
  const toCreate: any[] = [];
  for (let i = 0; i < 70; i++) {
    const mainPosition = positions[i % positions.length];
    let firstName = pick(rng, YOUTH_FIRST);
    let lastName = pick(rng, YOUTH_LAST);
    let key = `${firstName}-${lastName}-${mainPosition}`;
    let guard = 0;
    while (used.has(key) && guard < 200) { firstName = pick(rng, YOUTH_FIRST); lastName = pick(rng, YOUTH_LAST); key = `${firstName}-${lastName}-${mainPosition}-${guard}`; guard++; }
    used.add(key);
    const age = int(rng, 15, 19);
    const ovr = youthOvrForAge(rng, age);
    const potential = Math.max(ovr + 4, Math.min(90, ovr + int(rng, 5, 14) + (age <= 17 ? int(rng, 1, 3) : 0)));
    // attributes roughly aligned
    const base = ovr;
    const v = () => Math.max(35, Math.min(92, base + int(rng, -10, 10)));
    const attrs = mainPosition === 'GK'
      ? { pace: Math.max(28, base + int(rng,-28,-12)), shooting: Math.max(10, base + int(rng,-42,-22)), passing: Math.max(28, base + int(rng,-16,0)), dribbling: Math.max(18, base + int(rng,-28,-10)), defending: Math.max(24, base + int(rng,-16,-2)), physical: Math.max(38, base + int(rng,-10,6)), goalkeeping: Math.max(55, Math.min(86, base + int(rng,-1,6))) }
      : { pace: v(), shooting: v(), passing: v(), dribbling: v(), defending: v(), physical: v(), goalkeeping: int(rng,5,16) };
    const personality = generatePersonality(`youth-${season.id}-${i}-${key}`, { ovr, age, potential, position: mainPosition });
    const playstyles = JSON.stringify(generatePlaystylesForPlayer({ mainPosition, ovr, age, ...attrs } as any, `youth-${season.id}-${i}-${key}`));
    const secondary = mainPosition === 'GK' ? 'CB' : (mainPosition === 'CB' ? 'CDM' : mainPosition === 'LB' ? 'CB' : mainPosition === 'RB' ? 'CB' : mainPosition === 'CDM' ? 'CM' : mainPosition === 'CM' ? 'CAM' : mainPosition === 'CAM' ? 'CM' : mainPosition === 'LW' ? 'RW' : mainPosition === 'RW' ? 'LW' : 'CAM');
    toCreate.push({
      id: newId(`yc:${season.id}:${i}:${firstName}:${lastName}:${mainPosition}:${age}`),
      seasonId: season.id,
      firstName, lastName, age,
      nationality: pick(rng, YOUTH_NATIONS),
      mainPosition, secondaryPosition: secondary,
      ovr, potential,
      pace: attrs.pace, shooting: attrs.shooting, passing: attrs.passing, dribbling: attrs.dribbling, defending: attrs.defending, physical: attrs.physical, goalkeeping: attrs.goalkeeping,
      ...personality,
      playstyles,
    });
  }
  await db.youthCampPlayer.createMany({ data: toCreate });
  logger.info('bootstrap: created youth camp players', { seasonId: season.id, count: toCreate.length });
}

export async function ensureYouthCampBudgetsForAllClubs(): Promise<void> {
  const season = await db.youthCampSeason.findFirst({ where: { status: { in: ['UPCOMING', 'OPEN'] } }, orderBy: { createdAt: 'desc' } });
  if (!season) return;
  const [clubCount, budgetCount] = await Promise.all([
    db.club.count(),
    db.youthCampBudget.count({ where: { seasonId: season.id } }),
  ]);
  if (clubCount === 0 || budgetCount >= clubCount) return;

  const clubs = await db.club.findMany({ select: { id: true } });
  const existing = await db.youthCampBudget.findMany({ where: { seasonId: season.id }, select: { clubId: true } });
  const existingIds = new Set(existing.map((b) => b.clubId));
  const missing = clubs.filter((c) => !existingIds.has(c.id));
  if (missing.length === 0) return;

  const rows = missing.map((club) => ({
    id: newId(),
    seasonId: season.id,
    clubId: club.id,
    points: season.biddingPointsDefault,
  }));
  for (let i = 0; i < rows.length; i += 200) {
    await db.youthCampBudget.createMany({ data: rows.slice(i, i + 200) });
  }
  logger.info('bootstrap: ensured youth camp budgets', { created: rows.length, seasonId: season.id });
}

export async function ensureGameFeatures(): Promise<void> {
  // These are additive/idempotent. Order matters a bit.
  // Profile backfill is handled lazily (see ensureBootstrapped/dashboard) so first boot stays fast.
  await ensureClubKits();
  await ensureLeagueSeasons();
  await ensureYouthCamp();
  await ensureYouthCampBudgetsForAllClubs();
}
