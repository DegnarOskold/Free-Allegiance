import type {
  AdvisorId,
  BlueprintId,
  BuildingType,
  EspionageOpType,
  FactionId,
  OreBag,
  OreType,
  RockType,
  ShipClass,
  WarheadType,
} from '../types/game';

export const GAME_VERSION = 1;
export const SECONDS_PER_DAY = 2;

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
  'helium3',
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
    description: 'Structural alloy base used across colony hulls and basic frames.',
  },
  silicate: {
    id: 'silicate',
    name: 'Silicate Quartz',
    short: 'SI',
    color: '#6ec6d9',
    basePrice: 18,
    minPrice: 11,
    maxPrice: 28,
    description: 'Essential for habitat glass, optics, and solar collector grids.',
  },
  titanium: {
    id: 'titanium',
    name: 'Titanium Vein',
    short: 'TI',
    color: '#9db4cc',
    basePrice: 32,
    minPrice: 20,
    maxPrice: 48,
    description: 'High-strength military alloy for warships, silos, and turrets.',
  },
  helium3: {
    id: 'helium3',
    name: 'Helium-3 Gas',
    short: 'HE3',
    color: '#5fe39b',
    basePrice: 45,
    minPrice: 28,
    maxPrice: 68,
    description: 'Clean fusion fuel powering reactors and mass-driver thrusters.',
  },
  uranium: {
    id: 'uranium',
    name: 'Enriched Uranium',
    short: 'U235',
    color: '#e5e04f',
    basePrice: 72,
    minPrice: 46,
    maxPrice: 108,
    description: 'Fissile isotope required for nuclear payloads and heavy munitions.',
  },
  xenoCrystal: {
    id: 'xenoCrystal',
    name: 'Xeno-Crystal',
    short: 'XCR',
    color: '#f08b36',
    basePrice: 145,
    minPrice: 95,
    maxPrice: 220,
    description: 'Rare resonant lattice prized by TetraCorp and Aegis shield engineers.',
  },
};

export function emptyOreBag(): OreBag {
  return {
    ferrite: 0,
    silicate: 0,
    titanium: 0,
    helium3: 0,
    uranium: 0,
    xenoCrystal: 0,
  };
}

export interface BuildingDefinition {
  id: BuildingType;
  name: string;
  short: string;
  category: 'core' | 'economy' | 'military' | 'special';
  costCredits: number;
  costOres: Partial<OreBag>;
  buildTime: number; // seconds
  maxHp: number;
  powerDelta: number; // + produces, - consumes
  upkeepCredits: number; // credits per day
  housing: number;
  food: number;
  shieldCapacity: number;
  requiresBlueprint?: BlueprintId;
  requiresVein?: boolean;
  uniquePerAsteroid?: boolean;
  description: string;
  color: string;
}

export const BUILDING_ORDER: BuildingType[] = [
  'solar_array',
  'fusion_reactor',
  'habitat_dome',
  'hydro_farm',
  'repair_bay',
  'ore_mine',
  'ore_refinery',
  'defense_laser',
  'shield_gen',
  'missile_silo',
  'shipyard',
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
    maxHp: 350,
    powerDelta: 15,
    upkeepCredits: 0,
    housing: 40,
    food: 45,
    shieldCapacity: 25,
    uniquePerAsteroid: true,
    description: 'Central colony core. Provides baseline power, life support, and storage.',
    color: '#38d6d6',
  },
  solar_array: {
    id: 'solar_array',
    name: 'Solar Collector',
    short: 'SOL',
    category: 'core',
    costCredits: 180,
    costOres: { silicate: 4 },
    buildTime: 22,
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
    buildTime: 42,
    maxHp: 170,
    powerDelta: 75,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'fusion_reactor',
    description: 'High-output +75 MW plasma core. Essential for heavy shields and silos.',
    color: '#52e09b',
  },
  habitat_dome: {
    id: 'habitat_dome',
    name: 'Habitat Dome',
    short: 'HAB',
    category: 'core',
    costCredits: 240,
    costOres: { ferrite: 6, silicate: 5 },
    buildTime: 26,
    maxHp: 120,
    powerDelta: -8,
    upkeepCredits: 1,
    housing: 70,
    food: 0,
    shieldCapacity: 0,
    description: 'Pressurized geodesic quarters expanding max colonists by +70 and tax income.',
    color: '#78b8d4',
  },
  hydro_farm: {
    id: 'hydro_farm',
    name: 'Hydroponics Bay',
    short: 'HYD',
    category: 'core',
    costCredits: 220,
    costOres: { silicate: 5 },
    buildTime: 24,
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
    buildTime: 26,
    maxHp: 135,
    powerDelta: -10,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Automated repair drones continuously restore damaged colony structures over time (stacks with multiple bays).',
    color: '#46d9a8',
  },
  ore_mine: {
    id: 'ore_mine',
    name: 'Auto Ore Mine',
    short: 'MINE',
    category: 'economy',
    costCredits: 300,
    costOres: { ferrite: 5 },
    buildTime: 28,
    maxHp: 140,
    powerDelta: -10,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Deep-crust extractor. Place on glowing ore veins for 2x bonus yield!',
    color: '#e09b3d',
  },
  ore_refinery: {
    id: 'ore_refinery',
    name: 'Ore Refinery',
    short: 'REF',
    category: 'economy',
    costCredits: 580,
    costOres: { ferrite: 10, titanium: 5 },
    buildTime: 38,
    maxHp: 165,
    powerDelta: -18,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'ore_refinery',
    description: 'Boosts all ore extraction on this asteroid by +45% (stacks up to 2x).',
    color: '#f0b84a',
  },
  defense_laser: {
    id: 'defense_laser',
    name: 'Point-Defense Laser',
    short: 'LAS',
    category: 'military',
    costCredits: 380,
    costOres: { titanium: 5, silicate: 4 },
    buildTime: 28,
    maxHp: 145,
    powerDelta: -14,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Automated twin-beam turret that intercepts incoming missiles and fires at attacking ships.',
    color: '#e85d5d',
  },
  shield_gen: {
    id: 'shield_gen',
    name: 'Aegis Shield Gen',
    short: 'SHD',
    category: 'military',
    costCredits: 680,
    costOres: { titanium: 8, xenoCrystal: 2 },
    buildTime: 46,
    maxHp: 150,
    powerDelta: -26,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 140,
    requiresBlueprint: 'shield_gen',
    description: 'Projects a rechargeable colony-wide energy barrier absorbing +140 damage.',
    color: '#38d6f0',
  },
  missile_silo: {
    id: 'missile_silo',
    name: 'Missile Silo',
    short: 'SILO',
    category: 'military',
    costCredits: 460,
    costOres: { ferrite: 8, titanium: 6 },
    buildTime: 34,
    maxHp: 170,
    powerDelta: -14,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    description: 'Fabricates and launches long-range warheads across the sector.',
    color: '#f07138',
  },
  shipyard: {
    id: 'shipyard',
    name: 'Orbital Shipyard',
    short: 'YARD',
    category: 'military',
    costCredits: 540,
    costOres: { ferrite: 10, titanium: 8 },
    buildTime: 40,
    maxHp: 190,
    powerDelta: -20,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    uniquePerAsteroid: true,
    description: 'Constructs Scout Probes, Colony Transports, Interceptors, and Frigates.',
    color: '#8da8c8',
  },
  spy_uplink: {
    id: 'spy_uplink',
    name: 'Subspace Intel Array',
    short: 'SPY',
    category: 'special',
    costCredits: 520,
    costOres: { silicate: 8, titanium: 4 },
    buildTime: 36,
    maxHp: 120,
    powerDelta: -16,
    upkeepCredits: 2,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'spy_uplink',
    uniquePerAsteroid: true,
    description: 'Unlocks deep espionage ops, expands intel range, and counters enemy spies.',
    color: '#b085f5',
  },
  asteroid_engine: {
    id: 'asteroid_engine',
    name: 'Mass-Driver Engine',
    short: 'ENG',
    category: 'special',
    costCredits: 760,
    costOres: { titanium: 10, helium3: 8 },
    buildTime: 50,
    maxHp: 210,
    powerDelta: -24,
    upkeepCredits: 3,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'asteroid_engine',
    uniquePerAsteroid: true,
    description: 'Steers this entire asteroid! Reposition colonies or ram enemy rocks for devastating impact.',
    color: '#ff9640',
  },
  trade_beacon: {
    id: 'trade_beacon',
    name: 'TetraCorp Relay',
    short: 'TRD',
    category: 'special',
    costCredits: 480,
    costOres: { silicate: 8, xenoCrystal: 1 },
    buildTime: 32,
    maxHp: 130,
    powerDelta: -10,
    upkeepCredits: 1,
    housing: 0,
    food: 0,
    shieldCapacity: 0,
    requiresBlueprint: 'trade_beacon',
    uniquePerAsteroid: true,
    description: 'Speeds up TetraCorp supply convoys by 15% and raises ore sale values by +8%.',
    color: '#f0d048',
  },
};

export interface WarheadDefinition {
  id: WarheadType;
  name: string;
  short: string;
  costCredits: number;
  costOres: Partial<OreBag>;
  buildTime: number;
  speed: number; // sector units/sec
  damage: number;
  empSeconds: number;
  craterCount: number;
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
    buildTime: 16,
    speed: 22,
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
    buildTime: 24,
    speed: 20,
    damage: 35,
    empSeconds: 45,
    craterCount: 0,
    hp: 2,
    color: '#38d6f0',
    requiresBlueprint: 'emp_warhead',
    description: 'Strips shields and disables power/lasers on target colony for 45s.',
  },
  cluster: {
    id: 'cluster',
    name: 'Hydra Cluster',
    short: 'CLU',
    costCredits: 280,
    costOres: { titanium: 6, helium3: 2 },
    buildTime: 30,
    speed: 18,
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
    buildTime: 40,
    speed: 15,
    damage: 280,
    empSeconds: 18,
    craterCount: 2,
    hp: 3,
    color: '#ff4252',
    requiresBlueprint: 'nuclear_warhead',
    description: 'Devastating fission-fusion warhead. Craters surface tiles and causes major diplomatic shock.',
  },
};

export interface ShipDefinition {
  id: ShipClass;
  name: string;
  short: string;
  costCredits: number;
  costOres: Partial<OreBag>;
  buildTime: number;
  speed: number;
  hp: number;
  attack: number;
  requiresBlueprint?: BlueprintId;
  description: string;
}

export const SHIPS: Record<ShipClass, ShipDefinition> = {
  scout: {
    id: 'scout',
    name: 'Scout Probe',
    short: 'SCT',
    costCredits: 110,
    costOres: { silicate: 3 },
    buildTime: 24,
    speed: 28,
    hp: 24,
    attack: 5,
    description: 'Recon drone. Scans unknown asteroids and reveals enemy defenses.',
  },
  colony_ship: {
    id: 'colony_ship',
    name: 'Colony Transport',
    short: 'COL',
    costCredits: 340,
    costOres: { ferrite: 8, silicate: 6 },
    buildTime: 54,
    speed: 15,
    hp: 70,
    attack: 6,
    description: 'Carries prefab Command Hub & colonists to claim neutral asteroids.',
  },
  interceptor: {
    id: 'interceptor',
    name: 'Viper Interceptor',
    short: 'INT',
    costCredits: 220,
    costOres: { ferrite: 5, titanium: 5 },
    buildTime: 40,
    speed: 22,
    hp: 65,
    attack: 28,
    description: 'Agile strike craft for orbital dogfights, escorting transports, and raiding colonies.',
  },
  frigate: {
    id: 'frigate',
    name: 'Aegis Assault Frigate',
    short: 'FRG',
    costCredits: 480,
    costOres: { titanium: 10, helium3: 4 },
    buildTime: 84,
    speed: 17,
    hp: 185,
    attack: 72,
    requiresBlueprint: 'frigate_hull',
    description: 'Heavy capital warship capable of breaking planetary shields and capturing enemy colonies.',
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
  ore_refinery: {
    id: 'ore_refinery',
    name: 'Automated Ore Refinery',
    costCredits: 600,
    category: 'Economy',
    description: 'Unlocks Ore Refineries (+45% asteroid mining output).',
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
  frigate_hull: {
    id: 'frigate_hull',
    name: 'Assault Frigate Hull',
    costCredits: 950,
    category: 'Ordnance',
    description: 'Unlocks heavy Frigates in Orbital Shipyards.',
  },
  spy_uplink: {
    id: 'spy_uplink',
    name: 'Subspace Intel Array',
    costCredits: 750,
    category: 'Special',
    description: 'Unlocks espionage operations and counter-intelligence defense.',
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

export const ADVISORS: Record<AdvisorId, AdvisorDefinition> = {
  engineer: {
    id: 'engineer',
    name: 'Vance Korr',
    role: 'Chief Engineer',
    hireCost: 650,
    upkeepPerDay: 3,
    bonusText: '+30% construction speed & +35% Repair Facility rate',
    color: '#38d6d6',
  },
  miner: {
    id: 'miner',
    name: 'Dr. Sera Lin',
    role: 'Geology Director',
    hireCost: 700,
    upkeepPerDay: 4,
    bonusText: '+28% ore extraction across all colonies',
    color: '#e09b3d',
  },
  tactician: {
    id: 'tactician',
    name: 'Cmdr. Halvor',
    role: 'Defense Tactician',
    hireCost: 800,
    upkeepPerDay: 4,
    bonusText: '+25% laser intercept & fleet combat power',
    color: '#e85d5d',
  },
  spymaster: {
    id: 'spymaster',
    name: 'Nyxa Vale',
    role: 'Covert Operative',
    hireCost: 750,
    upkeepPerDay: 4,
    bonusText: '+25% espionage success & -35% detection risk',
    color: '#b085f5',
  },
  broker: {
    id: 'broker',
    name: 'Milo Trent',
    role: 'TetraCorp Broker',
    hireCost: 600,
    upkeepPerDay: 3,
    bonusText: '+18% ore sale prices & faster supply convoys',
    color: '#4ce07a',
  },
};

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
    description: 'Triggers a 24s EMP blackout and drains shields on target asteroid.',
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
    description: 'Cripples enemy colony morale (-35) and damages random surface structures.',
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
    oreWeights: { ferrite: 1.7, silicate: 0.6, titanium: 1.4, helium3: 0.4, uranium: 0.7, xenoCrystal: 0.2 },
  },
  silicate: {
    id: 'silicate',
    name: 'Silicate Regolith',
    surfaceColor: '#5c554c',
    edgeColor: '#3a342e',
    highlightColor: '#7a7166',
    oreWeights: { ferrite: 1.0, silicate: 1.8, titanium: 0.8, helium3: 0.8, uranium: 0.5, xenoCrystal: 0.35 },
  },
  carbonaceous: {
    id: 'carbonaceous',
    name: 'Carbon-Ice Drift',
    surfaceColor: '#3d4d52',
    edgeColor: '#243034',
    highlightColor: '#566d74',
    oreWeights: { ferrite: 0.8, silicate: 1.1, titanium: 0.6, helium3: 1.8, uranium: 0.5, xenoCrystal: 0.4 },
  },
  volcanic: {
    id: 'volcanic',
    name: 'Basalt Igneous',
    surfaceColor: '#583f3d',
    edgeColor: '#362321',
    highlightColor: '#775652',
    oreWeights: { ferrite: 1.2, silicate: 0.7, titanium: 1.3, helium3: 0.6, uranium: 1.7, xenoCrystal: 0.45 },
  },
  crystalline: {
    id: 'crystalline',
    name: 'Xeno-Crystalline',
    surfaceColor: '#4a435a',
    edgeColor: '#2c2738',
    highlightColor: '#695f80',
    oreWeights: { ferrite: 0.6, silicate: 1.2, titanium: 0.9, helium3: 1.0, uranium: 0.8, xenoCrystal: 1.9 },
  },
};

export interface FactionTemplate {
  id: FactionId;
  name: string;
  species: string;
  color: string;
  accent: string;
  personality: 'mercantile' | 'hive' | 'raider' | 'shadow' | 'human';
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
    initialRelation: -4,
    bio: 'Elusive espionage specialists who smile during treaties while quietly sabotaging your power grids.',
  },
};

export const AI_FACTION_IDS: FactionId[] = ['rigellian', 'mauna', 'brak', 'vexari'];
