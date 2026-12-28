import {
  AGENT_ROLES,
  ALL_FACTION_IDS,
  BUILDINGS,
  FACTION_TEMPLATES,
  GAME_VERSION,
  INITIAL_AGENT_POOL,
  ORE_LIST,
  ORES,
  ROCK_TYPES,
  emptyMissileBag,
  emptyOreBag,
  emptyShipBag,
} from '../data/catalog';
import type {
  AgentEntity,
  Asteroid,
  AsteroidTile,
  BlueprintId,
  BuildingInstance,
  BuildingType,
  Difficulty,
  FactionId,
  FactionState,
  GameState,
  OreType,
  RockType,
  SectorSize,
  TreatyType,
} from '../types/game';

const SECTOR_PREFIXES = [
  'K-240',
  'CYGNUS',
  'KEPLER',
  'VULCAN',
  'HELIOS',
  'ORION',
  'TARVOS',
  'DRACO',
];
const SECTOR_SUFFIXES = ['BELT', 'DRIFT', 'REACH', 'EXPANSE', 'FRONTIER', 'CORRIDOR'];

const ASTEROID_NAMES = [
  'K240-Prime', 'Vesta-9', 'Ceres-IV', 'Pallas-7', 'Hygiea', 'Juno-B',
  'Eros-11', 'Psyche-X', 'Bennu-3', 'Itokawa', 'Ryugu-8', 'Phobos-R',
  'Deimos-2', 'Ida-5', 'Gaspra', 'Mathilde', 'Lutetia', 'Steins-4',
  'Toutatis', 'Apophis', 'Icarus-9', 'Hidalgo', 'Chiron-6', 'Chariklo',
  'Sedna-V', 'Eris-12', 'Makemake', 'Haumea', 'Orcus-3', 'Quaoar',
  'Varuna', 'Ixion-7', 'Hektor', 'Patroclus', 'Nemesis-1', 'Tantalus',
  'Astraea-4', 'Hebe-6', 'Iris-9', 'Flora-2', 'Metis-X', 'Parthenope',
  'Victoria-8', 'Egeria-3', 'Irene-11', 'Eunomia', 'Thetis-5', 'Melpomene',
  'Fortuna-7', 'Massalia', 'Calliope', 'Thalia-4', 'Themis-9', 'Phocaea',
  'Proserpina', 'Euterpe', 'Bellona-6', 'Amphitrite', 'Urania-2', 'Euphrosyne',
];

const ROCK_TYPE_LIST: RockType[] = [
  'metallic',
  'silicate',
  'carbonaceous',
  'volcanic',
  'crystalline',
];

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export function generateAsteroidTiles(
  gridSize: number,
  rockType: RockType,
  rng: () => number
): { tiles: AsteroidTile[]; veinOres: OreType[] } {
  const tiles: AsteroidTile[] = [];
  const center = (gridSize - 1) / 2;
  const maxR = gridSize * 0.48;
  const weights = ROCK_TYPES[rockType].oreWeights;
  const totalW = ORE_LIST.reduce((acc, o) => acc + weights[o], 0);
  const veinOres: OreType[] = [];

  const pickOre = (): OreType => {
    let r = rng() * totalW;
    for (const ore of ORE_LIST) {
      r -= weights[ore];
      if (r <= 0) return ore;
    }
    return 'ferrite';
  };

  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      const dx = (x - center) / maxR;
      const dy = (y - center) / maxR;
      const dist = Math.hypot(dx, dy);
      const jitter = (rng() - 0.5) * 0.28;
      // Guarantee center 3x3 is always solid buildable rock
      const isCenterBlock =
        Math.abs(x - center) <= 1.2 && Math.abs(y - center) <= 1.2;

      let terrain: AsteroidTile['terrain'] = 'void';
      let veinOre: OreType | undefined;

      if (isCenterBlock || dist + jitter <= 1.02) {
        terrain = 'rock';
        if (!isCenterBlock && rng() < 0.17) {
          terrain = 'vein';
          veinOre = pickOre();
          veinOres.push(veinOre);
        }
      }

      tiles.push({
        x,
        y,
        terrain,
        veinOre,
        buildingId: null,
      });
    }
  }

  return { tiles, veinOres };
}

export function createBuildingInstance(
  id: string,
  type: BuildingType,
  x: number,
  y: number,
  complete = false
): BuildingInstance {
  const def = BUILDINGS[type];
  return {
    id,
    type,
    x,
    y,
    hp: def.maxHp,
    maxHp: def.maxHp,
    buildProgress: complete ? 1 : 0,
    enabled: true,
    cooldown: 0,
    empDisabledTimer: 0,
  };
}

export function placeInitialBuilding(
  asteroid: Asteroid,
  type: BuildingType,
  id: string,
  preferVein = false
): BuildingInstance | null {
  const candidates = asteroid.tiles.filter(
    (t) =>
      (t.terrain === 'rock' || t.terrain === 'vein') &&
      t.buildingId === null
  );
  if (candidates.length === 0) return null;

  const center = (asteroid.gridSize - 1) / 2;
  candidates.sort((a, b) => {
    if (preferVein) {
      const av = a.terrain === 'vein' ? 0 : 1;
      const bv = b.terrain === 'vein' ? 0 : 1;
      if (av !== bv) return av - bv;
    }
    const da = Math.hypot(a.x - center, a.y - center);
    const db = Math.hypot(b.x - center, b.y - center);
    return da - db;
  });

  const tile = candidates[0];
  const building = createBuildingInstance(id, type, tile.x, tile.y, true);
  tile.buildingId = building.id;
  asteroid.buildings.push(building);
  return building;
}

export function recomputeColonyStats(asteroid: Asteroid): void {
  if (!asteroid.owner) {
    asteroid.powerProduced = 0;
    asteroid.powerConsumed = 0;
    asteroid.maxPopulation = 0;
    asteroid.foodProduced = 0;
    asteroid.foodConsumed = 0;
    asteroid.shieldMax = 0;
    asteroid.shieldCurrent = 0;
    asteroid.oreCapacity = 100;
    return;
  }

  let powerProd = 0;
  let powerCons = 0;
  let housing = 0;
  let food = 0;
  let shieldMax = 0;
  let storageCap = 0;

  for (const b of asteroid.buildings) {
    if (b.buildProgress < 1 || !b.enabled) continue;
    const def = BUILDINGS[b.type];
    const empDisabled = b.empDisabledTimer > 0 || asteroid.empStormTimer > 0;
    if (def.powerDelta > 0) {
      powerProd += empDisabled ? Math.round(def.powerDelta * 0.25) : def.powerDelta;
    } else if (def.powerDelta < 0) {
      powerCons += Math.abs(def.powerDelta);
    }
    housing += def.housing;
    food += def.food;
    if (!empDisabled) {
      shieldMax += def.shieldCapacity;
    }
    if (def.storageCapacity) {
      storageCap += def.storageCapacity;
    }
  }

  asteroid.powerProduced = powerProd;
  asteroid.powerConsumed = powerCons;
  asteroid.maxPopulation = housing;
  asteroid.foodProduced = food;
  asteroid.foodConsumed = Math.ceil(asteroid.population);
  asteroid.shieldMax = shieldMax;
  asteroid.oreCapacity = Math.max(100, storageCap);
  if (asteroid.shieldCurrent > shieldMax) {
    asteroid.shieldCurrent = shieldMax;
  }
}

export function syncFactionOreStock(state: GameState, factionId: FactionId): void {
  const f = state.factions[factionId];
  if (!f) return;
  const total = emptyOreBag();
  for (const ast of state.asteroids) {
    if (ast.owner !== factionId) continue;
    for (const ore of ORE_LIST) {
      total[ore] = Number((total[ore] + (ast.oreStock?.[ore] ?? 0)).toFixed(2));
    }
  }
  f.oreStock = total;
}

export function syncAllFactionOreStocks(state: GameState): void {
  for (const fid of ALL_FACTION_IDS) {
    if (state.factions[fid]) {
      syncFactionOreStock(state, fid);
    }
  }
}

export function buildInitialDiplomacyMatrices(
  factions: Record<FactionId, FactionState>
): {
  relationsMatrix: Record<FactionId, Record<FactionId, number>>;
  treatiesMatrix: Record<FactionId, Record<FactionId, TreatyType>>;
} {
  const relationsMatrix = {} as Record<FactionId, Record<FactionId, number>>;
  const treatiesMatrix = {} as Record<FactionId, Record<FactionId, TreatyType>>;

  for (const a of ALL_FACTION_IDS) {
    relationsMatrix[a] = {} as Record<FactionId, number>;
    treatiesMatrix[a] = {} as Record<FactionId, TreatyType>;
    for (const b of ALL_FACTION_IDS) {
      if (a === b) {
        relationsMatrix[a][b] = 100;
        treatiesMatrix[a][b] = 'alliance';
      } else if (a === 'player') {
        relationsMatrix[a][b] = factions[b]?.relationToPlayer ?? 0;
        treatiesMatrix[a][b] = factions[b]?.treatyWithPlayer ?? 'neutral';
      } else if (b === 'player') {
        relationsMatrix[a][b] = factions[a]?.relationToPlayer ?? 0;
        treatiesMatrix[a][b] = factions[a]?.treatyWithPlayer ?? 'neutral';
      } else {
        relationsMatrix[a][b] = 0;
        treatiesMatrix[a][b] = 'neutral';
      }
    }
  }

  // Natural AI-vs-AI rivalries & sympathies for living sector politics
  const pairPresets: [FactionId, FactionId, number, TreatyType][] = [
    ['rigellian', 'brak', -48, 'hostile'],
    ['rigellian', 'zephyri', 28, 'trade'],
    ['mauna', 'krellian', -36, 'hostile'],
    ['brak', 'krellian', -28, 'neutral'],
    ['vexari', 'zephyri', -38, 'hostile'],
    ['vexari', 'rigellian', -22, 'neutral'],
    ['mauna', 'brak', -25, 'neutral'],
  ];
  for (const [a, b, rel, tr] of pairPresets) {
    relationsMatrix[a][b] = rel;
    relationsMatrix[b][a] = rel;
    treatiesMatrix[a][b] = tr;
    treatiesMatrix[b][a] = tr;
  }

  return { relationsMatrix, treatiesMatrix };
}

export function buildInitialAgentPool(allocId: (prefix: string) => string): AgentEntity[] {
  return INITIAL_AGENT_POOL.map((tpl) => ({
    id: allocId('agt'),
    name: tpl.name,
    role: tpl.role,
    skill: tpl.skill,
    loyalty: 82,
    hireCost: tpl.hireCost,
    upkeepPerDay: tpl.upkeepPerDay,
    status: 'available',
    asteroidId: null,
    targetAsteroidId: null,
    transitTimer: 0,
    capturedBy: null,
    ransomCost: 0,
    cooldown: 0,
    color: AGENT_ROLES[tpl.role].color,
  }));
}

export function createNewGame(options: {
  difficulty?: Difficulty;
  sectorSize?: SectorSize;
  seed?: number;
} = {}): GameState {
  const difficulty: Difficulty = options.difficulty ?? 'commander';
  const sectorSize: SectorSize = options.sectorSize ?? 'standard';
  const seed = options.seed ?? Math.floor(Date.now() % 1_000_000_000);
  const rng = createSeededRng(seed);

  const sizeConfig: Record<
    SectorSize,
    { width: number; height: number; count: number; quota: number }
  > = {
    compact: { width: 1500, height: 1020, count: 20, quota: 20000 },
    standard: { width: 2150, height: 1460, count: 36, quota: 32000 },
    vast: { width: 2750, height: 1860, count: 54, quota: 48000 },
  };
  const cfg = sizeConfig[sectorSize];

  const diffMods: Record<
    Difficulty,
    { playerCredits: number; aiCredits: number; aiBlueprints: BlueprintId[] }
  > = {
    cadet: {
      playerCredits: 2400,
      aiCredits: 1100,
      aiBlueprints: [],
    },
    commander: {
      playerCredits: 1750,
      aiCredits: 1650,
      aiBlueprints: ['fusion_reactor', 'sensor_array'],
    },
    overlord: {
      playerCredits: 1350,
      aiCredits: 2400,
      aiBlueprints: ['fusion_reactor', 'shield_gen', 'emp_warhead', 'sensor_array', 'troop_barracks'],
    },
  };
  const dMod = diffMods[difficulty];

  let nextId = 1;
  const allocId = (prefix: string) => `${prefix}_${nextId++}`;

  const sectorName = `${SECTOR_PREFIXES[Math.floor(rng() * SECTOR_PREFIXES.length)]} ${
    SECTOR_SUFFIXES[Math.floor(rng() * SECTOR_SUFFIXES.length)]
  }`;

  const factions: Record<FactionId, FactionState> = {} as Record<FactionId, FactionState>;

  for (const fid of ALL_FACTION_IDS) {
    const tpl = FACTION_TEMPLATES[fid];
    const aiExtraBp: BlueprintId[] = [...dMod.aiBlueprints];
    if (fid === 'rigellian' && !aiExtraBp.includes('shield_gen')) aiExtraBp.push('shield_gen');
    if (fid === 'brak' && !aiExtraBp.includes('cluster_warhead')) aiExtraBp.push('cluster_warhead');
    if (fid === 'vexari') {
      if (!aiExtraBp.includes('spy_uplink')) aiExtraBp.push('spy_uplink');
      if (!aiExtraBp.includes('cloak_gen')) aiExtraBp.push('cloak_gen');
    }
    if (fid === 'krellian') {
      if (!aiExtraBp.includes('deep_drill')) aiExtraBp.push('deep_drill');
      if (!aiExtraBp.includes('seismic_warhead')) aiExtraBp.push('seismic_warhead');
    }
    if (fid === 'zephyri' && !aiExtraBp.includes('bio_warhead')) {
      aiExtraBp.push('bio_warhead');
    }

    const relationPenalty = difficulty === 'overlord' ? -12 : difficulty === 'cadet' ? 10 : 0;
    const rel =
      fid === 'player'
        ? 100
        : Math.max(-100, Math.min(100, tpl.initialRelation + relationPenalty));

    factions[fid] = {
      id: fid,
      name: tpl.name,
      species: tpl.species,
      color: tpl.color,
      accent: tpl.accent,
      personality: tpl.personality,
      preferredOre: tpl.preferredOre,
      alive: true,
      credits: fid === 'player' ? dMod.playerCredits : dMod.aiCredits,
      oreStock: emptyOreBag(),
      blueprints: fid === 'player' ? [] : aiExtraBp,
      relationToPlayer: rel,
      treatyWithPlayer: rel <= -35 ? 'hostile' : 'neutral',
      treatyCooldownDays: 0,
      giftCooldownDays: 0,
      proposalCooldownDays: 0,
      aiActionTimer: 18 + rng() * 16,
      spyCooldown: 35 + rng() * 30,
    };
  }

  const { relationsMatrix, treatiesMatrix } = buildInitialDiplomacyMatrices(factions);
  const agents = buildInitialAgentPool(allocId);

  // Place 7 faction homeworlds well-spaced around the sector
  const asteroids: Asteroid[] = [];
  const shuffledNames = [...ASTEROID_NAMES].sort(() => rng() - 0.5);

  const margin = 155;
  const homeAnchors: { x: number; y: number; owner: FactionId }[] = [
    { x: cfg.width * 0.16, y: cfg.height * 0.5, owner: 'player' },
    { x: cfg.width * 0.84, y: cfg.height * 0.2, owner: 'rigellian' },
    { x: cfg.width * 0.84, y: cfg.height * 0.8, owner: 'mauna' },
    { x: cfg.width * 0.5, y: cfg.height * 0.14, owner: 'brak' },
    { x: cfg.width * 0.5, y: cfg.height * 0.86, owner: 'vexari' },
    { x: cfg.width * 0.3, y: cfg.height * 0.18, owner: 'krellian' },
    { x: cfg.width * 0.72, y: cfg.height * 0.5, owner: 'zephyri' },
  ];

  const createAsteroid = (
    index: number,
    x: number,
    y: number,
    owner: FactionId | null,
    forcedGridSize?: number,
    forcedRock?: RockType
  ): Asteroid => {
    const rockType =
      forcedRock ?? ROCK_TYPE_LIST[Math.floor(rng() * ROCK_TYPE_LIST.length)];
    const gridSize =
      forcedGridSize ?? (rng() < 0.26 ? 6 : rng() < 0.76 ? 8 : 10);
    const radius = gridSize === 6 ? 20 : gridSize === 8 ? 26 : 32;
    const { tiles, veinOres } = generateAsteroidTiles(gridSize, rockType, rng);

    const oreDeposits = emptyOreBag();
    const oreRichness = emptyOreBag();
    const weights = ROCK_TYPES[rockType].oreWeights;

    for (const ore of ORE_LIST) {
      const veinBoost = veinOres.filter((v) => v === ore).length * 0.25;
      const richness = Number(
        Math.max(0.15, Math.min(2.2, weights[ore] * (0.65 + rng() * 0.7) + veinBoost)).toFixed(2)
      );
      oreRichness[ore] = richness;
      oreDeposits[ore] = Math.round((160 + rng() * 280) * richness * (gridSize / 8));
    }

    const startStock = emptyOreBag();
    if (owner === 'player') {
      startStock.ferrite = 38;
      startStock.silicate = 28;
      startStock.titanium = 20;
      startStock.beryl = 8;
      startStock.helium3 = 10;
      startStock.tantalum = 6;
      startStock.uranium = 4;
      startStock.xenoCrystal = 2;
    } else if (owner) {
      startStock.ferrite = 45;
      startStock.silicate = 35;
      startStock.titanium = 28;
      startStock.beryl = 12;
      startStock.helium3 = 16;
      startStock.tantalum = 10;
      startStock.uranium = 8;
      startStock.xenoCrystal = 4;
    }

    // Gentle orbital drift (classic calm pace, readable even at 16x)
    const angle = rng() * Math.PI * 2;
    const driftSpeed = owner ? 0.35 + rng() * 0.45 : 0.5 + rng() * 0.9;

    const ships = emptyShipBag();
    if (owner === 'player') {
      ships.scout = 2;
      ships.freighter = 1;
      ships.colony_ship = 1;
      ships.interceptor = 2;
    } else if (owner) {
      ships.scout = 1;
      ships.freighter = 1;
      ships.interceptor = 2;
    }

    const missiles = emptyMissileBag();
    if (owner) missiles.standard = 2;

    const asteroid: Asteroid = {
      id: allocId('ast'),
      name: shuffledNames[index % shuffledNames.length] + (index >= shuffledNames.length ? `-${index}` : ''),
      rockType,
      owner,
      x,
      y,
      vx: Math.cos(angle) * driftSpeed,
      vy: Math.sin(angle) * driftSpeed,
      radius,
      mass: gridSize * gridSize * 12,
      shapeSeed: Math.floor(rng() * 100000),
      gridSize,
      tiles,
      buildings: [],
      oreDeposits,
      oreRichness,
      oreStock: startStock,
      oreCapacity: 140,
      logisticsRole: owner ? 'depot' : 'balanced',
      autoShuttleCooldown: 0,
      scannedByPlayer: owner === 'player',
      intelTimer: owner === 'player' ? 99999 : 0,
      population: owner ? 38 : 0,
      maxPopulation: 0,
      morale: owner ? 78 : 0,
      taxRate: 10,
      crimeLevel: owner ? 4 : 0,
      plagueTimer: 0,
      powerProduced: 0,
      powerConsumed: 0,
      foodProduced: 0,
      foodConsumed: 0,
      shieldCurrent: 0,
      shieldMax: 0,
      empStormTimer: 0,
      missiles,
      stationedShips: ships,
      shipQueue: [],
      missileQueue: [],
      thrusterTarget: null,
    };

    if (owner) {
      placeInitialBuilding(asteroid, 'command_hub', allocId('bld'));
      placeInitialBuilding(asteroid, 'solar_array', allocId('bld'));
      placeInitialBuilding(asteroid, 'ore_mine', allocId('bld'), true);
      placeInitialBuilding(asteroid, 'habitat_dome', allocId('bld'));
      placeInitialBuilding(asteroid, 'defense_laser', allocId('bld'));
      placeInitialBuilding(asteroid, 'shipyard', allocId('bld'));
      placeInitialBuilding(asteroid, 'missile_silo', allocId('bld'));
      if (owner !== 'player' && difficulty === 'overlord') {
        placeInitialBuilding(asteroid, 'defense_laser', allocId('bld'));
      }
      recomputeColonyStats(asteroid);
      asteroid.shieldCurrent = asteroid.shieldMax;
    }

    return asteroid;
  };

  // Create 7 faction home asteroids first
  homeAnchors.forEach((anchor, idx) => {
    const jitterX = (rng() - 0.5) * 65;
    const jitterY = (rng() - 0.5) * 65;
    const rock: RockType =
      anchor.owner === 'player'
        ? 'metallic'
        : anchor.owner === 'rigellian'
          ? 'silicate'
          : anchor.owner === 'vexari'
            ? 'crystalline'
            : anchor.owner === 'brak' || anchor.owner === 'krellian'
              ? 'volcanic'
              : 'carbonaceous';
    asteroids.push(
      createAsteroid(idx, anchor.x + jitterX, anchor.y + jitterY, anchor.owner, 8, rock)
    );
  });

  // Create neutral unclaimed asteroids
  for (let i = homeAnchors.length; i < cfg.count; i++) {
    let placed = false;
    for (let attempt = 0; attempt < 90; attempt++) {
      const x = margin + rng() * (cfg.width - margin * 2);
      const y = margin + rng() * (cfg.height - margin * 2);
      const minSep = 135;
      const tooClose = asteroids.some((a) => Math.hypot(a.x - x, a.y - y) < minSep);
      if (!tooClose) {
        const ast = createAsteroid(i, x, y, null);
        if (Math.hypot(x - asteroids[0].x, y - asteroids[0].y) < 310) {
          ast.scannedByPlayer = true;
        }
        asteroids.push(ast);
        placed = true;
        break;
      }
    }
    if (!placed) {
      const x = margin + rng() * (cfg.width - margin * 2);
      const y = margin + rng() * (cfg.height - margin * 2);
      asteroids.push(createAsteroid(i, x, y, null));
    }
  }

  // Initial market prices with minor randomization
  const prices = emptyOreBag();
  const trends = {} as Record<OreType, -1 | 0 | 1>;
  for (const ore of ORE_LIST) {
    const def = ORES[ore];
    const variance = 0.88 + rng() * 0.24;
    prices[ore] = Math.round(def.basePrice * variance);
    trends[ore] = 0;
  }

  const state: GameState = {
    version: GAME_VERSION,
    id: `campaign_${seed}`,
    sectorName,
    difficulty,
    sectorSize,
    sectorWidth: cfg.width,
    sectorHeight: cfg.height,
    elapsedSeconds: 0,
    stardateDay: 1,
    speed: 1,
    pausedBeforeAlert: false,
    factions,
    relationsMatrix,
    treatiesMatrix,
    agents,
    asteroids,
    missiles: [],
    surfaceMissiles: [],
    surfaceBeams: [],
    departingShips: [],
    fleets: [],
    battles: [],
    effects: [],
    activeHazard: null,
    nextHazardTimer: 180,
    market: {
      prices,
      trends,
      convoyTimer: 192, // First freighter arrives after 48 game days (192s at 1x)
      convoyDockedTimer: 0,
      convoyCycleDuration: 480, // 120 game days (480s at 1x) between scheduled freighters
      convoyDockedDuration: 96, // 24 game days (96s at 1x) docked window
      hiredAdvisors: [],
      totalSales: 0,
      quotaTarget: cfg.quota,
    },
    diplomaticInbox: [
      {
        id: allocId('msg'),
        from: 'rigellian',
        day: 1,
        kind: 'greeting',
        text: 'TetraCorp Governor: The Rigellian Combine welcomes peaceful commerce in this drift. Respect our claims and trade will prosper.',
        resolved: false,
      },
      {
        id: allocId('msg'),
        from: 'brak',
        day: 1,
        kind: 'threat',
        text: 'Human! Every rock in this sector belongs to the Brak Warclan. Pay tribute when asked, or watch your habitats burn.',
        resolved: false,
      },
    ],
    pendingProposals: [],
    alerts: [
      {
        id: allocId('alr'),
        day: 1,
        severity: 'info',
        title: `Welcome to ${sectorName}`,
        detail: `Colony ${asteroids[0].name} is online as your Central Depot with 1 Cargo Freighter ready. Expand mines, scout nearby rocks, and build Sensor Arrays!`,
        asteroidId: asteroids[0].id,
      },
    ],
    stats: {
      asteroidsColonized: 1,
      missilesLaunched: 0,
      missilesIntercepted: 0,
      shipsBuilt: 0,
      enemyColoniesCaptured: 0,
      asteroidImpacts: 0,
      espionageSuccesses: 0,
      oreSoldValue: 0,
      oreShuttled: 0,
      deepSpaceSkirmishes: 0,
    },
    settings: {
      autoPauseOnDanger: true,
      autoPauseOnConvoy: false,
      autoPauseOnDiplomacy: false,
      showVelocityVectors: true,
      showTerritoryRings: true,
      showSensorRings: true,
    },
    outcome: {
      status: 'playing',
    },
    nextEntityId: nextId,
    lastAutosaveDay: 1,
  };

  syncAllFactionOreStocks(state);
  return state;
}
