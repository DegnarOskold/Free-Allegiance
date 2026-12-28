import type {
  AdvisorId,
  AgentRole,
  BlueprintId,
  BuildingType,
  EspionageOpType,
  FactionId,
  MissileChassis,
  OreBag,
  OreType,
  RockType,
  ShipClass,
  WarheadType,
} from '../types/game';

export const GAME_VERSION = 2;
export const SECONDS_PER_DAY = 4;

export interface OreDefinition {
  id: OreType;
  name: string;
  short: string;
  color: string;
  basePrice: number;
  minPrice: number;
  maxPrice: number;
  description: string;
}

export const ORE_LIST: OreType[] = [
  'ferrite',
  'silicate',
  'titanium',
  'beryl',
  'helium3',
  'tantalum',
  'uranium',
  'xenoCrystal',
];

export const ORES: Record<OreType, OreDefinition> = {
  ferrite: {
    id: 'ferrite',
    name: 'Ferrite Ore',
    short: 'FE',
    color: '#c08457',
    basePrice: 12,
    minPrice: 7,
    maxPrice: 20,
    description: 'Structural alloy base used across colony hulls, mines, and basic frames.',
  },
  silicate: {
    id: 'silicate',
    name: 'Silicate Quartz',
    short: 'SI',
    color: '#6ec6d9',
    basePrice: 18,
    minPrice: 11,
    maxPrice: 28,
    description: 'Essential for habitat glass, optics, hydroponics, and solar collector grids.',
  },
  titanium: {
    id: 'titanium',
    name: 'Titanium Vein',
    short: 'TI',
    color: '#9db4cc',
    basePrice: 32,
    minPrice: 20,
    maxPrice: 48,
    description: 'High-strength military alloy for warships, silos, barracks, and turrets.',
  },
  beryl: {
    id: 'beryl',
    name: 'Beryl Crystal',
    short: 'BER',
    color: '#4de8c2',
    basePrice: 40,
    minPrice: 25,
    maxPrice: 62,
    description: 'Precision optical crystal needed for Sensor Arrays, Cloaking Fields, and Stealth Chassis.',
  },
  helium3: {
    id: 'helium3',
    name: 'Helium-3 Gas',
    short: 'HE3',
    color: '#5fe39b',
    basePrice: 46,
    minPrice: 28,
    maxPrice: 70,
    description: 'Clean fusion fuel powering reactors, bombers, frigates, and mass-driver thrusters.',
  },
  tantalum: {
    id: 'tantalum',
    name: 'Tantalum Core',
    short: 'TAN',
    color: '#c4a7e7',
    basePrice: 62,
    minPrice: 40,
    maxPrice: 94,
    description: 'Ultra-dense refractory metal required for Heavy Cruisers, Flak, and Seismic Warheads.',
  },
  uranium: {
    id: 'uranium',
    name: 'Enriched Uranium',
    short: 'U235',
    color: '#e5e04f',
    basePrice: 76,
    minPrice: 48,
    maxPrice: 114,
    description: 'Fissile isotope required for nuclear payloads, antimatter cores, and heavy munitions.',
  },
  xenoCrystal: {
    id: 'xenoCrystal',
    name: 'Xeno-Crystal',
    short: 'XCR',
    color: '#f08b36',
    basePrice: 148,
    minPrice: 96,
    maxPrice: 225,
    description: 'Rare resonant lattice prized by TetraCorp, alien traders, and Aegis shield engineers.',
  },
};

export function emptyOreBag(): OreBag {
  return {
    ferrite: 0,
    silicate: 0,
    titanium: 0,
    beryl: 0,
    helium3: 0,
    tantalum: 0,
    uranium: 0,
    xenoCrystal: 0,
  };
}

export function totalOreInBag(bag: Partial<OreBag>): number {
  let sum = 0;
  for (const ore of ORE_LIST) {
    sum += Math.max(0, bag[ore] ?? 0);
  }
  return sum;
}

export const SHIP_CLASS_LIST: ShipClass[] = [
  'scout',
  'freighter',
  'colony_ship',
  'interceptor',
  'bomber',
  'frigate',
  'cruiser',
  'assault_pod',
];

export function emptyShipBag(): Record<ShipClass, number> {
  return {
    scout: 0,
    freighter: 0,
    colony_ship: 0,
    interceptor: 0,
    bomber: 0,
    frigate: 0,
    cruiser: 0,
    assault_pod: 0,
  };
}

export function totalShipsInBag(ships: Partial<Record<ShipClass, number>>): number {
  let sum = 0;
  for (const cls of SHIP_CLASS_LIST) {
    sum += Math.max(0, ships[cls] ?? 0);
  }
  return sum;
}

export const WARHEAD_LIST: WarheadType[] = [
  'standard',
  'emp',
  'cluster',
  'nuclear',
  'bio_plague',
  'subverter',
  'seismic',
];

export function emptyMissileBag(): Record<WarheadType, number> {
  return {
    standard: 0,
    emp: 0,
    cluster: 0,
    nuclear: 0,
    bio_plague: 0,
    subverter: 0,
    seismic: 0,
  };
}

export function totalMissilesInBag(missiles: Partial<Record<WarheadType, number>>): number {
  let sum = 0;
  for (const wh of WARHEAD_LIST) {
    sum += Math.max(0, missiles[wh] ?? 0);
  }
  return sum;
}

export interface BuildingDefinition {
  id: BuildingType;
  name: string;
  short: string;
  category: 'core' | 'economy' | 'military' | 'special';
  costCredits: number;
  costOres: Partial<OreBag>;
  buildTime: number; // seconds at 1x (4s/day authentic classic pace)
  maxHp: number;
  powerDelta: number; // + produces, - consumes
  upkeepCredits: number; // credits per day
  housing: number;
  food: number;
  shieldCapacity: number;
  storageCapacity?: number;
  sensorRange?: number;
  securityPower?: number;
  medicalPower?: number;
  cloakPower?: number;
  requiresBlueprint?: BlueprintId;
  requiresVein?: boolean;
  uniquePerAsteroid?: boolean;
  description: string;
  color: string;
}

export const BUILDING_ORDER: BuildingType[] = [
  'solar_array',
  'fusion_reactor',
  'antimatter_core',
  'habitat_dome',
  'hydro_farm',
  'repair_bay',
  'security_hq',
  'medical_bay',
  'ore_mine',
  'deep_drill',
  'ore_refinery',
  'ore_silo',
  'defense_laser',
  'flak_battery',
  'shield_gen',
  'sensor_array',
  'cloak_gen',
  'missile_silo',
  'shipyard',
  'troop_barracks',
  'spy_uplink',
  'asteroid_engine',
  'trade_beacon',
];

export const BUILDINGS: Record<BuildingType, BuildingDefinition> = {
  command_hub: {
    id: 'command_hub',
    name: 'Command Hub',
    short: 'CMD',
    category: 'core',
    costCredits: 0,
    costOres: {},
    buildTime: 1,
    maxHp: 380,
    powerDelta: 15,
    upkeepCredits: 0,
    housing: 40,
    food: 45,
    shieldCapacity: 25,
    storageCapacity: 140,
    sensorRange: 220,
    uniquePerAsteroid: true,
    description: 'Central colony core. Provides baseline power, life support, 140u ore vault, and short-range radar.',
    color: '#38d6d6',
  },
  solar_array: {
    id: 'solar_array',
    name: 'Solar Collector',
    short: 'SOL',
    category: 'core',
    costCredits: 180,
    costOres: { silicate: 4 },
    buildTime: 44,
    maxHp: 90,
    powerDelta: 22,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Reliable photovoltaic array producing +22 MW with zero fuel cost.',
    color: '#3aa0e8',
  },
  fusion_reactor: {
    id: 'fusion_reactor',
    name: 'Fusion Reactor',
    short: 'FUS',
    category: 'core',
    costCredits: 620,
    costOres: { titanium: 8, helium3: 4 },
    buildTime: 84,
    maxHp: 170,
    powerDelta: 75,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'fusion_reactor',
    description: 'High-output +75 MW plasma core. Essential for shields, silos, and heavy defense grids.',
    color: '#52e09b',
  },
  antimatter_core: {
    id: 'antimatter_core',
    name: 'Antimatter Plant',
    short: 'AMC',
    category: 'core',
    costCredits: 1350,
    costOres: { tantalum: 8, uranium: 6, helium3: 6 },
    buildTime: 120,
    maxHp: 210,
    powerDelta: 165,
    upkeepCredits: 5,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'antimatter_core',
    description: 'Mk-III +165 MW antimatter containment reactor for fortress mega-colonies.',
    color: '#c084fc',
  },
  habitat_dome: {
    id: 'habitat_dome',
    name: 'Habitat Dome',
    short: 'HAB',
    category: 'core',
    costCredits: 240,
    costOres: { ferrite: 6, silicate: 5 },
    buildTime: 52,
    maxHp: 120,
    powerDelta: -8,
    upkeepCredits: 1,
    housing: 70,
    food: 0,
    shieldCapacity: 0,
    description: 'Pressurized geodesic quarters expanding max colonists by +70 and tax base.',
    color: '#78b8d4',
  },
  hydro_farm: {
    id: 'hydro_farm',
    name: 'Hydroponics Bay',
    short: 'HYD',
    category: 'core',
    costCredits: 220,
    costOres: { silicate: 5 },
    buildTime: 48,
    maxHp: 100,
    powerDelta: -6,
    upkeepCredits: 1,
    housing: 0,
    food: 95,
    shieldCapacity: 0,
    description: 'Closed-loop algae & crop domes supporting +95 colonists and raising morale.',
    color: '#4ce07a',
  },
  repair_bay: {
    id: 'repair_bay',
    name: 'Repair Facility',
    short: 'REP',
    category: 'core',
    costCredits: 300,
    costOres: { ferrite: 6, silicate: 4 },
    buildTime: 52,
    maxHp: 135,
    powerDelta: -10,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Automated drones continuously repair damaged structures over time (stacks with multiple bays).',
    color: '#46d9a8',
  },
  security_hq: {
    id: 'security_hq',
    name: 'Security Center',
    short: 'SEC',
    category: 'core',
    costCredits: 320,
    costOres: { ferrite: 6, titanium: 3 },
    buildTime: 56,
    maxHp: 145,
    powerDelta: -10,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    securityPower: 35,
    description: 'Suppresses colony crime & tax riots, protects tax revenue, and helps catch enemy spies.',
    color: '#60a5fa',
  },
  medical_bay: {
    id: 'medical_bay',
    name: 'Medical Center',
    short: 'MED',
    category: 'core',
    costCredits: 340,
    costOres: { silicate: 6, beryl: 3 },
    buildTime: 58,
    maxHp: 120,
    powerDelta: -9,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    medicalPower: 1,
    description: 'Rapidly cures Xenophage bio-plagues & outbreaks and improves colonist growth & morale.',
    color: '#f472b6',
  },
  ore_mine: {
    id: 'ore_mine',
    name: 'Auto Ore Mine',
    short: 'MINE',
    category: 'economy',
    costCredits: 300,
    costOres: { ferrite: 5 },
    buildTime: 56,
    maxHp: 130,
    powerDelta: -12,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Extracts minerals into local asteroid storage. Place on glowing veins for 2.15× bonus!',
    color: '#e09b3d',
  },
  deep_drill: {
    id: 'deep_drill',
    name: 'Deep-Core Drill',
    short: 'DRIL',
    category: 'economy',
    costCredits: 640,
    costOres: { titanium: 7, tantalum: 4 },
    buildTime: 82,
    maxHp: 170,
    powerDelta: -22,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'deep_drill',
    description: 'Mk-II laser bore rig extracting at 2.2× Auto Mine rate (and 2.15× on glowing veins).',
    color: '#fb923c',
  },
  ore_refinery: {
    id: 'ore_refinery',
    name: 'Ore Refinery',
    short: 'REF',
    category: 'economy',
    costCredits: 480,
    costOres: { ferrite: 8, titanium: 5 },
    buildTime: 72,
    maxHp: 150,
    powerDelta: -16,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'ore_refinery',
    description: 'Boosts extraction output of all mines & drills on this asteroid by +45%.',
    color: '#f0b84b',
  },
  ore_silo: {
    id: 'ore_silo',
    name: 'Ore Storage Silo',
    short: 'STOR',
    category: 'economy',
    costCredits: 210,
    costOres: { ferrite: 6 },
    buildTime: 40,
    maxHp: 140,
    powerDelta: -4,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    storageCapacity: 240,
    description: 'Expands local asteroid ore storage capacity by +240 units for mining depots & yards.',
    color: '#d97706',
  },
  defense_laser: {
    id: 'defense_laser',
    name: 'Point-Defense Laser',
    short: 'LAS',
    category: 'military',
    costCredits: 340,
    costOres: { titanium: 5, silicate: 4 },
    buildTime: 56,
    maxHp: 110,
    powerDelta: -14,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Automatically shoots down descending warheads above the surface and fires on raiding fleets.',
    color: '#e85d5d',
  },
  flak_battery: {
    id: 'flak_battery',
    name: 'Heavy Flak Battery',
    short: 'FLAK',
    category: 'military',
    costCredits: 680,
    costOres: { titanium: 8, tantalum: 5 },
    buildTime: 78,
    maxHp: 165,
    powerDelta: -22,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'flak_battery',
    description: 'Rapid-fire burst flak cannon hitting up to 2 descending missiles or raiders per volley.',
    color: '#f97316',
  },
  shield_gen: {
    id: 'shield_gen',
    name: 'Aegis Shield Gen',
    short: 'SHD',
    category: 'military',
    costCredits: 660,
    costOres: { titanium: 8, xenoCrystal: 3 },
    buildTime: 92,
    maxHp: 160,
    powerDelta: -26,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 220,
    requiresBlueprint: 'shield_gen',
    description: 'Projects a 220 HP rechargeable planetary shield dome absorbing missile and orbital damage.',
    color: '#4da6ff',
  },
  sensor_array: {
    id: 'sensor_array',
    name: 'Deep-Space Sensor',
    short: 'SENS',
    category: 'military',
    costCredits: 420,
    costOres: { silicate: 6, beryl: 4 },
    buildTime: 64,
    maxHp: 115,
    powerDelta: -14,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    sensorRange: 220,
    requiresBlueprint: 'sensor_array',
    description: 'Expands Sector Map radar coverage by +220u and pierces enemy cloaked fleets & stealth missiles.',
    color: '#22d3ee',
  },
  cloak_gen: {
    id: 'cloak_gen',
    name: 'Cloaking Field',
    short: 'CLK',
    category: 'special',
    costCredits: 820,
    costOres: { beryl: 7, xenoCrystal: 3 },
    buildTime: 96,
    maxHp: 130,
    powerDelta: -30,
    upkeepCredits: 4,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    cloakPower: 1,
    requiresBlueprint: 'cloak_gen',
    uniquePerAsteroid: true,
    description: 'Cloaks outbound fleets launched from this rock and masks colony defenses from enemy recon.',
    color: '#818cf8',
  },
  missile_silo: {
    id: 'missile_silo',
    name: 'Missile Silo',
    short: 'SILO',
    category: 'military',
    costCredits: 460,
    costOres: { ferrite: 8, titanium: 6 },
    buildTime: 72,
    maxHp: 140,
    powerDelta: -15,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Fabricates and launches modular missile waves across the sector.',
    color: '#ff7043',
  },
  shipyard: {
    id: 'shipyard',
    name: 'Orbital Shipyard',
    short: 'YARD',
    category: 'military',
    costCredits: 520,
    costOres: { ferrite: 10, titanium: 6 },
    buildTime: 84,
    maxHp: 165,
    powerDelta: -18,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Constructs Scouts, Cargo Freighters, Colony Transports, Interceptors, Bombers, Frigates, Cruisers & Assault Pods.',
    color: '#5ec8f2',
  },
  troop_barracks: {
    id: 'troop_barracks',
    name: 'Marine Barracks',
    short: 'BRK',
    category: 'military',
    costCredits: 460,
    costOres: { ferrite: 8, titanium: 5 },
    buildTime: 68,
    maxHp: 180,
    powerDelta: -12,
    upkeepCredits: 2,
    housing: 20,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'troop_barracks',
    description: 'Fortifies colony against enemy Marine boarding and unlocks Marine Assault Pods in local Shipyards.',
    color: '#10b981',
  },
  spy_uplink: {
    id: 'spy_uplink',
    name: 'Subspace Intel Array',
    short: 'SPY',
    category: 'special',
    costCredits: 580,
    costOres: { silicate: 8, beryl: 4, helium3: 3 },
    buildTime: 78,
    maxHp: 120,
    powerDelta: -16,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'spy_uplink',
    uniquePerAsteroid: true,
    description: 'Supports undercover Spy agents, boosts covert op odds, and protects against enemy infiltration.',
    color: '#b085f5',
  },
  asteroid_engine: {
    id: 'asteroid_engine',
    name: 'Mass-Driver Engine',
    short: 'ENG',
    category: 'special',
    costCredits: 840,
    costOres: { titanium: 12, helium3: 8 },
    buildTime: 100,
    maxHp: 190,
    powerDelta: -28,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'asteroid_engine',
    uniquePerAsteroid: true,
    description: 'Propels this entire asteroid across the sector! Use to reposition or ram rival rocks.',
    color: '#f59e0b',
  },
  trade_beacon: {
    id: 'trade_beacon',
    name: 'TetraCorp Relay',
    short: 'TRD',
    category: 'special',
    costCredits: 440,
    costOres: { silicate: 7, xenoCrystal: 2 },
    buildTime: 64,
    maxHp: 120,
    powerDelta: -10,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'trade_beacon',
    uniquePerAsteroid: true,
    description: 'Speeds up TetraCorp freighters by +15% and improves ore sell prices by +8%.',
    color: '#34d399',
  },
};

export interface ChassisDefinition {
  id: MissileChassis;
  name: string;
  short: string;
  extraCredits: number;
  maxRange: number; // 0 = unlimited
  bonusHp: number;
  speedMult: number;
  cloaked: boolean;
  requiresBlueprint?: BlueprintId;
  description: string;
}

export const CHASSIS_LIST: MissileChassis[] = ['standard', 'long_range', 'stealth'];

export const MISSILE_CHASSIS: Record<MissileChassis, ChassisDefinition> = {
  standard: {
    id: 'standard',
    name: 'Standard Booster',
    short: 'STD',
    extraCredits: 0,
    maxRange: 920,
    bonusHp: 0,
    speedMult: 1.0,
    cloaked: false,
    description: 'Standard tactical thruster (920u range, no surcharge).',
  },
  long_range: {
    id: 'long_range',
    name: 'Heavy Long-Range',
    short: 'H-LR',
    extraCredits: 80,
    maxRange: 0,
    bonusHp: 1,
    speedMult: 0.92,
    cloaked: false,
    requiresBlueprint: 'heavy_chassis',
    description: 'Unlimited sector range & +1 armored HP against Point-Defense Lasers (+80 Cr/missile).',
  },
  stealth: {
    id: 'stealth',
    name: 'Stealth Chassis',
    short: 'STL',
    extraCredits: 120,
    maxRange: 1350,
    bonusHp: 0,
    speedMult: 1.08,
    cloaked: true,
    requiresBlueprint: 'stealth_chassis',
    description: 'Radar-absorbing hull invisible outside deep Sensor Arrays until surface descent (+120 Cr/missile).',
  },
};

export interface WarheadDefinition {
  id: WarheadType;
  name: string;
  short: string;
  costCredits: number;
  costOres: Partial<OreBag>;
  buildTime: number;
  speed: number; // sector units/sec (classic calm pace)
  damage: number;
  empSeconds: number;
  craterCount: number;
  plagueSeconds?: number;
  unrestSpike?: number;
  veinDamage?: boolean;
  hp: number;
  color: string;
  requiresBlueprint?: BlueprintId;
  description: string;
}

export const WARHEADS: Record<WarheadType, WarheadDefinition> = {
  standard: {
    id: 'standard',
    name: 'Kestrel HE Missile',
    short: 'HE',
    costCredits: 130,
    costOres: { ferrite: 4, titanium: 2 },
    buildTime: 32,
    speed: 13,
    damage: 95,
    empSeconds: 0,
    craterCount: 0,
    hp: 1,
    color: '#f0a830',
    description: 'Conventional warhead effective against light defenses and buildings.',
  },
  emp: {
    id: 'emp',
    name: 'Arc-Pulse EMP',
    short: 'EMP',
    costCredits: 220,
    costOres: { silicate: 5, helium3: 3 },
    buildTime: 48,
    speed: 12,
    damage: 35,
    empSeconds: 60,
    craterCount: 0,
    hp: 2,
    color: '#38d6f0',
    requiresBlueprint: 'emp_warhead',
    description: 'Strips shields and disables power/lasers on target colony for 60s.',
  },
  cluster: {
    id: 'cluster',
    name: 'Hydra Cluster',
    short: 'CLU',
    costCredits: 280,
    costOres: { titanium: 6, helium3: 2 },
    buildTime: 60,
    speed: 11,
    damage: 145,
    empSeconds: 0,
    craterCount: 1,
    hp: 3,
    color: '#ff7043',
    requiresBlueprint: 'cluster_warhead',
    description: 'Armored MIRV bus that shrugs off point-defense and damages multiple buildings.',
  },
  nuclear: {
    id: 'nuclear',
    name: 'Nova Thermonuclear',
    short: 'NUK',
    costCredits: 440,
    costOres: { titanium: 6, uranium: 5 },
    buildTime: 80,
    speed: 9.5,
    damage: 280,
    empSeconds: 24,
    craterCount: 2,
    hp: 3,
    color: '#ff4252',
    requiresBlueprint: 'nuclear_warhead',
    description: 'Devastating fission-fusion warhead. Craters surface tiles and causes diplomatic shock.',
  },
  bio_plague: {
    id: 'bio_plague',
    name: 'Xenophage Bio-Pod',
    short: 'BIO',
    costCredits: 320,
    costOres: { silicate: 4, beryl: 3, xenoCrystal: 1 },
    buildTime: 64,
    speed: 11.5,
    damage: 25,
    empSeconds: 0,
    craterCount: 0,
    plagueSeconds: 180,
    hp: 2,
    color: '#a3e635',
    requiresBlueprint: 'bio_warhead',
    description: 'Infects enemy colonists with lethal Xenophage plague (only cured by a Medical Center).',
  },
  subverter: {
    id: 'subverter',
    name: 'Subverter Psy-Pod',
    short: 'SUB',
    costCredits: 290,
    costOres: { silicate: 5, beryl: 4 },
    buildTime: 56,
    speed: 12.5,
    damage: 15,
    empSeconds: 0,
    craterCount: 0,
    unrestSpike: 55,
    hp: 2,
    color: '#c084fc',
    requiresBlueprint: 'subverter_warhead',
    description: 'Broadcasts subversive signals spiking crime (+55), slashing morale (-40), and risking revolt.',
  },
  seismic: {
    id: 'seismic',
    name: 'Seismic Core-Buster',
    short: 'SEI',
    costCredits: 420,
    costOres: { titanium: 6, tantalum: 5 },
    buildTime: 76,
    speed: 10,
    damage: 190,
    empSeconds: 0,
    craterCount: 3,
    veinDamage: true,
    hp: 3,
    color: '#f59e0b',
    requiresBlueprint: 'seismic_warhead',
    description: 'Deep tectonic penetrator that craters 3 tiles and collapses enemy ore mines & deposits.',
  },
};

export interface ShipDefinition {
  id: ShipClass;
  name: string;
  short: string;
  costCredits: number;
  costOres: Partial<OreBag>;
  buildTime: number; // seconds at 1x
  speed: number; // sector units/sec
  hp: number;
  attack: number;
  cargoCapacity?: number;
  sensorRange?: number;
  canCapture?: boolean;
  antiSurfaceBonus?: number;
  requiresBlueprint?: BlueprintId;
  requiresBuilding?: BuildingType;
  description: string;
}

export const SHIPS: Record<ShipClass, ShipDefinition> = {
  scout: {
    id: 'scout',
    name: 'Scout Probe',
    short: 'SCT',
    costCredits: 110,
    costOres: { silicate: 3 },
    buildTime: 44,
    speed: 16,
    hp: 26,
    attack: 5,
    sensorRange: 160,
    description: 'Fast recon drone. Scans unknown asteroids and extends mobile radar coverage in flight.',
  },
  freighter: {
    id: 'freighter',
    name: 'Cargo Freighter',
    short: 'FRT',
    costCredits: 190,
    costOres: { ferrite: 6, silicate: 3 },
    buildTime: 52,
    speed: 12,
    hp: 55,
    attack: 4,
    cargoCapacity: 80,
    description: 'Automated or manual ore hauler (80u capacity) shuttling minerals between Exporter rocks & Depots.',
  },
  colony_ship: {
    id: 'colony_ship',
    name: 'Colony Transport',
    short: 'COL',
    costCredits: 340,
    costOres: { ferrite: 8, silicate: 6 },
    buildTime: 96,
    speed: 9.5,
    hp: 75,
    attack: 6,
    description: 'Carries prefab Command Hub & colonists to establish new colonies on neutral asteroids.',
  },
  interceptor: {
    id: 'interceptor',
    name: 'Viper Interceptor',
    short: 'INT',
    costCredits: 220,
    costOres: { ferrite: 5, titanium: 5 },
    buildTime: 76,
    speed: 13.5,
    hp: 65,
    attack: 28,
    description: 'Agile air-superiority fighter for orbital dogfights, deep-space interception, and escorting wings.',
  },
  bomber: {
    id: 'bomber',
    name: 'Valkyrie Bomber',
    short: 'BMB',
    costCredits: 340,
    costOres: { titanium: 7, helium3: 3 },
    buildTime: 96,
    speed: 11,
    hp: 95,
    attack: 44,
    antiSurfaceBonus: 1.65,
    requiresBlueprint: 'bomber_hull',
    description: 'Heavy strike bomber dealing +65% damage against planetary shields & surface fortifications.',
  },
  frigate: {
    id: 'frigate',
    name: 'Aegis Assault Frigate',
    short: 'FRG',
    costCredits: 480,
    costOres: { titanium: 10, helium3: 4 },
    buildTime: 140,
    speed: 10.5,
    hp: 185,
    attack: 72,
    requiresBlueprint: 'frigate_hull',
    description: 'Balanced capital warship capable of breaking heavy orbital garrisons and planetary shields.',
  },
  cruiser: {
    id: 'cruiser',
    name: 'Sovereign Cruiser',
    short: 'CRS',
    costCredits: 880,
    costOres: { titanium: 14, tantalum: 8, helium3: 6 },
    buildTime: 190,
    speed: 8.8,
    hp: 360,
    attack: 145,
    antiSurfaceBonus: 1.35,
    requiresBlueprint: 'cruiser_hull',
    description: 'Massive dreadnought warship dominating deep-space engagements and orbital sieges.',
  },
  assault_pod: {
    id: 'assault_pod',
    name: 'Marine Assault Pod',
    short: 'MAR',
    costCredits: 260,
    costOres: { ferrite: 6, titanium: 5 },
    buildTime: 72,
    speed: 11.5,
    hp: 90,
    attack: 16,
    canCapture: true,
    requiresBlueprint: 'troop_barracks',
    requiresBuilding: 'troop_barracks',
    description: 'Armored marine boarding craft. Include in an attack fleet to CAPTURE enemy colonies intact!',
  },
};

export interface BlueprintDefinition {
  id: BlueprintId;
  name: string;
  costCredits: number;
  category: 'Economy' | 'Defense' | 'Ordnance' | 'Special';
  description: string;
}

export const BLUEPRINTS: Record<BlueprintId, BlueprintDefinition> = {
  fusion_reactor: {
    id: 'fusion_reactor',
    name: 'Fusion Reactor Mk-II',
    costCredits: 650,
    category: 'Economy',
    description: 'Unlocks +75 MW Fusion Reactors for high-density colonies.',
  },
  antimatter_core: {
    id: 'antimatter_core',
    name: 'Antimatter Containment',
    costCredits: 1400,
    category: 'Economy',
    description: 'Unlocks Mk-III +165 MW Antimatter Plants for fortress colonies.',
  },
  ore_refinery: {
    id: 'ore_refinery',
    name: 'Automated Ore Refinery',
    costCredits: 600,
    category: 'Economy',
    description: 'Unlocks Ore Refineries (+45% asteroid mining output).',
  },
  deep_drill: {
    id: 'deep_drill',
    name: 'Deep-Core Laser Drill',
    costCredits: 850,
    category: 'Economy',
    description: 'Unlocks Mk-II Deep-Core Drills extracting at 2.2× normal mine speed.',
  },
  trade_beacon: {
    id: 'trade_beacon',
    name: 'TetraCorp Mass-Relay',
    costCredits: 550,
    category: 'Economy',
    description: 'Unlocks Trade Relays (faster convoys & +8% ore prices).',
  },
  shield_gen: {
    id: 'shield_gen',
    name: 'Aegis Shield Matrix',
    costCredits: 850,
    category: 'Defense',
    description: 'Unlocks rechargeable colony-wide energy shield generators.',
  },
  flak_battery: {
    id: 'flak_battery',
    name: 'Heavy Flak Turrets',
    costCredits: 820,
    category: 'Defense',
    description: 'Unlocks multi-target Flak Batteries to shred incoming missile waves.',
  },
  sensor_array: {
    id: 'sensor_array',
    name: 'Deep-Space Sensor Grid',
    costCredits: 620,
    category: 'Defense',
    description: 'Unlocks Sensor Arrays (+220u radar radius & stealth detection).',
  },
  cloak_gen: {
    id: 'cloak_gen',
    name: 'Phase Cloaking Matrix',
    costCredits: 1050,
    category: 'Special',
    description: 'Unlocks Cloaking Fields that hide outbound fleets and colony defenses.',
  },
  emp_warhead: {
    id: 'emp_warhead',
    name: 'Arc-Pulse EMP Warhead',
    costCredits: 700,
    category: 'Ordnance',
    description: 'Unlocks EMP missiles that disable enemy shields and lasers.',
  },
  cluster_warhead: {
    id: 'cluster_warhead',
    name: 'Hydra Cluster MIRV',
    costCredits: 900,
    category: 'Ordnance',
    description: 'Unlocks armored multi-target cluster warheads.',
  },
  nuclear_warhead: {
    id: 'nuclear_warhead',
    name: 'Nova Thermonuclear',
    costCredits: 1250,
    category: 'Ordnance',
    description: 'Unlocks heavy nuclear warheads capable of cratering colonies.',
  },
  bio_warhead: {
    id: 'bio_warhead',
    name: 'Xenophage Bio-Warhead',
    costCredits: 950,
    category: 'Ordnance',
    description: 'Unlocks biological plague warheads bypassing shields to decimate enemy colonists.',
  },
  subverter_warhead: {
    id: 'subverter_warhead',
    name: 'Subverter Psy-Warhead',
    costCredits: 880,
    category: 'Ordnance',
    description: 'Unlocks propaganda pods that spike enemy crime, trigger riots, and tank morale.',
  },
  seismic_warhead: {
    id: 'seismic_warhead',
    name: 'Seismic Core-Buster',
    costCredits: 1150,
    category: 'Ordnance',
    description: 'Unlocks tectonic warheads that crater terrain and collapse enemy mines.',
  },
  heavy_chassis: {
    id: 'heavy_chassis',
    name: 'Heavy Long-Range Chassis',
    costCredits: 780,
    category: 'Ordnance',
    description: 'Unlocks unlimited-range +1 HP missile boosters in the Salvo Composer.',
  },
  stealth_chassis: {
    id: 'stealth_chassis',
    name: 'Stealth Missile Chassis',
    costCredits: 960,
    category: 'Ordnance',
    description: 'Unlocks radar-evading Stealth Chassis in the Salvo Composer.',
  },
  bomber_hull: {
    id: 'bomber_hull',
    name: 'Valkyrie Bomber Hull',
    costCredits: 760,
    category: 'Ordnance',
    description: 'Unlocks anti-shield/anti-surface Valkyrie Bombers in Shipyards.',
  },
  frigate_hull: {
    id: 'frigate_hull',
    name: 'Assault Frigate Hull',
    costCredits: 950,
    category: 'Ordnance',
    description: 'Unlocks heavy Aegis Frigates in Orbital Shipyards.',
  },
  cruiser_hull: {
    id: 'cruiser_hull',
    name: 'Sovereign Cruiser Hull',
    costCredits: 1550,
    category: 'Ordnance',
    description: 'Unlocks dreadnought Sovereign Cruisers in Orbital Shipyards.',
  },
  troop_barracks: {
    id: 'troop_barracks',
    name: 'Orbital Marine Corps',
    costCredits: 680,
    category: 'Defense',
    description: 'Unlocks Marine Barracks & Marine Assault Pods required to capture enemy colonies intact.',
  },
  spy_uplink: {
    id: 'spy_uplink',
    name: 'Subspace Intel Array',
    costCredits: 750,
    category: 'Special',
    description: 'Unlocks undercover espionage support and counter-intelligence defense.',
  },
  asteroid_engine: {
    id: 'asteroid_engine',
    name: 'Mass-Driver Thrusters',
    costCredits: 1100,
    category: 'Special',
    description: 'Unlocks engines that propel whole asteroids across the sector!',
  },
};

export interface AdvisorDefinition {
  id: AdvisorId;
  name: string;
  role: string;
  hireCost: number;
  upkeepPerDay: number;
  bonusText: string;
  color: string;
}

// Kept for backward compatibility & mapping to AgentRole
export const ADVISORS: Record<AdvisorId, AdvisorDefinition> = {
  engineer: {
    id: 'engineer',
    name: 'Vance Korr',
    role: 'Chief Engineer',
    hireCost: 650,
    upkeepPerDay: 3,
    bonusText: '+30% construction speed & +35% Repair Facility rate on stationed colony (+10% empire)',
    color: '#38d6d6',
  },
  miner: {
    id: 'miner',
    name: 'Dr. Sera Lin',
    role: 'Geology Director',
    hireCost: 700,
    upkeepPerDay: 4,
    bonusText: '+35% ore extraction on stationed colony (+10% empire)',
    color: '#e09b3d',
  },
  tactician: {
    id: 'tactician',
    name: 'Cmdr. Halvor',
    role: 'Defense Tactician',
    hireCost: 800,
    upkeepPerDay: 4,
    bonusText: '+30% laser/flak intercept & fleet combat power on stationed colony (+10% empire)',
    color: '#e85d5d',
  },
  spymaster: {
    id: 'spymaster',
    name: 'Nyxa Vale',
    role: 'Covert Operative',
    hireCost: 750,
    upkeepPerDay: 4,
    bonusText: 'Can infiltrate enemy colonies undercover for live recon & high-odds covert ops',
    color: '#b085f5',
  },
  broker: {
    id: 'broker',
    name: 'Milo Trent',
    role: 'TetraCorp Envoy',
    hireCost: 600,
    upkeepPerDay: 3,
    bonusText: '+18% ore sale prices, faster convoys & better alien diplomacy odds',
    color: '#4ce07a',
  },
};

export interface AgentRoleInfo {
  id: AgentRole;
  label: string;
  short: string;
  color: string;
  effectText: string;
}

export const AGENT_ROLES: Record<AgentRole, AgentRoleInfo> = {
  engineer: {
    id: 'engineer',
    label: 'Chief Engineer',
    short: 'ENG',
    color: '#38d6d6',
    effectText: 'Station on a colony for +15%/lvl build & shipyard speed + +20%/lvl repair rate.',
  },
  geologist: {
    id: 'geologist',
    label: 'Lead Geologist',
    short: 'GEO',
    color: '#e09b3d',
    effectText: 'Station on a mining rock for +18%/lvl ore extraction across all mines & drills.',
  },
  tactician: {
    id: 'tactician',
    label: 'Fleet Tactician',
    short: 'TAC',
    color: '#e85d5d',
    effectText: 'Station on a fortress for +12%/lvl laser/flak fire rate & +10%/lvl orbital combat power.',
  },
  spy: {
    id: 'spy',
    label: 'Covert Agent',
    short: 'SPY',
    color: '#b085f5',
    effectText: 'Infiltrate enemy asteroids undercover for live intel and direct sabotage/heist operations.',
  },
  diplomat: {
    id: 'diplomat',
    label: 'Trade Envoy',
    short: 'DIP',
    color: '#4ce07a',
    effectText: 'Boosts TetraCorp & alien trade prices (+6%/lvl) and diplomatic proposal acceptance.',
  },
  governor: {
    id: 'governor',
    label: 'Colony Governor',
    short: 'GOV',
    color: '#60a5fa',
    effectText: 'Station on a colony for -12%/lvl crime, +8 morale, and +10%/lvl tax revenue.',
  },
};

export interface AgentTemplate {
  name: string;
  role: AgentRole;
  skill: number;
  hireCost: number;
  upkeepPerDay: number;
}

export const INITIAL_AGENT_POOL: AgentTemplate[] = [
  { name: 'Vance Korr', role: 'engineer', skill: 3, hireCost: 580, upkeepPerDay: 3 },
  { name: 'Maren Solis', role: 'engineer', skill: 2, hireCost: 390, upkeepPerDay: 2 },
  { name: 'Dr. Sera Lin', role: 'geologist', skill: 3, hireCost: 620, upkeepPerDay: 3 },
  { name: 'Kaelen Voss', role: 'geologist', skill: 2, hireCost: 420, upkeepPerDay: 2 },
  { name: 'Cmdr. Halvor', role: 'tactician', skill: 3, hireCost: 700, upkeepPerDay: 4 },
  { name: 'Lt. Zara Chen', role: 'tactician', skill: 2, hireCost: 460, upkeepPerDay: 2 },
  { name: 'Nyxa Vale', role: 'spy', skill: 4, hireCost: 780, upkeepPerDay: 4 },
  { name: 'Rook Sterling', role: 'spy', skill: 2, hireCost: 440, upkeepPerDay: 2 },
  { name: 'Milo Trent', role: 'diplomat', skill: 3, hireCost: 560, upkeepPerDay: 3 },
  { name: 'Elara Thorne', role: 'governor', skill: 3, hireCost: 540, upkeepPerDay: 3 },
  { name: 'Jorin Vance', role: 'governor', skill: 2, hireCost: 360, upkeepPerDay: 2 },
  { name: 'Sable Kestrel', role: 'spy', skill: 3, hireCost: 600, upkeepPerDay: 3 },
];

export interface EspionageOpDefinition {
  id: EspionageOpType;
  name: string;
  costCredits: number;
  baseSuccess: number;
  detectChance: number;
  description: string;
}

export const ESPIONAGE_OPS: Record<EspionageOpType, EspionageOpDefinition> = {
  recon: {
    id: 'recon',
    name: 'Deep Telemetry Tap',
    costCredits: 160,
    baseSuccess: 0.82,
    detectChance: 0.2,
    description: 'Reveals target asteroid layout, shields, and stationed fleet for 90 days.',
  },
  sabotage_power: {
    id: 'sabotage_power',
    name: 'Grid Overload',
    costCredits: 320,
    baseSuccess: 0.62,
    detectChance: 0.42,
    description: 'Triggers a 45s EMP blackout and drains shields on target asteroid.',
  },
  steal_credits: {
    id: 'steal_credits',
    name: 'Siphon Ledger',
    costCredits: 280,
    baseSuccess: 0.65,
    detectChance: 0.4,
    description: 'Embezzles 350–750 Cr directly from the target faction treasury.',
  },
  steal_blueprint: {
    id: 'steal_blueprint',
    name: 'Exfiltrate Blueprint',
    costCredits: 460,
    baseSuccess: 0.48,
    detectChance: 0.55,
    description: 'Steals an unowned technology blueprint from rival research banks.',
  },
  incite_unrest: {
    id: 'incite_unrest',
    name: 'Foment Mutiny',
    costCredits: 360,
    baseSuccess: 0.58,
    detectChance: 0.45,
    description: 'Spikes enemy crime (+45), cripples morale (-35), and damages random structures.',
  },
};

export interface RockTypeConfig {
  id: RockType;
  name: string;
  surfaceColor: string;
  edgeColor: string;
  highlightColor: string;
  oreWeights: OreBag;
}

export const ROCK_TYPES: Record<RockType, RockTypeConfig> = {
  metallic: {
    id: 'metallic',
    name: 'Ferric Metallic',
    surfaceColor: '#4c515c',
    edgeColor: '#2e323b',
    highlightColor: '#697180',
    oreWeights: {
      ferrite: 1.7,
      silicate: 0.6,
      titanium: 1.4,
      beryl: 0.45,
      helium3: 0.4,
      tantalum: 1.3,
      uranium: 0.7,
      xenoCrystal: 0.2,
    },
  },
  silicate: {
    id: 'silicate',
    name: 'Silicate Regolith',
    surfaceColor: '#5c554c',
    edgeColor: '#3a342e',
    highlightColor: '#7a7166',
    oreWeights: {
      ferrite: 1.0,
      silicate: 1.8,
      titanium: 0.8,
      beryl: 1.35,
      helium3: 0.8,
      tantalum: 0.55,
      uranium: 0.5,
      xenoCrystal: 0.35,
    },
  },
  carbonaceous: {
    id: 'carbonaceous',
    name: 'Carbon-Ice Drift',
    surfaceColor: '#3d4d52',
    edgeColor: '#243034',
    highlightColor: '#566d74',
    oreWeights: {
      ferrite: 0.8,
      silicate: 1.1,
      titanium: 0.6,
      beryl: 1.0,
      helium3: 1.8,
      tantalum: 0.6,
      uranium: 0.5,
      xenoCrystal: 0.4,
    },
  },
  volcanic: {
    id: 'volcanic',
    name: 'Basalt Igneous',
    surfaceColor: '#583f3d',
    edgeColor: '#362321',
    highlightColor: '#775652',
    oreWeights: {
      ferrite: 1.2,
      silicate: 0.7,
      titanium: 1.3,
      beryl: 0.5,
      helium3: 0.6,
      tantalum: 1.55,
      uranium: 1.7,
      xenoCrystal: 0.45,
    },
  },
  crystalline: {
    id: 'crystalline',
    name: 'Xeno-Crystalline',
    surfaceColor: '#4a435a',
    edgeColor: '#2c2738',
    highlightColor: '#695f80',
    oreWeights: {
      ferrite: 0.6,
      silicate: 1.2,
      titanium: 0.9,
      beryl: 1.65,
      helium3: 1.0,
      tantalum: 0.7,
      uranium: 0.8,
      xenoCrystal: 1.9,
    },
  },
};

export interface FactionTemplate {
  id: FactionId;
  name: string;
  species: string;
  color: string;
  accent: string;
  personality: 'mercantile' | 'hive' | 'raider' | 'shadow' | 'industrial' | 'xenobio' | 'human';
  preferredOre: OreType;
  initialRelation: number;
  bio: string;
}

export const FACTION_TEMPLATES: Record<FactionId, FactionTemplate> = {
  player: {
    id: 'player',
    name: 'TetraCorp Division',
    species: 'Human Colonial Command',
    color: '#38d6d6',
    accent: '#f0a830',
    personality: 'human',
    preferredOre: 'xenoCrystal',
    initialRelation: 100,
    bio: 'Appointed sector governor under TetraCorp charter.',
  },
  rigellian: {
    id: 'rigellian',
    name: 'Rigellian Combine',
    species: 'Rigellian Technocrats',
    color: '#4ce07a',
    accent: '#a4f5bd',
    personality: 'mercantile',
    preferredOre: 'xenoCrystal',
    initialRelation: 18,
    bio: 'Cautious mercantile scholars who prefer trade pacts, strong shields, and measured retaliation.',
  },
  mauna: {
    id: 'mauna',
    name: 'Mauna Brood',
    species: 'Mauna Chitinoid Hive',
    color: '#d9a441',
    accent: '#ffe082',
    personality: 'hive',
    preferredOre: 'helium3',
    initialRelation: -10,
    bio: 'Territorial hive colonists that rapidly claim nearby rocks and resent encroaching neighbors.',
  },
  brak: {
    id: 'brak',
    name: 'Brak Warclan',
    species: 'Brak Marauders',
    color: '#ef5350',
    accent: '#ff9e80',
    personality: 'raider',
    preferredOre: 'uranium',
    initialRelation: -32,
    bio: 'Aggressive missile-happy raiders who demand tribute and respect only overwhelming firepower.',
  },
  vexari: {
    id: 'vexari',
    name: 'Vexari Syndicate',
    species: 'Vexari Shadow Brokers',
    color: '#b085f5',
    accent: '#e0c6ff',
    personality: 'shadow',
    preferredOre: 'beryl',
    initialRelation: -4,
    bio: 'Elusive stealth & espionage specialists who smile during treaties while infiltrating your colonies.',
  },
  krellian: {
    id: 'krellian',
    name: 'Krellian Dominion',
    species: 'Krellian Foundry Guild',
    color: '#fb923c',
    accent: '#fed7aa',
    personality: 'industrial',
    preferredOre: 'tantalum',
    initialRelation: -6,
    bio: 'Relentless heavy industrialists fielding Deep-Core Drills, Cruisers, and Seismic Core-Busters.',
  },
  zephyri: {
    id: 'zephyri',
    name: 'Zephyri Enclave',
    species: 'Zephyri Xenobiologists',
    color: '#2dd4bf',
    accent: '#99f6e4',
    personality: 'xenobio',
    preferredOre: 'silicate',
    initialRelation: 10,
    bio: 'Aloof bio-engineers who trade rare tech when respected—and deploy Xenophage Bio-Pods when provoked.',
  },
};

export const AI_FACTION_IDS: FactionId[] = [
  'rigellian',
  'mauna',
  'brak',
  'vexari',
  'krellian',
  'zephyri',
];

export const ALL_FACTION_IDS: FactionId[] = ['player', ...AI_FACTION_IDS];
