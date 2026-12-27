import {
  AI_FACTION_IDS,
  BUILDINGS,
  FACTION_TEMPLATES,
  GAME_VERSION,
  ORE_LIST,
  ORES,
  ROCK_TYPES,
  emptyOreBag,
} from '../data/catalog';
import type {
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
        if (!isCenterBlock && rng() < 0.16) {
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
  complete = true
): BuildingInstance {
  const def = BUILDINGS[type];
  return {
    id,
    type,
    x,
    y,
    hp: complete ? def.maxHp : Math.max(10, Math.round(def.maxHp * 0.15)),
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
    return;
  }

  let powerProd = 0;
  let powerCons = 0;
  let housing = 0;
  let food = 0;
  let shieldMax = 0;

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
  }

  asteroid.powerProduced = powerProd;
  asteroid.powerConsumed = powerCons;
  asteroid.maxPopulation = housing;
  asteroid.foodProduced = food;
  asteroid.foodConsumed = Math.ceil(asteroid.population);
  asteroid.shieldMax = shieldMax;
  if (asteroid.shieldCurrent > shieldMax) {
    asteroid.shieldCurrent = shieldMax;
  }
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
    compact: { width: 1200, height: 860, count: 16, quota: 18000 },
    standard: { width: 1560, height: 1080, count: 22, quota: 26000 },
    vast: { width: 1960, height: 1320, count: 30, quota: 36000 },
  };
  const cfg = sizeConfig[sectorSize];

  const diffMods: Record<
    Difficulty,
    { playerCredits: number; aiCredits: number; aiBlueprints: BlueprintId[] }
  > = {
    cadet: {
      playerCredits: 2200,
      aiCredits: 1100,
      aiBlueprints: [],
    },
    commander: {
      playerCredits: 1650,
      aiCredits: 1600,
      aiBlueprints: ['fusion_reactor'],
    },
    overlord: {
      playerCredits: 1250,
      aiCredits: 2300,
      aiBlueprints: ['fusion_reactor', 'shield_gen', 'emp_warhead'],
    },
  };
  const dMod = diffMods[difficulty];

  let nextId = 1;
  const allocId = (prefix: string) => `${prefix}_${nextId++}`;

  const sectorName = `${SECTOR_PREFIXES[Math.floor(rng() * SECTOR_PREFIXES.length)]} ${
    SECTOR_SUFFIXES[Math.floor(rng() * SECTOR_SUFFIXES.length)]
  }`;

  const factions: Record<FactionId, FactionState> = {} as Record<FactionId, FactionState>;
  const allFactions: FactionId[] = ['player', ...AI_FACTION_IDS];

  for (const fid of allFactions) {
    const tpl = FACTION_TEMPLATES[fid];
    const startOre = emptyOreBag();
    if (fid === 'player') {
      startOre.ferrite = 35;
      startOre.silicate = 26;
      startOre.titanium = 18;
      startOre.helium3 = 10;
      startOre.uranium = 4;
      startOre.xenoCrystal = 2;
    } else {
      startOre.ferrite = 45;
      startOre.silicate = 35;
      startOre.titanium = 28;
      startOre.helium3 = 18;
      startOre.uranium = 8;
      startOre.xenoCrystal = 4;
    }

    const aiExtraBp: BlueprintId[] = [...dMod.aiBlueprints];
    if (fid === 'rigellian' && !aiExtraBp.includes('shield_gen')) aiExtraBp.push('shield_gen');
    if (fid === 'brak' && !aiExtraBp.includes('cluster_warhead')) aiExtraBp.push('cluster_warhead');
    if (fid === 'vexari' && !aiExtraBp.includes('spy_uplink')) aiExtraBp.push('spy_uplink');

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
      alive: true,
      credits: fid === 'player' ? dMod.playerCredits : dMod.aiCredits,
      oreStock: startOre,
      blueprints: fid === 'player' ? [] : aiExtraBp,
      relationToPlayer: rel,
      treatyWithPlayer: rel <= -35 ? 'hostile' : 'neutral',
      treatyCooldownDays: 0,
      giftCooldownDays: 0,
      proposalCooldownDays: 0,
      aiActionTimer: 8 + rng() * 10,
      spyCooldown: 20 + rng() * 20,
    };
  }

  // Place asteroids with comfortable minimum separation
  const asteroids: Asteroid[] = [];
  const shuffledNames = [...ASTEROID_NAMES].sort(() => rng() - 0.5);

  const margin = 135;
  // Home anchor points distributed across sector corners/center-edges
  const homeAnchors: { x: number; y: number; owner: FactionId }[] = [
    { x: cfg.width * 0.22, y: cfg.height * 0.5, owner: 'player' },
    { x: cfg.width * 0.78, y: cfg.height * 0.22, owner: 'rigellian' },
    { x: cfg.width * 0.78, y: cfg.height * 0.78, owner: 'mauna' },
    { x: cfg.width * 0.52, y: cfg.height * 0.16, owner: 'brak' },
    { x: cfg.width * 0.52, y: cfg.height * 0.84, owner: 'vexari' },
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
      forcedGridSize ?? (rng() < 0.28 ? 6 : rng() < 0.78 ? 8 : 10);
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
      oreDeposits[ore] = Math.round((140 + rng() * 260) * richness * (gridSize / 8));
    }

    // Gentle orbital drift (classic deliberate pace, readable even at 4x)
    const angle = rng() * Math.PI * 2;
    const driftSpeed = owner ? 0.7 + rng() * 0.9 : 1.0 + rng() * 1.8;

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
      scannedByPlayer: owner === 'player',
      intelTimer: owner === 'player' ? 99999 : 0,
      population: owner ? 35 : 0,
      maxPopulation: 0,
      morale: owner ? 78 : 0,
      powerProduced: 0,
      powerConsumed: 0,
      foodProduced: 0,
      foodConsumed: 0,
      shieldCurrent: 0,
      shieldMax: 0,
      empStormTimer: 0,
      missiles: { standard: owner ? 2 : 0, emp: 0, nuclear: 0, cluster: 0 },
      stationedShips: {
        scout: owner === 'player' ? 2 : 1,
        colony_ship: owner === 'player' ? 1 : 0,
        interceptor: owner ? 2 : 0,
        frigate: 0,
      },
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
      if (owner === 'player') {
        placeInitialBuilding(asteroid, 'shipyard', allocId('bld'));
        placeInitialBuilding(asteroid, 'missile_silo', allocId('bld'));
      } else {
        placeInitialBuilding(asteroid, 'missile_silo', allocId('bld'));
        placeInitialBuilding(asteroid, 'shipyard', allocId('bld'));
        if (difficulty === 'overlord') {
          placeInitialBuilding(asteroid, 'defense_laser', allocId('bld'));
        }
      }
      recomputeColonyStats(asteroid);
      asteroid.shieldCurrent = asteroid.shieldMax;
    }

    return asteroid;
  };

  // Create 5 faction home asteroids first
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
            : anchor.owner === 'brak'
              ? 'volcanic'
              : 'carbonaceous';
    asteroids.push(
      createAsteroid(idx, anchor.x + jitterX, anchor.y + jitterY, anchor.owner, 8, rock)
    );
  });

  // Create neutral unclaimed asteroids
  for (let i = homeAnchors.length; i < cfg.count; i++) {
    let placed = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      const x = margin + rng() * (cfg.width - margin * 2);
      const y = margin + rng() * (cfg.height - margin * 2);
      const minSep = 128;
      const tooClose = asteroids.some((a) => Math.hypot(a.x - x, a.y - y) < minSep);
      if (!tooClose) {
        // Guarantee at least one nearby scanned-friendly neutral rock near player
        const ast = createAsteroid(i, x, y, null);
        if (Math.hypot(x - asteroids[0].x, y - asteroids[0].y) < 280) {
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

  return {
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
    asteroids,
    missiles: [],
    surfaceMissiles: [],
    surfaceBeams: [],
    departingShips: [],
    fleets: [],
    battles: [],
    effects: [],
    market: {
      prices,
      trends,
      convoyTimer: 96, // First freighter arrives after 48 game days (96s at 1x)
      convoyDockedTimer: 0,
      convoyCycleDuration: 240, // 120 game days (240s at 1x) between scheduled freighters
      convoyDockedDuration: 48, // 24 game days (48s at 1x) docked window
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
        detail: `Colony ${asteroids[0].name} is online. Expand mines, scout nearby rocks, and prepare for the first TetraCorp supply convoy.`,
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
    },
    settings: {
      autoPauseOnDanger: true,
      autoPauseOnConvoy: false,
      autoPauseOnDiplomacy: false,
      showVelocityVectors: true,
      showTerritoryRings: true,
    },
    outcome: {
      status: 'playing',
    },
    nextEntityId: nextId,
    lastAutosaveDay: 1,
  };
}
