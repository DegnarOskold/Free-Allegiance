export type OreType =
  | 'ferrite'
  | 'silicate'
  | 'titanium'
  | 'helium3'
  | 'uranium'
  | 'xenoCrystal';

export type OreBag = Record<OreType, number>;

export type FactionId = 'player' | 'rigellian' | 'mauna' | 'brak' | 'vexari';

export type BuildingType =
  | 'command_hub'
  | 'solar_array'
  | 'fusion_reactor'
  | 'habitat_dome'
  | 'hydro_farm'
  | 'repair_bay'
  | 'ore_mine'
  | 'ore_refinery'
  | 'defense_laser'
  | 'shield_gen'
  | 'missile_silo'
  | 'shipyard'
  | 'spy_uplink'
  | 'asteroid_engine'
  | 'trade_beacon';

export type WarheadType = 'standard' | 'emp' | 'nuclear' | 'cluster';

export type ShipClass = 'scout' | 'colony_ship' | 'interceptor' | 'frigate';

export type BlueprintId =
  | 'fusion_reactor'
  | 'ore_refinery'
  | 'shield_gen'
  | 'emp_warhead'
  | 'nuclear_warhead'
  | 'cluster_warhead'
  | 'frigate_hull'
  | 'asteroid_engine'
  | 'spy_uplink'
  | 'trade_beacon';

export type AdvisorId =
  | 'engineer'
  | 'miner'
  | 'tactician'
  | 'spymaster'
  | 'broker';

export type TreatyType = 'war' | 'hostile' | 'neutral' | 'trade' | 'non_aggression' | 'alliance';

export type RockType = 'metallic' | 'silicate' | 'carbonaceous' | 'crystalline' | 'volcanic';

export type TileTerrain = 'void' | 'rock' | 'vein' | 'crater';

export type Difficulty = 'cadet' | 'commander' | 'overlord';

export type SectorSize = 'compact' | 'standard' | 'vast';

export type GameSpeed = 0 | 1 | 2 | 4 | 8;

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
  oreDeposits: OreBag; // remaining mineable reserves
  oreRichness: OreBag; // extraction multiplier 0..2
  scannedByPlayer: boolean;
  intelTimer: number; // > 0 reveals enemy buildings/strength
  // Colony state (when owned)
  population: number;
  maxPopulation: number;
  morale: number; // 0..100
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
  fromAsteroidId: string;
  targetAsteroidId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
  hp: number;
}

export interface SurfaceMissileEntity {
  id: string;
  owner: FactionId;
  warhead: WarheadType;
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
  mission: 'scout' | 'colonize' | 'attack' | 'reinforce';
  ships: Record<ShipClass, number>;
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
  z?: number; // current orbital altitude (descends from ~96/115 down to combat 54)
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
  personality: 'mercantile' | 'hive' | 'raider' | 'shadow' | 'human';
  alive: boolean;
  credits: number;
  oreStock: OreBag;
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
}

export interface GameSettings {
  autoPauseOnDanger: boolean;
  autoPauseOnConvoy: boolean;
  autoPauseOnDiplomacy: boolean;
  showVelocityVectors: boolean;
  showTerritoryRings: boolean;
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
  stardateDay: number; // increments every 2 game seconds (~1 day at 1x)
  speed: GameSpeed;
  pausedBeforeAlert: boolean;
  // Core entities
  factions: Record<FactionId, FactionState>;
  asteroids: Asteroid[];
  missiles: MissileInFlight[];
  surfaceMissiles: SurfaceMissileEntity[];
  surfaceBeams: SurfaceBeam[];
  departingShips: DepartingShipEntity[];
  fleets: FleetInFlight[];
  battles: ActiveBattle[];
  effects: VisualEffect[];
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
  | 'asteroid_engines';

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
