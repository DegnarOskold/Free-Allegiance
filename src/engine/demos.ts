import {
  allocId,
  countFactionBuildings,
  getFactionColonies,
} from './commands';
import {
  createNewGame,
  placeInitialBuilding,
  recomputeColonyStats,
} from './generator';
import type {
  ActiveDemoSession,
  Asteroid,
  DemoId,
  DemoTaskStatus,
  GameState,
} from '../types/game';

export type DemoGroup = 'Foundations' | 'Expansion & Economy' | 'Fleets & Offense' | 'Defense' | 'Politics & Special';

export interface DemoDefinition {
  id: DemoId;
  number: number;
  group: DemoGroup;
  title: string;
  durationLabel: string;
  shortDesc: string;
  howItWorks: string[];
  failTip: string;
  defaultTab: 'sector' | 'colony';
}

export interface DemoUiContext {
  activeTab: 'sector' | 'colony' | 'tetracorp' | 'diplomacy' | 'fleets' | 'log';
  selectedAsteroidId: string | null;
  colonyAsteroidId: string | null;
}

export interface DemoEvalResult {
  tasks: DemoTaskStatus[];
  status: 'playing' | 'completed' | 'failed';
  failReason?: string;
  highlightAsteroidId?: string | null;
  highlightTiles?: { x: number; y: number }[];
  highlightSelector?: string | null;
  locateTab?: 'sector' | 'colony' | 'tetracorp' | 'diplomacy' | 'fleets';
  locateAsteroidId?: string | null;
}

export const DEMO_CATALOG: DemoDefinition[] = [
  {
    id: 'colony_mining',
    number: 1,
    group: 'Foundations',
    title: 'Colony Surface, Time Controls & Ore Veins',
    durationLabel: '~2 min',
    shortDesc: 'Use Pause (⏸) to plan, place an Auto Ore Mine on a glowing vein (2.15×), Fast-Forward (2×/4×/8×) construction, resume 1×, and add an Ore Refinery.',
    howItWorks: [
      'Free Allegiance runs at a calm, authentic 1996 pace (2s = 1 game day at 1×) so you can manage a vast empire without overload. Use ⏸ Pause anytime while placing buildings, then 2×/4×/8× to fast-forward construction and 1× to resume normal speed.',
      'Tap SURFACE VIEW (or COLONY) to inspect your isometric grid. Glowing crystal tiles are exposed mineral veins — placing an Auto Ore Mine on a vein extracts 2.15× faster.',
      'An Ore Refinery boosts every mine on the asteroid by +45% (up to 2×). Tap ORES on mobile (or scroll the sidebar on desktop) to view reserves.',
    ],
    failTip: 'Follow the rhythm: Enter Colony Surface → Pause (⏸) → Place Auto Ore Mine on a glowing vein → Fast-Forward (2×/4×/8×) until finished → Resume 1× → Build & finish an Ore Refinery.',
    defaultTab: 'sector',
  },
  {
    id: 'colony_crisis',
    number: 2,
    group: 'Foundations',
    title: 'Power, Food & Repair Facilities',
    durationLabel: '~2 min',
    shortDesc: 'Rescue a struggling colony from Power Brownout, Food Shortage, and battle damage using Solar, Hydroponics, and an Automated Repair Facility.',
    howItWorks: [
      'When consumed MW exceeds produced MW (red numbers), the colony enters Brownout: mining, repairs, and production crawl and shields stop recharging.',
      'Fix Power by building a Solar Collector (+22 MW) or tapping a non-essential structure to toggle POWER OFF (Standby). Keep Food ≥ Population with Hydroponics Bays.',
      'Just like classic Fragile Allegiance, damaged buildings are repaired automatically over time by building a Repair Facility (REP) on the colony!',
    ],
    failTip: 'Build a Solar Collector for positive MW, a Hydroponics Bay so Food ≥ Population, and a Repair Facility (REP) — then fast-forward until the damaged Habitat reaches 100% HP.',
    defaultTab: 'colony',
  },
  {
    id: 'scout_colonize',
    number: 3,
    group: 'Expansion & Economy',
    title: 'Scouting & Colonization',
    durationLabel: '~2 min',
    shortDesc: 'Send a Scout Probe to map an unknown rock’s minerals, then dispatch a Colony Transport to claim a second colony.',
    howItWorks: [
      'Unscanned asteroids hide their ore composition. Tap an unscanned rock on the Sector Map and tap SEND SCOUT to launch a Scout Probe (use 4×/8× while ships travel).',
      'Once scanned, check its Mineral Veins & Reserves to decide if it is worth claiming.',
      'Tap a neutral asteroid and press COLONIZE to dispatch a Colony Transport. Once established, use NEXT COLONY (or the colony list) to switch between bases.',
    ],
    failTip: 'If your transport is lost, queue another Colony Transport in your Orbital Shipyard and dispatch it to the neutral rock.',
    defaultTab: 'sector',
  },
  {
    id: 'tetracorp_economy',
    number: 4,
    group: 'Expansion & Economy',
    title: 'TetraCorp Trade, Sci-Tek & Advisors',
    durationLabel: '~2 min',
    shortDesc: 'License a Sci-Tek Blueprint (anytime!), hire a Sector Advisor, sell surplus ores to the docked Freighter, and build a Trade Relay.',
    howItWorks: [
      'Open the TRADE (TETRACORP) terminal. Sci-Tek Blueprints can be licensed anytime you have credits — no freighter required.',
      'Ore sales require the scheduled TetraCorp Ore Freighter to be docked (every 120 game days, or summon an Express Freighter for 250 Cr).',
      'Hire Sector Advisors for empire-wide bonuses (watch their daily Cr/d upkeep) and build a TetraCorp Relay on your colony for +8% ore prices and +15% faster freighters.',
    ],
    failTip: 'Open TRADE to license any Blueprint, hire an Advisor, sell ore while the Freighter is docked, then build a TetraCorp Relay on your colony.',
    defaultTab: 'sector',
  },
  {
    id: 'fleet_management',
    number: 5,
    group: 'Fleets & Offense',
    title: 'Fleet Production & Reinforcements',
    durationLabel: '~2 min',
    shortDesc: 'Use the FLEET Command hub to build a warship in your Orbital Shipyard (watching its live progress bar) and transfer reinforcements to a frontier colony.',
    howItWorks: [
      'Open the FLEET tab to inspect stationed ships, live Shipyard/Silo progress bars, and Active Sector Contacts across all your colonies. Stationed ships visibly hold high orbit above your Colony Surface.',
      'Queue Viper Interceptors (+INT) or heavy Aegis Frigates (+FRG) from any colony with an Orbital Shipyard — warships take real time to construct (use 4× or 8× to speed up!).',
      'Use REINFORCE to open the Fleet Composer, choose exact ship counts, and dispatch them. You can even tap any friendly fleet in transit on the Sector Map (or click REDIRECT in FLEET) to reroute it mid-flight!',
    ],
    failTip: 'Open FLEET, queue an Interceptor or Frigate at Alpha-Shipyard and let it finish construction, and dispatch REINFORCE to Beta-Frontier.',
    defaultTab: 'sector',
  },
  {
    id: 'fleet_assault',
    number: 6,
    group: 'Fleets & Offense',
    title: 'Live Surface Battles & Colony Capture',
    durationLabel: '~2 min',
    shortDesc: 'Launch a strike wing of Interceptors and Frigates, watch the live orbital battle unfold over the enemy Colony Surface, and capture their asteroid intact.',
    howItWorks: [
      'When your strike wing reaches an enemy colony, a real-time Orbital Battle erupts directly above its Colony Surface! Defending orbital garrisons descend into combat while Point-Defense Lasers fire upward live.',
      'Once your ships clear defending fighters, lasers, and shields and break the Command Hub defenses, you capture the asteroid intact with its remaining buildings!',
      'If a battle ever turns against you in a campaign, tap RETREAT to withdraw your surviving attackers back home.',
    ],
    failTip: 'Tap Brak-Outpost and press RAID FLEET, then tap ⚔ WATCH BATTLE to watch your strike wing capture the colony!',
    defaultTab: 'sector',
  },
  {
    id: 'missile_warfare',
    number: 7,
    group: 'Fleets & Offense',
    title: 'Missile Warfare & EMP Tactics',
    durationLabel: '~2 min',
    shortDesc: 'Strip a shielded enemy colony with an Arc-Pulse EMP warhead, then land a heavy Cluster or Nuclear follow-up strike (or coordinated saturation wave).',
    howItWorks: [
      'Missiles fly all the way to the target asteroid and plunge down onto its Colony Surface, where Point-Defense Lasers fire upward to intercept them mid-air. Lone HE rockets get shot down easily!',
      'Strike smart by opening with an Arc-Pulse EMP warhead (stripping shields & blacking out enemy lasers for 45s) or launching a multi-missile saturation wave in the Missile Salvo Composer.',
      'Use FIRE MISSILE on your Silo/FLEET tab (or MISSILE STRIKE on the target) to pick exact warhead counts and watch the descent live in Colony View!',
    ],
    failTip: 'You ran out of missiles before completing the EMP + heavy follow-up combo! Hit Retry and fire EMP first to disable their shields/lasers before launching Cluster or Nuclear.',
    defaultTab: 'sector',
  },
  {
    id: 'missile_defense',
    number: 8,
    group: 'Defense',
    title: 'Defending Against Missiles',
    durationLabel: '~2 min',
    shortDesc: 'A hostile Brak missile salvo is inbound! Deploy Point-Defense Lasers & an Aegis Shield Generator and watch them shoot down descending warheads above your surface.',
    howItWorks: [
      'Incoming missiles fly to your asteroid and visibly plunge downward toward surface buildings. Operational Point-Defense Lasers automatically fire upward to shoot them down mid-air!',
      'An Aegis Shield Generator projects a colony-wide barrier that absorbs any warheads that slip past your Point-Defense Lasers.',
      'Pause right away (⏸), place a Point-Defense Laser and an Aegis Shield Generator on your Colony Surface, then unpause to watch your lasers intercept the descending salvo live!',
    ],
    failTip: 'Your defenses were not ready in time! Pause immediately at drill start, place both a Point-Defense Laser and an Aegis Shield Generator, then unpause.',
    defaultTab: 'sector',
  },
  {
    id: 'fleet_defense',
    number: 9,
    group: 'Defense',
    title: 'Defending Against Enemy Fleets',
    durationLabel: '~2 min',
    shortDesc: 'A Mauna raid is heading for your lightly defended frontier rock! Scramble reinforcements to join the orbital battle and repel the attack.',
    howItWorks: [
      'When enemy raiders reach your colony, defenders descend from orbit alongside surface Point-Defense Lasers and Aegis Shields (+25% with Cmdr. Halvor).',
      'Frontier-Rock starts under-defended while Main-Yard nearby has a full combat wing ready — and reinforcements even join an active battle live mid-fight!',
      'Transfer reinforcements from Main-Yard to Frontier-Rock using REINFORCE, then tap ⚔ WATCH BATTLE to watch your wing repel the Mauna raiders!',
    ],
    failTip: 'Frontier-Rock was captured by the Mauna! Hit Retry and immediately open FLEET → REINFORCE from Main-Yard to Frontier-Rock.',
    defaultTab: 'sector',
  },
  {
    id: 'diplomacy_espionage',
    number: 10,
    group: 'Politics & Special',
    title: 'Diplomacy & Covert Espionage',
    durationLabel: '~2 min',
    shortDesc: 'Handle an incoming hail, dispatch a Trade Pact envoy after reviewing Council Factors, and execute Recon + Sabotage on a rival.',
    howItWorks: [
      'Open DIPLO to read Subspace Comms Inbox messages and inspect all 4 alien powers. Every diplomatic proposal opens a Confirmation screen showing real Council Decision Factors.',
      'Dispatched envoys take time to deliberate before replying in your Inbox (use 4×/8× speed if you want a quick answer).',
      'A Subspace Intel Array unlocks offensive Covert Ops: run Deep Telemetry Tap (Recon) to inspect an enemy’s surface, then run Grid Overload to black out their shields & power!',
    ],
    failTip: 'Open DIPLO, acknowledge/accept the Rigellian inbox hail, propose a Trade Pact & wait for their reply, then execute Deep Telemetry Tap and Grid Overload on the Vexari outpost.',
    defaultTab: 'sector',
  },
  {
    id: 'asteroid_engines',
    number: 11,
    group: 'Politics & Special',
    title: 'Mass-Driver Engines & Ramming',
    durationLabel: '~2 min',
    shortDesc: 'Mount a Mass-Driver Engine on an asteroid, plot a thruster vector on the Sector Map, and smash it into an enemy colony!',
    howItWorks: [
      'Once you license Mass-Driver Thrusters, you can build a Mass-Driver Engine (ENG) on any owned asteroid to steer its movement across the sector.',
      'Select the colony on the Sector Map and tap AIM THRUSTER (or SET VECTOR inside the Engine inspector), then tap your destination coordinates.',
      'Steering an asteroid straight through a rival colony at thruster speed triggers a devastating Kinetic Asteroid Collision!',
    ],
    failTip: 'Build a Mass-Driver Engine on Rammer-Rock (ensure positive MW!), wait for construction to finish, then tap AIM THRUSTER on the Sector Map and tap right past the Brak outpost to ram it!',
    defaultTab: 'colony',
  },
];

export function getDemoDef(demoId: DemoId): DemoDefinition {
  return DEMO_CATALOG.find((d) => d.id === demoId) ?? DEMO_CATALOG[0];
}

export function getNextDemoId(demoId: DemoId): DemoId | null {
  const idx = DEMO_CATALOG.findIndex((d) => d.id === demoId);
  if (idx === -1 || idx >= DEMO_CATALOG.length - 1) return null;
  return DEMO_CATALOG[idx + 1].id;
}

function makeBaseDemoState(seed: number, sectorName: string): GameState {
  const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed });
  state.isDemoMode = true;
  state.sectorName = sectorName;
  state.sectorWidth = 980;
  state.sectorHeight = 680;
  state.speed = 0; // Always starts paused while Briefing ("Tell") modal is open
  state.diplomaticInbox = [];
  state.pendingProposals = [];
  state.missiles = [];
  state.surfaceMissiles = [];
  state.surfaceBeams = [];
  state.departingShips = [];
  state.fleets = [];
  state.battles = [];
  state.effects = [];
  state.alerts = [
    {
      id: allocId(state, 'alr'),
      day: 1,
      severity: 'info',
      title: `Training Simulation: ${sectorName}`,
      detail: 'Complete all drill objectives in the tracker bar.',
    },
  ];

  // Calm all velocities & keep a clean compact set of asteroids per drill
  for (const ast of state.asteroids) {
    ast.vx = 0;
    ast.vy = 0;
  }
  return state;
}

function ensureOpenVeins(ast: Asteroid, minVeins = 2): void {
  const openVeins = ast.tiles.filter((t) => t.terrain === 'vein' && t.buildingId === null);
  if (openVeins.length >= minVeins) return;
  const openRock = ast.tiles.filter((t) => t.terrain === 'rock' && t.buildingId === null);
  const ores: ('ferrite' | 'titanium' | 'helium3' | 'xenoCrystal')[] = ['titanium', 'helium3', 'xenoCrystal', 'ferrite'];
  let needed = minVeins - openVeins.length;
  for (let i = 0; i < openRock.length && needed > 0; i++) {
    openRock[i].terrain = 'vein';
    openRock[i].veinOre = ores[i % ores.length];
    needed--;
  }
}

function createCleanPlayerColony(
  state: GameState,
  ast: Asteroid,
  name: string,
  x: number,
  y: number
): Asteroid {
  ast.name = name;
  ast.owner = 'player';
  ast.x = x;
  ast.y = y;
  ast.vx = 0;
  ast.vy = 0;
  ast.scannedByPlayer = true;
  ast.intelTimer = 99999;
  ast.buildings = [];
  for (const t of ast.tiles) {
    t.buildingId = null;
    if (t.terrain === 'crater') t.terrain = 'rock';
  }
  ast.population = 45;
  ast.morale = 80;
  ast.missiles = { standard: 0, emp: 0, cluster: 0, nuclear: 0 };
  ast.stationedShips = { scout: 0, colony_ship: 0, interceptor: 0, frigate: 0 };
  ast.shipQueue = [];
  ast.missileQueue = [];
  ast.thrusterTarget = null;
  placeInitialBuilding(ast, 'command_hub', allocId(state, 'bld'));
  placeInitialBuilding(ast, 'solar_array', allocId(state, 'bld'));
  placeInitialBuilding(ast, 'solar_array', allocId(state, 'bld'));
  placeInitialBuilding(ast, 'habitat_dome', allocId(state, 'bld'));
  placeInitialBuilding(ast, 'hydro_farm', allocId(state, 'bld'));
  recomputeColonyStats(ast);
  ast.shieldCurrent = ast.shieldMax;
  return ast;
}

export function createDemoScenario(demoId: DemoId): {
  state: GameState;
  session: ActiveDemoSession;
} {
  const def = getDemoDef(demoId);
  const state = makeBaseDemoState(50000 + def.number * 137, `SIM-${def.number}: ${def.title.toUpperCase()}`);
  const fPlayer = state.factions.player;
  fPlayer.credits = 2600;
  fPlayer.oreStock = {
    ferrite: 60,
    silicate: 50,
    titanium: 45,
    helium3: 30,
    uranium: 18,
    xenoCrystal: 10,
  };

  // Pick a clean small set of asteroids from the generated pool
  const home = state.asteroids.find((a) => a.owner === 'player')!;
  const neutralPool = state.asteroids.filter((a) => a.owner === null);
  const brakHome = state.asteroids.find((a) => a.owner === 'brak')!;
  const maunaHome = state.asteroids.find((a) => a.owner === 'mauna')!;
  const rigHome = state.asteroids.find((a) => a.owner === 'rigellian')!;
  const vexHome = state.asteroids.find((a) => a.owner === 'vexari')!;

  let activeAsteroids: Asteroid[] = [home];
  const session: ActiveDemoSession = {
    demoId,
    briefingOpen: true,
    collapsed: false,
    status: 'playing',
    primaryAsteroidId: home.id,
    flags: {},
    initialCounts: {},
  };

  switch (demoId) {
    case 'colony_mining': {
      createCleanPlayerColony(state, home, 'Vesta-Prime', 490, 340);
      ensureOpenVeins(home, 3);
      fPlayer.blueprints = ['ore_refinery'];
      activeAsteroids = [home, neutralPool[0]];
      neutralPool[0].x = 760;
      neutralPool[0].y = 260;
      session.initialCounts.mines = 0;
      break;
    }

    case 'colony_crisis': {
      createCleanPlayerColony(state, home, 'Ceres-Outpost', 490, 340);
      // Remove hydro farm and one solar array, add consumers to induce Brownout (37/40 MW) + Food Shortage (45/72)
      // Building 1 Solar (+22 MW -> 59) + 1 Hydro (-6 -> 46) + 1 Repair Facility (-10 -> 56) cleanly restores full positive power!
      home.buildings = home.buildings.filter((b) => b.type !== 'hydro_farm');
      for (const t of home.tiles) {
        if (t.buildingId && !home.buildings.some((b) => b.id === t.buildingId)) t.buildingId = null;
      }
      const extraSol = home.buildings.find((b) => b.type === 'solar_array');
      if (extraSol) {
        const tile = home.tiles[extraSol.y * home.gridSize + extraSol.x];
        if (tile) tile.buildingId = null;
        home.buildings = home.buildings.filter((b) => b.id !== extraSol.id);
      }
      placeInitialBuilding(home, 'ore_mine', allocId(state, 'bld'));
      placeInitialBuilding(home, 'ore_mine', allocId(state, 'bld'));
      placeInitialBuilding(home, 'defense_laser', allocId(state, 'bld'));
      const hab = home.buildings.find((b) => b.type === 'habitat_dome');
      if (hab) hab.hp = Math.round(hab.maxHp * 0.45);
      home.population = 72;
      recomputeColonyStats(home); // 37/40 MW brownout & 45/72 food shortage
      activeAsteroids = [home];
      break;
    }

    case 'scout_colonize': {
      createCleanPlayerColony(state, home, 'Helios-Base', 320, 340);
      placeInitialBuilding(home, 'shipyard', allocId(state, 'bld'));
      recomputeColonyStats(home);
      home.stationedShips = { scout: 2, colony_ship: 1, interceptor: 1, frigate: 0 };

      const target = neutralPool[0];
      target.name = 'Psyche-Rich';
      target.x = 580;
      target.y = 320;
      target.scannedByPlayer = false;
      target.owner = null;

      const dec = neutralPool[1];
      dec.x = 760;
      dec.y = 480;
      dec.scannedByPlayer = false;

      activeAsteroids = [home, target, dec];
      session.targetAsteroidId = target.id;
      break;
    }

    case 'tetracorp_economy': {
      createCleanPlayerColony(state, home, 'Tetra-Hub', 490, 340);
      fPlayer.blueprints = ['trade_beacon'];
      fPlayer.credits = 2400;
      fPlayer.oreStock = { ferrite: 55, silicate: 45, titanium: 35, helium3: 25, uranium: 15, xenoCrystal: 12 };
      state.market.convoyTimer = 0;
      state.market.convoyDockedTimer = 180; // Docked right away for smooth demo flow!
      state.market.convoyDockedDuration = 180;
      activeAsteroids = [home];
      break;
    }

    case 'fleet_management': {
      createCleanPlayerColony(state, home, 'Alpha-Shipyard', 300, 340);
      placeInitialBuilding(home, 'shipyard', allocId(state, 'bld'));
      placeInitialBuilding(home, 'solar_array', allocId(state, 'bld'));
      recomputeColonyStats(home);
      home.stationedShips = { scout: 1, colony_ship: 0, interceptor: 3, frigate: 1 };

      const beta = neutralPool[0];
      createCleanPlayerColony(state, beta, 'Beta-Frontier', 620, 340);
      beta.stationedShips = { scout: 0, colony_ship: 0, interceptor: 0, frigate: 0 };

      fPlayer.blueprints = ['frigate_hull'];
      activeAsteroids = [home, beta];
      session.secondaryAsteroidId = beta.id;
      session.targetAsteroidId = beta.id;
      session.initialCounts.shipsQueuedOrBuilt = 0;
      break;
    }

    case 'fleet_assault': {
      createCleanPlayerColony(state, home, 'Vanguard-Yard', 300, 340);
      placeInitialBuilding(home, 'shipyard', allocId(state, 'bld'));
      placeInitialBuilding(home, 'solar_array', allocId(state, 'bld'));
      recomputeColonyStats(home);
      home.stationedShips = { scout: 1, colony_ship: 0, interceptor: 4, frigate: 2 };

      brakHome.name = 'Brak-Outpost';
      brakHome.x = 610;
      brakHome.y = 340;
      brakHome.scannedByPlayer = true;
      brakHome.intelTimer = 99999;
      brakHome.shieldCurrent = 0;
      brakHome.shieldMax = 0;
      brakHome.buildings = brakHome.buildings.filter((b) => b.type === 'command_hub' || b.type === 'solar_array' || b.type === 'defense_laser').slice(0, 3);
      brakHome.stationedShips = { scout: 0, colony_ship: 0, interceptor: 1, frigate: 0 };
      recomputeColonyStats(brakHome);

      fPlayer.blueprints = ['frigate_hull'];
      activeAsteroids = [home, brakHome];
      session.targetAsteroidId = brakHome.id;
      break;
    }

    case 'missile_warfare': {
      createCleanPlayerColony(state, home, 'Nova-Battery', 300, 340);
      placeInitialBuilding(home, 'missile_silo', allocId(state, 'bld'));
      placeInitialBuilding(home, 'solar_array', allocId(state, 'bld'));
      recomputeColonyStats(home);
      home.missiles = { standard: 1, emp: 2, cluster: 2, nuclear: 1 };
      fPlayer.blueprints = ['emp_warhead', 'cluster_warhead', 'nuclear_warhead'];

      maunaHome.name = 'Mauna-Citadel';
      maunaHome.x = 610;
      maunaHome.y = 340;
      maunaHome.scannedByPlayer = true;
      maunaHome.intelTimer = 99999;
      maunaHome.buildings = [];
      for (const t of maunaHome.tiles) t.buildingId = null;
      placeInitialBuilding(maunaHome, 'command_hub', allocId(state, 'bld'));
      placeInitialBuilding(maunaHome, 'fusion_reactor', allocId(state, 'bld'));
      placeInitialBuilding(maunaHome, 'shield_gen', allocId(state, 'bld'));
      placeInitialBuilding(maunaHome, 'defense_laser', allocId(state, 'bld'));
      placeInitialBuilding(maunaHome, 'habitat_dome', allocId(state, 'bld'));
      recomputeColonyStats(maunaHome);
      maunaHome.shieldCurrent = maunaHome.shieldMax;

      activeAsteroids = [home, maunaHome];
      session.targetAsteroidId = maunaHome.id;
      break;
    }

    case 'missile_defense': {
      createCleanPlayerColony(state, home, 'Aegis-Prime', 490, 340);
      placeInitialBuilding(home, 'fusion_reactor', allocId(state, 'bld'));
      recomputeColonyStats(home);
      fPlayer.blueprints = ['shield_gen', 'fusion_reactor'];

      brakHome.name = 'Brak-Launcher';
      brakHome.x = 890;
      brakHome.y = 140;
      brakHome.scannedByPlayer = true;
      activeAsteroids = [home, brakHome];
      session.targetAsteroidId = brakHome.id;

      // Stage 3 inbound enemy missiles with ~60–81s flight time at 1x so player can finish Laser (28s) + Shield (46s)!
      const offsets = [0, 75, 150];
      for (const off of offsets) {
        const mx = brakHome.x + off;
        const my = brakHome.y - off * 0.4;
        const dx = home.x - mx;
        const dy = home.y - my;
        const dist = Math.hypot(dx, dy);
        const speed = 7.5;
        state.missiles.push({
          id: allocId(state, 'msl'),
          owner: 'brak',
          warhead: 'standard',
          fromAsteroidId: brakHome.id,
          targetAsteroidId: home.id,
          x: mx,
          y: my,
          vx: (dx / dist) * speed,
          vy: (dy / dist) * speed,
          speed,
          hp: 1,
        });
      }
      break;
    }

    case 'fleet_defense': {
      createCleanPlayerColony(state, home, 'Main-Yard', 250, 340);
      placeInitialBuilding(home, 'shipyard', allocId(state, 'bld'));
      placeInitialBuilding(home, 'solar_array', allocId(state, 'bld'));
      recomputeColonyStats(home);
      home.stationedShips = { scout: 0, colony_ship: 0, interceptor: 4, frigate: 1 };

      const frontier = neutralPool[0];
      createCleanPlayerColony(state, frontier, 'Frontier-Rock', 500, 340);
      placeInitialBuilding(frontier, 'defense_laser', allocId(state, 'bld'));
      recomputeColonyStats(frontier);
      frontier.stationedShips = { scout: 0, colony_ship: 0, interceptor: 0, frigate: 0 };

      maunaHome.name = 'Mauna-Hive';
      maunaHome.x = 890;
      maunaHome.y = 200;
      maunaHome.scannedByPlayer = true;

      // Stage an inbound Mauna raid fleet heading for Frontier-Rock (~41s flight time at 1x while Main-Yard reinforcements take ~14.7s!)
      state.fleets.push({
        id: allocId(state, 'flt'),
        owner: 'mauna',
        fromAsteroidId: maunaHome.id,
        targetAsteroidId: frontier.id,
        mission: 'attack',
        ships: { scout: 0, colony_ship: 0, interceptor: 4, frigate: 0 },
        x: maunaHome.x,
        y: maunaHome.y,
        speed: 10,
        hp: 260,
        maxHp: 260,
      });

      activeAsteroids = [home, frontier, maunaHome];
      session.secondaryAsteroidId = frontier.id;
      session.targetAsteroidId = frontier.id;
      break;
    }

    case 'diplomacy_espionage': {
      createCleanPlayerColony(state, home, 'Envoy-Station', 300, 340);
      placeInitialBuilding(home, 'spy_uplink', allocId(state, 'bld'));
      placeInitialBuilding(home, 'solar_array', allocId(state, 'bld'));
      recomputeColonyStats(home);
      fPlayer.blueprints = ['spy_uplink'];

      rigHome.name = 'Rigel-Exchange';
      rigHome.x = 640;
      rigHome.y = 210;
      rigHome.scannedByPlayer = true;
      state.factions.rigellian.relationToPlayer = 32;
      state.factions.rigellian.treatyWithPlayer = 'neutral';

      vexHome.name = 'Vex-Shadow';
      vexHome.x = 640;
      vexHome.y = 470;
      vexHome.scannedByPlayer = true;
      vexHome.buildings = vexHome.buildings.filter((b) => b.type !== 'spy_uplink');
      recomputeColonyStats(vexHome);
      vexHome.shieldCurrent = vexHome.shieldMax;

      state.diplomaticInbox = [
        {
          id: allocId(state, 'msg'),
          from: 'rigellian',
          day: 1,
          kind: 'greeting',
          text: 'Commander: The Rigellian Combine welcomes open commerce. Acknowledge this transmission and dispatch a Trade Pact envoy when ready.',
          resolved: false,
        },
      ];

      activeAsteroids = [home, rigHome, vexHome];
      session.targetAsteroidId = vexHome.id;
      break;
    }

    case 'asteroid_engines': {
      createCleanPlayerColony(state, home, 'Rammer-Rock', 340, 340);
      placeInitialBuilding(home, 'fusion_reactor', allocId(state, 'bld'));
      recomputeColonyStats(home);
      fPlayer.blueprints = ['asteroid_engine', 'fusion_reactor'];

      brakHome.name = 'Brak-Target';
      brakHome.x = 560;
      brakHome.y = 340;
      brakHome.scannedByPlayer = true;
      brakHome.vx = 0;
      brakHome.vy = 0;
      brakHome.shieldCurrent = 0;

      activeAsteroids = [home, brakHome];
      session.targetAsteroidId = brakHome.id;
      break;
    }
  }

  state.asteroids = activeAsteroids;
  // Mark non-present AI factions as inactive in this micro-scenario
  for (const fid of ['rigellian', 'mauna', 'brak', 'vexari'] as const) {
    state.factions[fid].alive = activeAsteroids.some((a) => a.owner === fid);
  }

  return { state, session };
}

export function evaluateDemoSession(
  state: GameState,
  session: ActiveDemoSession,
  ui: DemoUiContext
): DemoEvalResult {
  if (session.status !== 'playing') {
    return {
      tasks: [],
      status: session.status,
      failReason: session.failReason,
    };
  }

  const primary = state.asteroids.find((a) => a.id === session.primaryAsteroidId);
  const secondary = session.secondaryAsteroidId
    ? state.asteroids.find((a) => a.id === session.secondaryAsteroidId)
    : undefined;
  const target = session.targetAsteroidId
    ? state.asteroids.find((a) => a.id === session.targetAsteroidId)
    : undefined;

  let tasks: DemoTaskStatus[] = [];
  let failReason: string | undefined;
  let highlightAsteroidId: string | null = null;
  let highlightTiles: { x: number; y: number }[] = [];
  let highlightSelector: string | null = null;
  let locateTab: DemoEvalResult['locateTab'] = 'sector';
  let locateAsteroidId: string | null = session.primaryAsteroidId;

  const buildingPct = (
    ast: Asteroid | undefined,
    pred: (b: Asteroid['buildings'][number]) => boolean
  ): number | null => {
    if (!ast) return null;
    const inProg = ast.buildings.find((b) => pred(b) && b.buildProgress < 1);
    return inProg ? Math.min(99, Math.round(inProg.buildProgress * 100)) : null;
  };

  switch (session.demoId) {
    case 'colony_mining': {
      const enteredSurface = ui.activeTab === 'colony' || Boolean(session.flags.enteredColony);
      if (enteredSurface) session.flags.enteredColony = true;

      const isVeinMine = (b: Asteroid['buildings'][number]) => {
        if (b.type !== 'ore_mine' || !primary) return false;
        const t = primary.tiles[b.y * primary.gridSize + b.x];
        return t?.terrain === 'vein';
      };
      const minePlaced = Boolean(primary?.buildings.some((b) => isVeinMine(b)));
      const mineFinished = Boolean(primary?.buildings.some((b) => isVeinMine(b) && b.buildProgress >= 1));
      const minePct = mineFinished ? null : buildingPct(primary, isVeinMine);

      if (!session.briefingOpen && enteredSurface && state.speed === 0 && !mineFinished) {
        session.flags.pausedBeforeMine = true;
      }
      const pausedBeforeMine = Boolean(session.flags.pausedBeforeMine);

      if (!session.briefingOpen && minePlaced && state.speed >= 2) {
        session.flags.fastForwardedMine = true;
      }
      const fastForwardedMine = Boolean(session.flags.fastForwardedMine);

      if (!session.briefingOpen && mineFinished && state.speed === 1) {
        session.flags.resumedNormalAfterMine = true;
      }
      const resumedNormalAfterMine = Boolean(session.flags.resumedNormalAfterMine);

      const hasRefinery = Boolean(
        primary?.buildings.some((b) => b.type === 'ore_refinery' && b.buildProgress >= 1)
      );
      const refPct = hasRefinery ? null : buildingPct(primary, (b) => b.type === 'ore_refinery');

      tasks = [
        { id: 'surface', label: 'Enter Colony Surface view', done: enteredSurface },
        { id: 'pause', label: 'Pause the game (⏸) before building the Mine', done: pausedBeforeMine },
        {
          id: 'vein_mine',
          label:
            minePct !== null
              ? `Build Auto Ore Mine on a glowing vein (building ${minePct}%)`
              : 'Build Auto Ore Mine on a glowing vein',
          done: mineFinished,
        },
        { id: 'fast_forward', label: 'Fast-forward (2×, 4×, or 8×) while the Mine builds', done: fastForwardedMine },
        { id: 'resume_normal', label: 'Resume normal speed (1×) after Mine is built', done: resumedNormalAfterMine },
        {
          id: 'refinery',
          label:
            refPct !== null
              ? `Build an Ore Refinery (+45% output — building ${refPct}%)`
              : 'Build an Ore Refinery (+45% output)',
          done: hasRefinery,
        },
      ];

      if (!enteredSurface) {
        highlightAsteroidId = primary?.id ?? null;
        highlightSelector = '[data-action="enter-colony"], [data-tab="colony"]';
        locateTab = 'colony';
      } else if (!pausedBeforeMine) {
        highlightSelector = '[data-action="set-speed"][data-speed="0"]';
        locateTab = 'colony';
      } else if (!minePlaced && primary) {
        highlightTiles = primary.tiles
          .filter((t) => t.terrain === 'vein' && t.buildingId === null)
          .map((t) => ({ x: t.x, y: t.y }));
        highlightSelector = '[data-action="select-build"][data-type="ore_mine"]';
        locateTab = 'colony';
      } else if (!fastForwardedMine || (!mineFinished && state.speed === 0)) {
        highlightSelector =
          '[data-action="set-speed"][data-speed="2"], [data-action="set-speed"][data-speed="4"], [data-action="set-speed"][data-speed="8"]';
        locateTab = 'colony';
      } else if (!mineFinished) {
        locateTab = 'colony';
      } else if (!resumedNormalAfterMine) {
        highlightSelector = '[data-action="set-speed"][data-speed="1"]';
        locateTab = 'colony';
      } else if (!hasRefinery) {
        if (refPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="ore_refinery"]';
        }
        locateTab = 'colony';
      }
      break;
    }

    case 'colony_crisis': {
      const powerFixed = Boolean(primary && primary.powerProduced >= primary.powerConsumed);
      const solarPct = powerFixed ? null : buildingPct(primary, (b) => b.type === 'solar_array' || b.type === 'fusion_reactor');
      const foodFixed = Boolean(primary && primary.foodProduced >= primary.population);
      const hydroPct = foodFixed ? null : buildingPct(primary, (b) => b.type === 'hydro_farm');
      const hasRepairBayBuilt = Boolean(
        primary?.buildings.some((b) => b.type === 'repair_bay' && b.buildProgress >= 1)
      );
      const repBuildPct = hasRepairBayBuilt ? null : buildingPct(primary, (b) => b.type === 'repair_bay');
      const damagedBld = primary?.buildings.find((b) => b.buildProgress >= 1 && b.hp < b.maxHp);
      const allRepaired = Boolean(
        primary && hasRepairBayBuilt && primary.buildings.every((b) => b.buildProgress >= 1 && b.hp >= b.maxHp)
      );

      let repairLabel = 'Build Repair Facility (REP) & finish repairing Habitat';
      if (!allRepaired) {
        if (repBuildPct !== null) {
          repairLabel = `Build Repair Facility (REP — building ${repBuildPct}%)`;
        } else if (hasRepairBayBuilt && damagedBld) {
          const hpPct = Math.min(99, Math.round((damagedBld.hp / Math.max(1, damagedBld.maxHp)) * 100));
          repairLabel = `Wait for Repair Facility to restore Habitat (${hpPct}% HP)`;
        }
      }

      tasks = [
        {
          id: 'power',
          label:
            solarPct !== null
              ? `Restore Power (MW produced ≥ consumed — building ${solarPct}%)`
              : 'Restore Power (MW produced ≥ consumed)',
          done: powerFixed,
        },
        {
          id: 'food',
          label:
            hydroPct !== null
              ? `Build Hydroponics Bay (Food ≥ Pop — building ${hydroPct}%)`
              : 'Build Hydroponics Bay (Food ≥ Pop)',
          done: foodFixed,
        },
        { id: 'repair', label: repairLabel, done: allRepaired },
      ];
      locateTab = 'colony';
      if (!powerFixed) {
        if (solarPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="solar_array"]';
        }
      } else if (!foodFixed) {
        if (hydroPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="hydro_farm"]';
        }
      } else if (!allRepaired && primary) {
        if (!hasRepairBayBuilt && repBuildPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="repair_bay"]';
        } else if (damagedBld) {
          highlightTiles = [{ x: damagedBld.x, y: damagedBld.y }];
        }
      }
      break;
    }

    case 'scout_colonize': {
      const scanned = Boolean(target?.scannedByPlayer);
      const colonized = target?.owner === 'player' || getFactionColonies(state, 'player').length >= 2;

      tasks = [
        { id: 'scout', label: `Send Scout Probe to scan ${target?.name ?? 'rock'}`, done: scanned },
        { id: 'colonize', label: `Colonize ${target?.name ?? 'scanned asteroid'}`, done: colonized },
      ];
      highlightAsteroidId = target?.id ?? null;
      locateAsteroidId = target?.id ?? null;
      if (!scanned) {
        highlightSelector = '[data-action="quick-scout"]';
      } else if (!colonized) {
        highlightSelector = '[data-action="quick-colonize"]';
      }
      break;
    }

    case 'tetracorp_economy': {
      const licensed = state.factions.player.blueprints.length >= 2; // started with trade_beacon
      const hiredAdvisor = state.market.hiredAdvisors.length >= 1;
      const soldOre = state.market.totalSales > 0;
      const builtRelay = countFactionBuildings(state, 'player', 'trade_beacon') > 0;
      const relayPct = builtRelay ? null : buildingPct(primary, (b) => b.type === 'trade_beacon');

      tasks = [
        { id: 'bp', label: 'License any Sci-Tek Blueprint in TRADE', done: licensed },
        { id: 'adv', label: 'Hire a Sector Advisor in TRADE', done: hiredAdvisor },
        { id: 'sell', label: 'Sell ore to the docked Freighter', done: soldOre },
        {
          id: 'relay',
          label:
            relayPct !== null
              ? `Build a TetraCorp Relay (TRD — building ${relayPct}%)`
              : 'Build a TetraCorp Relay (TRD) on colony',
          done: builtRelay,
        },
      ];
      if (!licensed || !hiredAdvisor || !soldOre) {
        locateTab = 'tetracorp';
        highlightSelector = '[data-tab="tetracorp"]';
      } else {
        locateTab = 'colony';
        if (relayPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="trade_beacon"]';
        }
      }
      break;
    }

    case 'fleet_management': {
      const shipBuilt = state.stats.shipsBuilt >= 1;
      const activeShipJob = primary?.shipQueue[0];
      const shipPct = !shipBuilt && activeShipJob ? Math.min(99, Math.round(activeShipJob.progress * 100)) : null;

      const reinforced = Boolean(
        session.flags.dispatchedReinforce ||
          state.fleets.some((f) => f.owner === 'player' && f.mission === 'reinforce') ||
          (secondary &&
            secondary.stationedShips.interceptor + secondary.stationedShips.frigate + secondary.stationedShips.scout > 0)
      );
      if (reinforced) session.flags.dispatchedReinforce = true;

      const arrived = Boolean(
        secondary &&
          secondary.stationedShips.interceptor + secondary.stationedShips.frigate + secondary.stationedShips.scout > 0
      );

      tasks = [
        {
          id: 'queue',
          label:
            shipPct !== null
              ? `Build a warship (+INT or +FRG — building ${shipPct}%)`
              : 'Build a warship (+INT or +FRG) in FLEET',
          done: shipBuilt,
        },
        { id: 'reinforce', label: `Dispatch REINFORCE fleet to ${secondary?.name ?? 'Beta'}`, done: reinforced },
        { id: 'arrive', label: `Wait for reinforcements to dock at ${secondary?.name ?? 'Beta'}`, done: arrived },
      ];
      if (!shipBuilt && shipPct === null) {
        locateTab = 'fleets';
        highlightSelector = '[data-tab="fleets"], [data-action="queue-ship"]';
      } else if (!reinforced) {
        locateTab = 'fleets';
        highlightAsteroidId = secondary?.id ?? null;
        highlightSelector = '[data-action="start-fleet-target"][data-mission="reinforce"]';
      } else if (!arrived) {
        locateTab = 'sector';
        highlightAsteroidId = secondary?.id ?? null;
        locateAsteroidId = secondary?.id ?? null;
      } else if (!shipBuilt) {
        locateTab = 'fleets';
      }
      break;
    }

    case 'fleet_assault': {
      const activeBattleHere = (state.battles ?? []).find(
        (b) => b.asteroidId === target?.id && b.attackerFaction === 'player'
      );
      const launchedRaid = Boolean(
        session.flags.launchedRaid ||
          state.fleets.some((f) => f.owner === 'player' && f.mission === 'attack') ||
          Boolean(activeBattleHere) ||
          target?.owner === 'player'
      );
      if (launchedRaid) session.flags.launchedRaid = true;

      const captured = target?.owner === 'player';

      tasks = [
        { id: 'raid', label: `Dispatch Attack Fleet to ${target?.name ?? 'Brak-Outpost'}`, done: launchedRaid },
        {
          id: 'capture',
          label: activeBattleHere
            ? `Win live orbital battle & capture ${target?.name ?? 'enemy'} (tap WATCH BATTLE!)`
            : `Overwhelm defenses & capture ${target?.name ?? 'enemy'}`,
          done: captured,
        },
      ];
      highlightAsteroidId = target?.id ?? null;
      locateAsteroidId = target?.id ?? null;
      if (!launchedRaid) {
        highlightSelector = '[data-action="quick-attack"], [data-action="start-fleet-target"][data-mission="attack"]';
      } else if (activeBattleHere && ui.activeTab !== 'colony') {
        highlightSelector = '[data-action="watch-battle"]';
        locateTab = 'colony';
      }

      // Fail check: lost player home colony OR zero combat ships (stationed, in flight, or in battle!) & no credits to build more
      const playerCols = getFactionColonies(state, 'player');
      const battlePlayerShips = (state.battles ?? []).reduce(
        (acc, b) => acc + b.ships.filter((s) => s.owner === 'player' && s.hp > 0).length,
        0
      );
      const combatShips =
        playerCols.reduce((a, c) => a + c.stationedShips.interceptor + c.stationedShips.frigate + c.shipQueue.length, 0) +
        state.fleets.filter((f) => f.owner === 'player' && (f.mission === 'attack' || f.mission === 'reinforce')).length +
        battlePlayerShips;
      if (playerCols.length === 0) {
        failReason = 'Your base was lost before capturing the enemy outpost.';
      } else if (!captured && combatShips === 0 && state.factions.player.credits < 260) {
        failReason = 'Your strike fleet was destroyed and treasury cannot rebuild.';
      }
      break;
    }

    case 'missile_warfare': {
      const empHit = Boolean(
        session.flags.empHit ||
          (target && (target.empStormTimer > 0 || target.shieldCurrent < target.shieldMax))
      );
      if (empHit) session.flags.empHit = true;

      const heavyHit = Boolean(
        session.flags.heavyHit ||
          !target?.owner ||
          (empHit &&
            target &&
            (target.tiles.some((t) => t.terrain === 'crater') ||
              target.buildings.length < 5 ||
              target.buildings.some((b) => b.hp < b.maxHp)))
      );
      if (heavyHit) session.flags.heavyHit = true;

      tasks = [
        { id: 'emp', label: `Strike ${target?.name ?? 'target'} with an Arc-Pulse EMP`, done: empHit },
        { id: 'heavy', label: 'Follow up with Cluster or Nuclear warhead', done: heavyHit },
      ];
      highlightAsteroidId = target?.id ?? null;
      locateAsteroidId = target?.id ?? null;
      highlightSelector = '[data-action="start-missile-target"], [data-action="quick-missile-menu"]';

      // Fail check: ran out of all missiles in stock, queue, space flight, and surface descent before completing
      const stockTotal = primary
        ? primary.missiles.standard + primary.missiles.emp + primary.missiles.cluster + primary.missiles.nuclear + primary.missileQueue.length
        : 0;
      const inFlight =
        state.missiles.filter((m) => m.owner === 'player').length +
        (state.surfaceMissiles ?? []).filter((m) => m.owner === 'player').length;
      if (!primary || primary.owner !== 'player') {
        failReason = 'Your missile battery was lost.';
      } else if ((!empHit || !heavyHit) && stockTotal === 0 && inFlight === 0 && state.factions.player.credits < 220) {
        failReason = 'Out of missiles and credits! Fire EMP first to knock down shields and lasers before launching heavy warheads.';
      }
      break;
    }

    case 'missile_defense': {
      const builtLaser = Boolean(
        primary?.buildings.some((b) => b.type === 'defense_laser' && b.buildProgress >= 1)
      );
      const laserPct = builtLaser ? null : buildingPct(primary, (b) => b.type === 'defense_laser');
      const builtShield = Boolean(
        primary?.buildings.some((b) => b.type === 'shield_gen' && b.buildProgress >= 1)
      );
      const shieldPct = builtShield ? null : buildingPct(primary, (b) => b.type === 'shield_gen');
      const salvoCleared =
        state.missiles.filter((m) => m.targetAsteroidId === primary?.id).length === 0 &&
        (state.surfaceMissiles ?? []).filter((m) => m.asteroidId === primary?.id).length === 0;
      const survived = Boolean(primary && primary.owner === 'player' && salvoCleared && builtLaser && builtShield);

      tasks = [
        {
          id: 'laser',
          label:
            laserPct !== null
              ? `Build a Point-Defense Laser (LAS — building ${laserPct}%)`
              : 'Build a Point-Defense Laser (LAS)',
          done: builtLaser,
        },
        {
          id: 'shield',
          label:
            shieldPct !== null
              ? `Build an Aegis Shield Generator (SHD — building ${shieldPct}%)`
              : 'Build an Aegis Shield Generator (SHD)',
          done: builtShield,
        },
        { id: 'survive', label: 'Survive the incoming 3-missile salvo', done: survived },
      ];
      locateTab = 'colony';
      if (!builtLaser) {
        if (laserPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="defense_laser"], [data-tab="colony"]';
        }
      } else if (!builtShield) {
        if (shieldPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="shield_gen"]';
        }
      }

      if (!primary || primary.owner !== 'player') {
        failReason = 'Your colony was destroyed by the Brak missile salvo!';
      } else if (salvoCleared && (!builtLaser || !builtShield)) {
        failReason =
          'The Brak missile salvo impacted before both a Point-Defense Laser and Aegis Shield Generator finished construction! Pause (⏸) right away to place defenses before impact.';
      }
      break;
    }

    case 'fleet_defense': {
      const activeMaunaBattle = (state.battles ?? []).find(
        (b) => b.asteroidId === secondary?.id && b.attackerFaction === 'mauna'
      );
      const playerDefendingInBattle = Boolean(
        activeMaunaBattle && activeMaunaBattle.ships.some((s) => s.owner === 'player' && s.hp > 0)
      );
      const reinforced = Boolean(
        session.flags.dispatchedReinforce ||
          state.fleets.some((f) => f.owner === 'player' && f.mission === 'reinforce') ||
          (secondary && secondary.stationedShips.interceptor + secondary.stationedShips.frigate > 0) ||
          playerDefendingInBattle
      );
      if (reinforced) session.flags.dispatchedReinforce = true;

      const raidOver =
        state.fleets.filter((f) => f.owner === 'mauna' && f.targetAsteroidId === secondary?.id).length === 0 &&
        !activeMaunaBattle;
      const defended = Boolean(secondary && secondary.owner === 'player' && raidOver);

      tasks = [
        { id: 'reinf', label: `Reinforce ${secondary?.name ?? 'Frontier-Rock'} from Main-Yard`, done: reinforced },
        {
          id: 'repel',
          label: activeMaunaBattle
            ? 'Repel the Mauna raiders in live orbital battle (tap WATCH BATTLE!)'
            : 'Repel the incoming Mauna raiding fleet',
          done: defended,
        },
      ];
      highlightAsteroidId = secondary?.id ?? null;
      locateAsteroidId = secondary?.id ?? null;
      if (!reinforced) {
        locateTab = 'fleets';
        highlightSelector = '[data-tab="fleets"], [data-action="start-fleet-target"][data-mission="reinforce"]';
      } else if (activeMaunaBattle && ui.activeTab !== 'colony') {
        locateTab = 'colony';
        highlightSelector = '[data-action="watch-battle"]';
      }

      if (!secondary || secondary.owner !== 'player') {
        failReason = 'Frontier-Rock was captured by the Mauna strike wing! Send reinforcements immediately from Main-Yard.';
      }
      break;
    }

    case 'diplomacy_espionage': {
      // Speed up envoy deliberation in demo mode so player doesn't wait long
      for (const p of state.pendingProposals) {
        if (p.remainingSeconds > 6) {
          p.remainingSeconds = 6;
          p.totalSeconds = 6;
        }
      }

      const handledInbox = state.diplomaticInbox.every((m) => m.kind !== 'greeting' || m.resolved);
      const sentOrSignedTrade = Boolean(
        session.flags.sentTrade ||
          state.pendingProposals.some((p) => p.targetFaction === 'rigellian') ||
          state.factions.rigellian.treatyWithPlayer === 'trade' ||
          state.diplomaticInbox.some((m) => m.from === 'rigellian' && (m.kind === 'proposal_accepted' || m.kind === 'proposal_rejected'))
      );
      if (sentOrSignedTrade) session.flags.sentTrade = true;

      const ranRecon = Boolean(session.flags.ranRecon || (target && target.intelTimer > 0));
      const ranSabotage = Boolean(session.flags.ranSabotage || (target && target.empStormTimer > 0));

      tasks = [
        { id: 'inbox', label: 'Acknowledge incoming Rigellian hail in DIPLO', done: handledInbox },
        { id: 'envoy', label: 'Propose Trade Pact & Dispatch Envoy to Rigellians', done: sentOrSignedTrade },
        { id: 'recon', label: 'Run Deep Telemetry Tap (Recon) on Vex-Shadow', done: ranRecon },
        { id: 'sabotage', label: 'Run Grid Overload sabotage on Vex-Shadow', done: ranSabotage },
      ];
      locateTab = 'diplomacy';
      highlightSelector = '[data-tab="diplomacy"]';
      break;
    }

    case 'asteroid_engines': {
      const rammed = state.stats.asteroidImpacts >= 1;
      const builtEngine = Boolean(
        session.flags.builtEngine ||
          primary?.buildings.some((b) => b.type === 'asteroid_engine' && b.buildProgress >= 1) ||
          rammed
      );
      if (builtEngine) session.flags.builtEngine = true;
      const engPct = builtEngine ? null : buildingPct(primary, (b) => b.type === 'asteroid_engine');
      const aimedThruster = Boolean(session.flags.aimedThruster || primary?.thrusterTarget !== null || rammed);
      if (aimedThruster) session.flags.aimedThruster = true;

      tasks = [
        {
          id: 'engine',
          label:
            engPct !== null
              ? `Build a Mass-Driver Engine (ENG — building ${engPct}%)`
              : 'Build a Mass-Driver Engine (ENG) on Rammer-Rock',
          done: builtEngine,
        },
        { id: 'aim', label: 'Aim Thrusters on Sector Map into Brak-Target', done: aimedThruster },
        { id: 'ram', label: 'Trigger a Kinetic Asteroid Collision!', done: rammed },
      ];
      if (!builtEngine) {
        locateTab = 'colony';
        if (engPct === null) {
          highlightSelector = '[data-action="select-build"][data-type="asteroid_engine"]';
        }
      } else {
        locateTab = 'sector';
        highlightAsteroidId = target?.id ?? null;
        locateAsteroidId = target?.id ?? null;
        if (!aimedThruster) {
          highlightSelector = '[data-action="start-thruster-target"]';
        }
      }

      if (!primary || primary.owner !== 'player') {
        failReason = 'Rammer-Rock was destroyed before completing the kinetic strike.';
      }
      break;
    }
  }

  if (session.briefingOpen) {
    return {
      tasks,
      status: 'playing',
      highlightAsteroidId,
      highlightTiles,
      highlightSelector,
      locateTab,
      locateAsteroidId,
    };
  }

  if (failReason) {
    session.status = 'failed';
    session.failReason = failReason;
    state.speed = 0;
    return { tasks, status: 'failed', failReason, highlightAsteroidId, highlightTiles, highlightSelector, locateTab, locateAsteroidId };
  }

  if (tasks.length > 0 && tasks.every((t) => t.done)) {
    session.status = 'completed';
    state.speed = 0;
    return { tasks, status: 'completed', highlightAsteroidId, highlightTiles, highlightSelector, locateTab, locateAsteroidId };
  }

  return {
    tasks,
    status: 'playing',
    highlightAsteroidId,
    highlightTiles,
    highlightSelector,
    locateTab,
    locateAsteroidId,
  };
}
