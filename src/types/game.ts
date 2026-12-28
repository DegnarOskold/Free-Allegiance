export type OreType =
  | 'ferrite'
  | 'silicate'
  | 'titanium'
  | 'beryl'
  | 'helium3'
  | 'tantalum'
  | 'uranium'
  | 'xenoCrystal';

export type OreBag = Record<OreType, number>;

export type FactionId =
  | 'player'
  | 'rigellian'
  | 'mauna'
  | 'brak'
  | 'vexari'
  | 'krellian'
  | 'zephyri';

export type BuildingType =
  | 'command_hub'
  | 'solar_array'
  | 'fusion_reactor'
  | 'antimatter_core'
  | 'habitat_dome'
  | 'hydro_farm'
  | 'repair_bay'
  | 'security_hq'
  | 'medical_bay'
  | 'ore_mine'
  | 'deep_drill'
  | 'ore_refinery'
  | 'ore_silo'
  | 'defense_laser'
  | 'flak_battery'
  | 'shield_gen'
  | 'sensor_array'
  | 'cloak_gen'
  | 'missile_silo'
  | 'shipyard'
  | 'troop_barracks'
  | 'spy_uplink'
  | 'asteroid_engine'
  | 'trade_beacon';

export type MissileChassis = 'standard' | 'long_range' | 'stealth';

export type WarheadType =
  | 'standard'
  | 'emp'
  | 'nuclear'
  | 'cluster'
  | 'bio_plague'
  | 'subverter'
  | 'seismic';

export type ShipClass =
  | 'scout'
  | 'freighter'
  | 'colony_ship'
  | 'interceptor'
  | 'bomber'
  | 'frigate'
  | 'cruiser'
  | 'assault_pod';

export type BlueprintId =
  | 'fusion_reactor'
  | 'antimatter_core'
  | 'ore_refinery'
  | 'deep_drill'
  | 'shield_gen'
  | 'flak_battery'
  | 'sensor_array'
  | 'cloak_gen'
  | 'emp_warhead'
  | 'nuclear_warhead'
  | 'cluster_warhead'
  | 'bio_warhead'
  | 'subverter_warhead'
  | 'seismic_warhead'
  | 'heavy_chassis'
  | 'stealth_chassis'
  | 'bomber_hull'
  | 'frigate_hull'
  | 'cruiser_hull'
  | 'troop_barracks'
  | 'asteroid_engine'
  | 'spy_uplink'
  | 'trade_beacon';

export type AdvisorId =
  | 'engineer'
  | 'miner'
  | 'tactician'
  | 'spymaster'
  | 'broker';

export type AgentRole =
  | 'engineer'
  | 'geologist'
  | 'tactician'
  | 'spy'
  | 'diplomat'
  | 'governor';

export type AgentStatus =
  | 'available'
  | 'stationed'
  | 'in_transit'
  | 'undercover'
  | 'captured';

export interface AgentEntity {
  id: string;
  name: string;
  role: AgentRole;
  skill: number; // 1..5
  loyalty: number; // 0..100
  hireCost: number;
  upkeepPerDay: number;
  status: AgentStatus;
  asteroidId: string | null;
  targetAsteroidId: string | null;
  transitTimer: number;
  capturedBy: FactionId | null;
  ransomCost: number;
  cooldown: number;
  color: string;
}

export type LogisticsRole = 'balanced' | 'exporter' | 'depot';

export type TreatyType = 'war' | 'hostile' | 'neutral' | 'trade' | 'non_aggression' | 'alliance';

export type RockType = 'metallic' | 'silicate' | 'carbonaceous' | 'crystalline' | 'volcanic';

export type TileTerrain = 'void' | 'rock' | 'vein' | 'crater';

export type Difficulty = 'cadet' | 'commander' | 'overlord';

export type SectorSize = 'compact' | 'standard' | 'vast';

export type GameSpeed = 0 | 1 | 2 | 4 | 8 | 16;

export type EspionageOpType = 'recon' | 'sabotage_power' | 'steal_credits' | 'steal_blueprint' | 'incite_unrest';

export interface AsteroidTile {
  x: number;
  y: number;
  terrain: TileTerrain;
  veinOre?: OreType;
  buildingId: string | null;
}

export interface BuildingInstance {
  id: string;
  type: BuildingType;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  buildProgress: number; // 0..1 (1 = complete)
  enabled: boolean;
  cooldown: number; // seconds until next shot / launch / action
  empDisabledTimer: number; // seconds disabled by EMP
}

export interface ShipQueueItem {
  id: string;
  shipClass: ShipClass;
  progress: number; // 0..1
  buildTime: number; // total seconds
}

export interface MissileQueueItem {
  id: string;
  warhead: WarheadType;
  progress: number; // 0..1
  buildTime: number;
}

export interface Asteroid {
  id: string;
  name: string;
  rockType: RockType;
  owner: FactionId | null;
  // Sector map coordinates & velocity
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number; // visual & collision radius in sector units
  mass: number;
  shapeSeed: number;
  // Isometric grid
  gridSize: number; // 6, 8, or 10
  tiles: AsteroidTile[]; // length = gridSize * gridSize
  buildings: BuildingInstance[];
  // Economy & Geology
  oreDeposits: OreBag; // remaining underground mineable reserves
  oreRichness: OreBag; // extraction multiplier 0..2
  oreStock: OreBag; // physically stored ore on this asteroid
  oreCapacity: number; // max total ore units storable here
  logisticsRole: LogisticsRole;
  autoShuttleCooldown?: number;
  scannedByPlayer: boolean;
  intelTimer: number; // > 0 reveals enemy buildings/strength
  // Colony state (when owned)
  population: number;
  maxPopulation: number;
  morale: number; // 0..100
  taxRate: number; // 0, 5, 10, 15, 20 (%)
  crimeLevel: number; // 0..100
  plagueTimer: number; // seconds remaining of plague outbreak
  powerProduced: number;
  powerConsumed: number;
  foodProduced: number;
  foodConsumed: number;
  shieldCurrent: number;
  shieldMax: number;
  empStormTimer: number;
  // Military stockpiles at this asteroid
  missiles: Record<WarheadType, number>;
  stationedShips: Record<ShipClass, number>;
  shipQueue: ShipQueueItem[];
  missileQueue: MissileQueueItem[];
  // Thruster target (for Mass-Driver Engine)
  thrusterTarget: { x: number; y: number } | null;
  // Fractional HP accumulator for Repair Facility ticks
  repairAccum?: number;
  // Shield dome visual hit flash (0..1)
  shieldHitFlash?: number;
}

export interface MissileInFlight {
  id: string;
  owner: FactionId;
  warhead: WarheadType;
  chassis?: MissileChassis;
  cloaked?: boolean;
  fromAsteroidId: string;
  targetAsteroidId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  hp: number;
  maxRange?: number;
  distanceTraveled?: number;
}

export interface SurfaceMissileEntity {
  id: string;
  owner: FactionId;
  warhead: WarheadType;
  chassis?: MissileChassis;
  asteroidId: string;
  x: number;
  y: number;
  z: number;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  descentSpeed: number;
  hp: number;
  maxHp: number;
}

export interface FleetInFlight {
  id: string;
  owner: FactionId;
  fromAsteroidId: string;
  targetAsteroidId: string;
  mission: 'scout' | 'colonize' | 'attack' | 'reinforce' | 'cargo';
  ships: Record<ShipClass, number>;
  cargo?: Partial<OreBag>;
  returnAsteroidId?: string;
  cloaked?: boolean;
  skirmishCooldown?: number;
  x: number;
  y: number;
  speed: number;
  hp: number;
  maxHp: number;
}

export interface BattleShipEntity {
  id: string;
  owner: FactionId;
  shipClass: ShipClass;
  x: number; // asteroid grid coordinates (-1.5 .. gridSize + 0.5)
  y: number;
  z?: number; // current orbital altitude (descends from ~92/114 down to combat 54)
  targetZ?: number;
  vx: number;
  vy: number;
  angle: number;
  hp: number;
  maxHp: number;
  fireCooldown: number;
  orbitSeed: number;
}

export interface BattleBeam {
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  color: string;
  age: number;
  duration: number;
}

export interface SurfaceBeam extends BattleBeam {
  asteroidId: string;
}

export interface DepartingShipEntity {
  id: string;
  asteroidId: string;
  owner: FactionId;
  shipClass: ShipClass;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
}

export interface ActiveBattle {
  id: string;
  asteroidId: string;
  attackerFaction: FactionId;
  defenderFaction: FactionId;
  ships: BattleShipEntity[];
  beams: BattleBeam[];
  startedDay: number;
  elapsedSeconds: number;
  shieldHitFlash: number;
}

export interface VisualEffect {
  id: string;
  kind: 'explosion' | 'emp' | 'nuke' | 'laser' | 'scan' | 'collision';
  scope: 'sector' | 'colony';
  asteroidId?: string;
  x: number;
  y: number;
  z?: number;
  tx?: number;
  ty?: number;
  color: string;
  radius: number;
  age: number;
  duration: number;
}

export interface ActiveSectorHazard {
  kind: 'solar_flare' | 'meteor_shower' | 'pirate_raid';
  label: string;
  remainingSeconds: number;
  asteroidId?: string;
}

export type DiplomaticActionType =
  | 'gift'
  | 'trade'
  | 'non_aggression'
  | 'alliance'
  | 'peace'
  | 'declare_war'
  | 'demand_tribute';

export interface DiplomaticFactor {
  label: string;
  delta: number;
}

export interface PendingDiplomaticProposal {
  id: string;
  targetFaction: FactionId;
  action: DiplomaticActionType;
  sentDay: number;
  remainingSeconds: number;
  totalSeconds: number;
  offeredCredits: number;
}

export interface DiplomaticMessage {
  id: string;
  from: FactionId;
  day: number;
  kind:
    | 'offer_trade'
    | 'offer_peace'
    | 'demand_tribute'
    | 'threat'
    | 'war_declared'
    | 'greeting'
    | 'proposal_accepted'
    | 'proposal_rejected';
  text: string;
  tributeAmount?: number;
  resolved: boolean;
}

export interface FactionState {
  id: FactionId;
  name: string;
  species: string;
  color: string;
  accent: string;
  personality: 'mercantile' | 'hive' | 'raider' | 'shadow' | 'industrial' | 'xenobio' | 'human';
  preferredOre: OreType;
  alive: boolean;
  credits: number;
  oreStock: OreBag; // aggregated sum across faction's owned colonies
  blueprints: BlueprintId[];
  relationToPlayer: number; // -100..+100
  treatyWithPlayer: TreatyType;
  treatyCooldownDays: number;
  giftCooldownDays: number;
  proposalCooldownDays: number;
  aiActionTimer: number;
  spyCooldown: number;
}

export interface TetraCorpMarket {
  prices: OreBag;
  trends: Record<OreType, -1 | 0 | 1>;
  convoyTimer: number; // seconds until convoy arrives (0 = docked!)
  convoyDockedTimer: number; // seconds remaining while docked
  convoyCycleDuration: number;
  convoyDockedDuration: number;
  hiredAdvisors: AdvisorId[];
  totalSales: number;
  quotaTarget: number;
}

export interface AlertLogEntry {
  id: string;
  day: number;
  severity: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  detail: string;
  asteroidId?: string;
  factionId?: FactionId;
}

export interface GameStats {
  asteroidsColonized: number;
  missilesLaunched: number;
  missilesIntercepted: number;
  shipsBuilt: number;
  enemyColoniesCaptured: number;
  asteroidImpacts: number;
  espionageSuccesses: number;
  oreSoldValue: number;
  oreShuttled: number;
  deepSpaceSkirmishes: number;
}

export interface GameSettings {
  autoPauseOnDanger: boolean;
  autoPauseOnConvoy: boolean;
  autoPauseOnDiplomacy: boolean;
  showVelocityVectors: boolean;
  showTerritoryRings: boolean;
  showSensorRings: boolean;
}

export interface GameState {
  version: number;
  id: string;
  sectorName: string;
  difficulty: Difficulty;
  sectorSize: SectorSize;
  sectorWidth: number;
  sectorHeight: number;
  // Time
  elapsedSeconds: number;
  stardateDay: number; // increments every 4 game seconds (~1 day at 1x)
  speed: GameSpeed;
  pausedBeforeAlert: boolean;
  // Core entities
  factions: Record<FactionId, FactionState>;
  relationsMatrix: Record<FactionId, Record<FactionId, number>>;
  treatiesMatrix: Record<FactionId, Record<FactionId, TreatyType>>;
  agents: AgentEntity[];
  asteroids: Asteroid[];
  missiles: MissileInFlight[];
  surfaceMissiles: SurfaceMissileEntity[];
  surfaceBeams: SurfaceBeam[];
  departingShips: DepartingShipEntity[];
  fleets: FleetInFlight[];
  battles: ActiveBattle[];
  effects: VisualEffect[];
  // Dynamic hazards
  activeHazard: ActiveSectorHazard | null;
  nextHazardTimer: number;
  // Corporate & diplomacy
  market: TetraCorpMarket;
  diplomaticInbox: DiplomaticMessage[];
  pendingProposals: PendingDiplomaticProposal[];
  alerts: AlertLogEntry[];
  stats: GameStats;
  settings: GameSettings;
  // Outcome
  outcome: {
    status: 'playing' | 'victory_hegemony' | 'victory_corporate' | 'defeat';
    reason?: string;
    day?: number;
  };
  // Deterministic ID counter
  nextEntityId: number;
  lastAutosaveDay: number;
  // Isolated training demo flag
  isDemoMode?: boolean;
  // Allows Drill #13 to enforce fog-of-war in demo mode
  enforceSensorFogInDemo?: boolean;
}

export type DemoId =
  | 'colony_mining'
  | 'colony_crisis'
  | 'scout_colonize'
  | 'tetracorp_economy'
  | 'fleet_management'
  | 'fleet_assault'
  | 'missile_warfare'
  | 'missile_defense'
  | 'fleet_defense'
  | 'diplomacy_espionage'
  | 'asteroid_engines'
  | 'ore_logistics'
  | 'sensors_stealth'
  | 'agents_trade';

export interface DemoTaskStatus {
  id: string;
  label: string;
  done: boolean;
}

export interface ActiveDemoSession {
  demoId: DemoId;
  briefingOpen: boolean;
  collapsed: boolean;
  status: 'playing' | 'completed' | 'failed';
  failReason?: string;
  primaryAsteroidId: string;
  secondaryAsteroidId?: string;
  targetAsteroidId?: string;
  flags: Record<string, boolean>;
  initialCounts: Record<string, number>;
}

export interface SaveSlotMeta {
  slotKey: string;
  label: string;
  sectorName: string;
  stardateDay: number;
  credits: number;
  colonies: number;
  difficulty: Difficulty;
  savedAtIso: string;
  version: number;
}
