import {
  ADVISORS,
  AGENT_ROLES,
  ALL_FACTION_IDS,
  BLUEPRINTS,
  BUILDINGS,
  ESPIONAGE_OPS,
  MISSILE_CHASSIS,
  ORE_LIST,
  ORES,
  SECONDS_PER_DAY,
  SHIP_CLASS_LIST,
  SHIPS,
  WARHEAD_LIST,
  WARHEADS,
  emptyMissileBag,
  emptyShipBag,
  totalOreInBag,
  totalShipsInBag,
} from '../data/catalog';
import {
  createBuildingInstance,
  recomputeColonyStats,
  syncFactionOreStock,
} from './generator';
import type {
  AdvisorId,
  AgentEntity,
  AlertLogEntry,
  Asteroid,
  BlueprintId,
  BuildingType,
  DiplomaticActionType,
  DiplomaticFactor,
  EspionageOpType,
  FactionId,
  FleetInFlight,
  GameState,
  LogisticsRole,
  MissileChassis,
  OreBag,
  OreType,
  PendingDiplomaticProposal,
  ShipClass,
  TreatyType,
  VisualEffect,
  WarheadType,
} from '../types/game';

export type SoundCue =
  | 'click'
  | 'build'
  | 'complete'
  | 'missile'
  | 'laser'
  | 'explosion'
  | 'emp'
  | 'nuke'
  | 'scan'
  | 'convoy'
  | 'hail'
  | 'alert'
  | 'cash'
  | 'spy';

export interface CommandResult {
  ok: boolean;
  message: string;
  sound?: SoundCue;
}

export function allocId(state: GameState, prefix: string): string {
  const id = `${prefix}_${state.nextEntityId}`;
  state.nextEntityId += 1;
  return id;
}

export function pushAlert(
  state: GameState,
  severity: AlertLogEntry['severity'],
  title: string,
  detail: string,
  extra?: { asteroidId?: string; factionId?: FactionId; autoPauseKind?: 'danger' | 'convoy' | 'diplomacy' }
): void {
  state.alerts.unshift({
    id: allocId(state, 'alr'),
    day: state.stardateDay,
    severity,
    title,
    detail,
    asteroidId: extra?.asteroidId,
    factionId: extra?.factionId,
  });
  if (state.alerts.length > 75) {
    state.alerts.length = 75;
  }

  if (extra?.autoPauseKind === 'danger' && state.settings.autoPauseOnDanger && state.speed > 0) {
    state.speed = 0;
    state.pausedBeforeAlert = true;
  } else if (extra?.autoPauseKind === 'convoy' && state.settings.autoPauseOnConvoy && state.speed > 0) {
    state.speed = 0;
    state.pausedBeforeAlert = true;
  } else if (extra?.autoPauseKind === 'diplomacy' && state.settings.autoPauseOnDiplomacy && state.speed > 0) {
    state.speed = 0;
    state.pausedBeforeAlert = true;
  }
}

export function addEffect(
  state: GameState,
  effect: Omit<VisualEffect, 'id' | 'age'>
): void {
  state.effects.push({
    ...effect,
    id: allocId(state, 'fx'),
    age: 0,
  });
  if (state.effects.length > 95) {
    state.effects.splice(0, state.effects.length - 95);
  }
}

export function getFactionColonies(state: GameState, factionId: FactionId): Asteroid[] {
  return state.asteroids.filter((a) => a.owner === factionId);
}

export function countFactionBuildings(
  state: GameState,
  factionId: FactionId,
  type: BuildingType
): number {
  let count = 0;
  for (const ast of state.asteroids) {
    if (ast.owner !== factionId) continue;
    for (const b of ast.buildings) {
      if (b.type === type && b.buildProgress >= 1 && b.enabled) count++;
    }
  }
  return count;
}

export function setFactionRelation(
  state: GameState,
  a: FactionId,
  b: FactionId,
  deltaOrExact: number,
  mode: 'delta' | 'exact' = 'delta'
): number {
  if (a === b) return 100;
  const cur =
    state.relationsMatrix?.[a]?.[b] ??
    (a === 'player'
      ? state.factions[b]?.relationToPlayer ?? 0
      : b === 'player'
        ? state.factions[a]?.relationToPlayer ?? 0
        : 0);
  const next = Math.max(-100, Math.min(100, mode === 'delta' ? cur + deltaOrExact : deltaOrExact));
  if (state.relationsMatrix?.[a]) state.relationsMatrix[a][b] = next;
  if (state.relationsMatrix?.[b]) state.relationsMatrix[b][a] = next;
  if (a === 'player' && state.factions[b]) state.factions[b].relationToPlayer = next;
  if (b === 'player' && state.factions[a]) state.factions[a].relationToPlayer = next;
  return next;
}

export function setFactionTreaty(
  state: GameState,
  a: FactionId,
  b: FactionId,
  treaty: TreatyType
): void {
  if (a === b) return;
  if (state.treatiesMatrix?.[a]) state.treatiesMatrix[a][b] = treaty;
  if (state.treatiesMatrix?.[b]) state.treatiesMatrix[b][a] = treaty;
  if (a === 'player' && state.factions[b]) state.factions[b].treatyWithPlayer = treaty;
  if (b === 'player' && state.factions[a]) state.factions[a].treatyWithPlayer = treaty;
}

export function getFactionTreaty(state: GameState, a: FactionId, b: FactionId): TreatyType {
  if (a === b) return 'alliance';
  if (a === 'player') return state.factions[b]?.treatyWithPlayer ?? 'neutral';
  if (b === 'player') return state.factions[a]?.treatyWithPlayer ?? 'neutral';
  return state.treatiesMatrix?.[a]?.[b] ?? 'neutral';
}

export function getFactionRelation(state: GameState, a: FactionId, b: FactionId): number {
  if (a === b) return 100;
  if (a === 'player') return state.factions[b]?.relationToPlayer ?? 0;
  if (b === 'player') return state.factions[a]?.relationToPlayer ?? 0;
  return state.relationsMatrix?.[a]?.[b] ?? 0;
}

export function hasAdvisor(state: GameState, advisor: AdvisorId): boolean {
  if (state.market.hiredAdvisors.includes(advisor)) return true;
  const roleMap: Record<AdvisorId, AgentEntity['role']> = {
    engineer: 'engineer',
    miner: 'geologist',
    tactician: 'tactician',
    spymaster: 'spy',
    broker: 'diplomat',
  };
  const role = roleMap[advisor];
  return (state.agents ?? []).some(
    (a) => a.role === role && (a.status === 'stationed' || a.status === 'undercover')
  );
}

export function getColonyAgentBonuses(state: GameState, ast: Asteroid): {
  buildMult: number;
  repairMult: number;
  miningMult: number;
  combatMult: number;
  crimeReduction: number;
  taxMult: number;
  moraleBonus: number;
} {
  let buildMult = 1.0;
  let repairMult = 1.0;
  let miningMult = 1.0;
  let combatMult = 1.0;
  let crimeReduction = 0;
  let taxMult = 1.0;
  let moraleBonus = 0;

  if (ast.owner !== 'player') {
    return { buildMult, repairMult, miningMult, combatMult, crimeReduction, taxMult, moraleBonus };
  }

  const stationedHere = (state.agents ?? []).filter(
    (a) => a.status === 'stationed' && a.asteroidId === ast.id
  );
  for (const ag of stationedHere) {
    if (ag.role === 'engineer') {
      buildMult += 0.15 * ag.skill;
      repairMult += 0.2 * ag.skill;
    } else if (ag.role === 'geologist') {
      miningMult += 0.18 * ag.skill;
    } else if (ag.role === 'tactician') {
      combatMult += 0.12 * ag.skill;
    } else if (ag.role === 'governor') {
      crimeReduction += 12 * ag.skill;
      taxMult += 0.1 * ag.skill;
      moraleBonus += 4 * ag.skill;
    }
  }

  // Legacy advisor fallback if hired via old API without stationed agents on this rock
  if (buildMult === 1.0 && hasAdvisor(state, 'engineer')) {
    buildMult = 1.18;
    repairMult = 1.25;
  }
  if (miningMult === 1.0 && hasAdvisor(state, 'miner')) {
    miningMult = 1.16;
  }
  if (combatMult === 1.0 && hasAdvisor(state, 'tactician')) {
    combatMult = 1.15;
  }

  return { buildMult, repairMult, miningMult, combatMult, crimeReduction, taxMult, moraleBonus };
}

export function getColonySensorRadius(state: GameState, ast: Asteroid): number {
  if (!ast.owner || ast.empStormTimer > 0) return 85;
  let radius = 0;
  for (const b of ast.buildings) {
    if (b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0) {
      const def = BUILDINGS[b.type];
      if (def.sensorRange) radius += def.sensorRange;
    }
  }
  if (radius === 0) radius = 160;
  if (state.activeHazard?.kind === 'solar_flare') {
    radius *= 0.55;
  }
  return Math.round(radius);
}

export function isPointInPlayerSensors(
  state: GameState,
  x: number,
  y: number,
  cloaked = false
): boolean {
  if (state.isDemoMode && !state.enforceSensorFogInDemo) {
    return true;
  }
  const flareMult = state.activeHazard?.kind === 'solar_flare' ? 0.55 : 1.0;

  for (const ast of state.asteroids) {
    if (ast.owner !== 'player') continue;
    const rad = getColonySensorRadius(state, ast);
    const dist = Math.hypot(ast.x - x, ast.y - y);
    if (!cloaked) {
      if (dist <= rad) return true;
    } else {
      const hasDeepSensor = ast.buildings.some(
        (b) => b.type === 'sensor_array' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
      );
      const detectR = hasDeepSensor ? rad * 0.55 : Math.max(75, ast.radius + 50);
      if (dist <= detectR) return true;
    }
  }

  // Player Scout Probes in flight project mobile radar!
  for (const flt of state.fleets) {
    if (flt.owner !== 'player' || flt.ships.scout <= 0) continue;
    const scoutR = (SHIPS.scout.sensorRange ?? 160) * flareMult * (cloaked ? 0.5 : 1.0);
    if (Math.hypot(flt.x - x, flt.y - y) <= scoutR) return true;
  }

  return false;
}

export function getOreSellMultiplier(state: GameState): number {
  const relays = countFactionBuildings(state, 'player', 'trade_beacon');
  const diplomatBonus = (state.agents ?? [])
    .filter((a) => a.role === 'diplomat' && a.status === 'stationed')
    .reduce((acc, a) => acc + 0.06 * a.skill, 0);
  const brokerBonus = diplomatBonus > 0 ? Math.min(0.3, diplomatBonus) : hasAdvisor(state, 'broker') ? 0.18 : 0;
  const tradePacts = Object.values(state.factions).filter(
    (f) => f.id !== 'player' && f.alive && (f.treatyWithPlayer === 'trade' || f.treatyWithPlayer === 'alliance')
  ).length;
  return 1 + Math.min(0.4, relays * 0.08) + brokerBonus + tradePacts * 0.06;
}

export function getBuildSpeedMultiplier(
  state: GameState,
  factionId: FactionId,
  asteroid?: Asteroid
): number {
  if (factionId !== 'player') return 1.0;
  if (asteroid) {
    return getColonyAgentBonuses(state, asteroid).buildMult;
  }
  return hasAdvisor(state, 'engineer') ? 1.3 : 1.0;
}

export function canAfford(
  state: GameState,
  factionId: FactionId,
  credits: number,
  ores: Partial<OreBag>,
  asteroid?: Asteroid
): boolean {
  const f = state.factions[factionId];
  if (!f || f.credits < credits) return false;
  const stock = asteroid ? asteroid.oreStock : f.oreStock;
  for (const ore of ORE_LIST) {
    const req = ores[ore] ?? 0;
    if (req > 0 && (stock[ore] ?? 0) < req) return false;
  }
  return true;
}

export function spendResources(
  state: GameState,
  factionId: FactionId,
  credits: number,
  ores: Partial<OreBag>,
  asteroid?: Asteroid
): void {
  const f = state.factions[factionId];
  if (!f) return;
  f.credits = Math.max(0, Math.round(f.credits - credits));

  if (asteroid) {
    for (const ore of ORE_LIST) {
      const req = ores[ore] ?? 0;
      if (req > 0) {
        asteroid.oreStock[ore] = Math.max(0, Number((asteroid.oreStock[ore] - req).toFixed(2)));
      }
    }
    syncFactionOreStock(state, factionId);
    return;
  }

  // Deduct across owned colonies (depots first)
  const cols = getFactionColonies(state, factionId).sort((a, b) => {
    const ar = a.logisticsRole === 'depot' ? 0 : 1;
    const br = b.logisticsRole === 'depot' ? 0 : 1;
    return ar - br;
  });
  for (const ore of ORE_LIST) {
    let rem = ores[ore] ?? 0;
    if (rem <= 0) continue;
    for (const c of cols) {
      if (rem <= 0) break;
      const take = Math.min(c.oreStock[ore] ?? 0, rem);
      if (take > 0) {
        c.oreStock[ore] = Math.max(0, Number((c.oreStock[ore] - take).toFixed(2)));
        rem -= take;
      }
    }
  }
  syncFactionOreStock(state, factionId);
}

export function getColonyRepairRatePerSec(state: GameState, ast: Asteroid): number {
  if (!ast.owner || ast.empStormTimer > 0) return 0;
  const bays = ast.buildings.filter(
    (b) => b.type === 'repair_bay' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
  ).length;
  if (bays === 0) return 0;
  const powerRatio =
    ast.powerConsumed <= 0
      ? 1
      : ast.powerProduced >= ast.powerConsumed
        ? 1
        : Math.max(0.25, ast.powerProduced / ast.powerConsumed);
  const engBonus = getColonyAgentBonuses(state, ast).repairMult;
  return bays * 1.4 * powerRatio * engBonus;
}

export function getPlayerNetIncomePerDay(state: GameState): number {
  let income = 0;
  for (const ast of getFactionColonies(state, 'player')) {
    const ag = getColonyAgentBonuses(state, ast);
    const moraleFactor = 0.5 + ast.morale / 120;
    const taxFactor = (ast.taxRate ?? 10) / 10;
    const crimeDrain = 1 - Math.min(0.6, (ast.crimeLevel ?? 0) / 140);
    income += ast.population * 0.24 * moraleFactor * taxFactor * crimeDrain * ag.taxMult;
    for (const b of ast.buildings) {
      if (b.buildProgress >= 1) {
        income -= BUILDINGS[b.type].upkeepCredits;
      }
    }
  }
  const activeAgents = (state.agents ?? []).filter(
    (a) => a.status === 'stationed' || a.status === 'in_transit' || a.status === 'undercover'
  );
  if (activeAgents.length > 0) {
    for (const a of activeAgents) income -= a.upkeepPerDay;
  } else {
    for (const adv of state.market.hiredAdvisors) {
      income -= ADVISORS[adv].upkeepPerDay;
    }
  }
  for (const f of Object.values(state.factions)) {
    if (f.id !== 'player' && f.alive) {
      if (f.treatyWithPlayer === 'trade') income += 6;
      if (f.treatyWithPlayer === 'alliance') income += 10;
    }
  }
  return Math.round(income);
}

export function setColonyLogisticsRole(
  state: GameState,
  asteroidId: string,
  role: LogisticsRole
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== 'player') return { ok: false, message: 'Invalid colony.' };
  ast.logisticsRole = role;
  const label =
    role === 'depot'
      ? 'CENTRAL DEPOT (receives auto-shuttled ore)'
      : role === 'exporter'
        ? 'MINING EXPORTER (auto-ships surplus ore to Depots)'
        : 'BALANCED (holds local ore)';
  return { ok: true, message: `${ast.name} logistics set to ${label}.`, sound: 'click' };
}

export function setColonyTaxRate(
  state: GameState,
  asteroidId: string,
  taxRate: number
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== 'player') return { ok: false, message: 'Invalid colony.' };
  const clamped = Math.max(0, Math.min(20, Math.round(taxRate / 5) * 5));
  ast.taxRate = clamped;
  return {
    ok: true,
    message: `${ast.name} tax rate set to ${clamped}%${clamped >= 15 ? ' (high tax increases crime!)' : clamped <= 5 ? ' (low tax boosts morale & growth!)' : ''}.`,
    sound: 'click',
  };
}

export function dispatchCargoShuttle(
  state: GameState,
  fromAsteroidId: string,
  targetAsteroidId: string,
  cargo: Partial<OreBag>,
  factionId: FactionId = 'player',
  returnAsteroidId?: string
): CommandResult {
  if (fromAsteroidId === targetAsteroidId) {
    return { ok: false, message: 'Select a different destination colony.' };
  }
  const from = state.asteroids.find((a) => a.id === fromAsteroidId);
  const target = state.asteroids.find((a) => a.id === targetAsteroidId);
  if (!from || !target) return { ok: false, message: 'Invalid asteroid selection.' };
  if (from.owner !== factionId || target.owner !== factionId) {
    return { ok: false, message: 'Cargo shuttles must fly between your own colonies.' };
  }
  if ((from.stationedShips.freighter ?? 0) <= 0) {
    return { ok: false, message: `No Cargo Freighter stationed at ${from.name}.` };
  }

  const cleanCargo: Partial<OreBag> = {};
  let totalCargo = 0;
  for (const ore of ORE_LIST) {
    const req = Math.max(0, Math.floor(cargo[ore] ?? 0));
    const avail = Math.floor(from.oreStock[ore] ?? 0);
    const load = Math.min(req, avail);
    if (load > 0) {
      cleanCargo[ore] = load;
      totalCargo += load;
    }
  }
  if (totalCargo <= 0) {
    return { ok: false, message: 'Select at least 1 unit of local ore to ship.' };
  }

  const capPerShip = SHIPS.freighter.cargoCapacity ?? 80;
  const maxPossible = from.stationedShips.freighter * capPerShip;
  if (totalCargo > maxPossible) {
    return {
      ok: false,
      message: `Cargo (${totalCargo}u) exceeds stationed Freighter capacity (${maxPossible}u).`,
    };
  }

  const freightersNeeded = Math.max(1, Math.ceil(totalCargo / capPerShip));
  from.stationedShips.freighter -= freightersNeeded;
  for (const ore of ORE_LIST) {
    const load = cleanCargo[ore] ?? 0;
    if (load > 0) {
      from.oreStock[ore] = Math.max(0, Number((from.oreStock[ore] - load).toFixed(2)));
    }
  }
  syncFactionOreStock(state, factionId);

  const ships = emptyShipBag();
  ships.freighter = freightersNeeded;

  spawnDepartingShipsVisual(state, from, target, ships, factionId);

  const cloaked = from.buildings.some(
    (b) => b.type === 'cloak_gen' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0 && from.empStormTimer <= 0
  );

  state.fleets.push({
    id: allocId(state, 'flt'),
    owner: factionId,
    fromAsteroidId,
    targetAsteroidId,
    mission: 'cargo',
    ships,
    cargo: cleanCargo,
    returnAsteroidId,
    cloaked,
    x: from.x,
    y: from.y,
    speed: SHIPS.freighter.speed,
    hp: SHIPS.freighter.hp * freightersNeeded,
    maxHp: SHIPS.freighter.hp * freightersNeeded,
  });

  return {
    ok: true,
    message: `Dispatched ${freightersNeeded} Freighter(s) carrying ${totalCargo}u ore from ${from.name} → ${target.name}.`,
    sound: 'scan',
  };
}

export function retreatFromBattle(state: GameState, asteroidId: string): CommandResult {
  const idx = state.battles.findIndex(
    (b) => b.asteroidId === asteroidId && b.attackerFaction === 'player'
  );
  if (idx === -1) {
    return { ok: false, message: 'No player attacking fleet in battle over this colony.' };
  }
  const battle = state.battles[idx];
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  const playerHome = getFactionColonies(state, 'player').sort(
    (a, b) =>
      Math.hypot(a.x - (ast?.x ?? 0), a.y - (ast?.y ?? 0)) -
      Math.hypot(b.x - (ast?.x ?? 0), b.y - (ast?.y ?? 0))
  )[0];

  const retreatingShips = emptyShipBag();
  let retreatCount = 0;
  let totalHp = 0;
  let minSpeed = 999;

  for (const s of battle.ships) {
    if (s.hp <= 0) continue;
    if (s.owner === 'player') {
      retreatingShips[s.shipClass] += 1;
      retreatCount += 1;
      totalHp += s.hp;
      minSpeed = Math.min(minSpeed, SHIPS[s.shipClass].speed);
    } else if (ast && s.owner === ast.owner) {
      ast.stationedShips[s.shipClass] += 1;
    }
  }

  state.battles.splice(idx, 1);

  if (retreatCount > 0 && playerHome && ast) {
    state.fleets.push({
      id: allocId(state, 'flt'),
      owner: 'player',
      fromAsteroidId: ast.id,
      targetAsteroidId: playerHome.id,
      mission: 'reinforce',
      ships: retreatingShips,
      x: ast.x,
      y: ast.y,
      speed: minSpeed < 999 ? minSpeed : 11,
      hp: Math.max(1, Math.round(totalHp)),
      maxHp: Math.max(1, Math.round(totalHp)),
    });
  }

  return {
    ok: true,
    message:
      retreatCount > 0 && playerHome
        ? `Retreated ${retreatCount} surviving ship(s) back toward ${playerHome.name}.`
        : 'Disengaged from orbital battle.',
    sound: 'click',
  };
}

export function canPlaceBuilding(
  state: GameState,
  asteroidId: string,
  type: BuildingType,
  x: number,
  y: number,
  factionId: FactionId = 'player'
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast) return { ok: false, message: 'Asteroid not found.' };
  if (ast.owner !== factionId) return { ok: false, message: 'You do not control this asteroid.' };

  const def = BUILDINGS[type];
  if (type === 'command_hub') return { ok: false, message: 'Command Hub cannot be constructed manually.' };

  const faction = state.factions[factionId];
  if (def.requiresBlueprint && !faction.blueprints.includes(def.requiresBlueprint)) {
    return {
      ok: false,
      message: `Requires blueprint: ${BLUEPRINTS[def.requiresBlueprint].name}.`,
    };
  }

  if (def.uniquePerAsteroid && ast.buildings.some((b) => b.type === type)) {
    return { ok: false, message: `Only one ${def.name} allowed per asteroid.` };
  }

  if (x < 0 || y < 0 || x >= ast.gridSize || y >= ast.gridSize) {
    return { ok: false, message: 'Tile out of bounds.' };
  }
  const tile = ast.tiles[y * ast.gridSize + x];
  if (!tile || tile.terrain === 'void') {
    return { ok: false, message: 'Cannot build in open space.' };
  }
  if (tile.terrain === 'crater') {
    return { ok: false, message: 'Cratered terrain cannot support structures.' };
  }
  if (tile.buildingId !== null) {
    return { ok: false, message: 'Tile is already occupied.' };
  }
  if (!canAfford(state, factionId, def.costCredits, def.costOres, ast)) {
    if (faction.credits < def.costCredits) {
      return { ok: false, message: `Need ${def.costCredits} Cr.` };
    }
    const missing = ORE_LIST.filter((o) => (def.costOres[o] ?? 0) > (ast.oreStock[o] ?? 0))
      .map((o) => `${def.costOres[o]} ${ORES[o].short}`)
      .join(', ');
    return {
      ok: false,
      message: `Need local ${missing} on ${ast.name} (shuttle ore via Freighter or mine locally).`,
    };
  }

  return { ok: true, message: 'Ready to construct.' };
}

export function placeBuilding(
  state: GameState,
  asteroidId: string,
  type: BuildingType,
  x: number,
  y: number,
  factionId: FactionId = 'player'
): CommandResult {
  const check = canPlaceBuilding(state, asteroidId, type, x, y, factionId);
  if (!check.ok) return check;

  const ast = state.asteroids.find((a) => a.id === asteroidId)!;
  const def = BUILDINGS[type];
  const tile = ast.tiles[y * ast.gridSize + x];

  spendResources(state, factionId, def.costCredits, def.costOres, ast);
  const b = createBuildingInstance(allocId(state, 'bld'), type, x, y, false);
  tile.buildingId = b.id;
  ast.buildings.push(b);
  recomputeColonyStats(ast);

  return {
    ok: true,
    message: `Constructing ${def.name} on ${ast.name}.`,
    sound: 'build',
  };
}

export function demolishBuilding(
  state: GameState,
  asteroidId: string,
  buildingId: string
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== 'player') return { ok: false, message: 'Invalid colony.' };
  const idx = ast.buildings.findIndex((b) => b.id === buildingId);
  if (idx === -1) return { ok: false, message: 'Structure not found.' };

  const b = ast.buildings[idx];
  if (b.type === 'command_hub') {
    return { ok: false, message: 'Cannot demolish the Command Hub.' };
  }

  const def = BUILDINGS[b.type];
  const refund = Math.round(def.costCredits * 0.4);
  state.factions.player.credits += refund;

  const tile = ast.tiles[b.y * ast.gridSize + b.x];
  if (tile) tile.buildingId = null;
  ast.buildings.splice(idx, 1);

  if (b.type === 'asteroid_engine') {
    ast.thrusterTarget = null;
  }

  recomputeColonyStats(ast);
  return {
    ok: true,
    message: `Demolished ${def.name} (+${refund} Cr salvage).`,
    sound: 'click',
  };
}

export function repairBuilding(
  state: GameState,
  asteroidId: string,
  buildingId: string
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== 'player') return { ok: false, message: 'Invalid colony.' };
  const b = ast.buildings.find((item) => item.id === buildingId);
  if (!b) return { ok: false, message: 'Structure not found.' };
  if (b.hp >= b.maxHp) return { ok: false, message: 'Structure already at full integrity.' };

  const damageRatio = (b.maxHp - b.hp) / b.maxHp;
  const engDiscount = hasAdvisor(state, 'engineer') ? 0.8 : 1.0;
  const repairCost = Math.max(
    20,
    Math.round(Math.max(120, BUILDINGS[b.type].costCredits) * 0.45 * damageRatio * engDiscount)
  );
  if (state.factions.player.credits < repairCost) {
    return { ok: false, message: `Need ${repairCost} Cr to repair.` };
  }

  state.factions.player.credits -= repairCost;
  b.hp = b.maxHp;
  return {
    ok: true,
    message: `Repaired ${BUILDINGS[b.type].name} for ${repairCost} Cr.`,
    sound: 'build',
  };
}

export function toggleBuildingEnabled(
  state: GameState,
  asteroidId: string,
  buildingId: string
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== 'player') return { ok: false, message: 'Invalid colony.' };
  const b = ast.buildings.find((item) => item.id === buildingId);
  if (!b || b.type === 'command_hub') return { ok: false, message: 'Cannot power down Command Hub.' };
  b.enabled = !b.enabled;
  recomputeColonyStats(ast);
  return {
    ok: true,
    message: `${BUILDINGS[b.type].name} ${b.enabled ? 'ONLINE' : 'STANDBY'}.`,
    sound: 'click',
  };
}

export function queueMissile(
  state: GameState,
  asteroidId: string,
  warhead: WarheadType,
  factionId: FactionId = 'player'
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== factionId) return { ok: false, message: 'Invalid colony.' };
  const hasSilo = ast.buildings.some(
    (b) => b.type === 'missile_silo' && b.buildProgress >= 1 && b.enabled
  );
  if (!hasSilo) return { ok: false, message: 'Requires an operational Missile Silo.' };

  const def = WARHEADS[warhead];
  if (def.requiresBlueprint && !state.factions[factionId].blueprints.includes(def.requiresBlueprint)) {
    return { ok: false, message: `Requires blueprint: ${BLUEPRINTS[def.requiresBlueprint].name}.` };
  }
  if (ast.missileQueue.length >= 6) {
    return { ok: false, message: 'Missile fabrication queue is full.' };
  }
  if (!canAfford(state, factionId, def.costCredits, def.costOres, ast)) {
    return { ok: false, message: `Insufficient credits or local ores on ${ast.name}.` };
  }

  spendResources(state, factionId, def.costCredits, def.costOres, ast);
  ast.missileQueue.push({
    id: allocId(state, 'mq'),
    warhead,
    progress: 0,
    buildTime: def.buildTime,
  });

  return { ok: true, message: `Queued ${def.name}.`, sound: 'build' };
}

export function queueShip(
  state: GameState,
  asteroidId: string,
  shipClass: ShipClass,
  factionId: FactionId = 'player'
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== factionId) return { ok: false, message: 'Invalid colony.' };
  const hasYard = ast.buildings.some(
    (b) => b.type === 'shipyard' && b.buildProgress >= 1 && b.enabled
  );
  if (!hasYard) return { ok: false, message: 'Requires an operational Orbital Shipyard.' };

  const def = SHIPS[shipClass];
  if (def.requiresBlueprint && !state.factions[factionId].blueprints.includes(def.requiresBlueprint)) {
    return { ok: false, message: `Requires blueprint: ${BLUEPRINTS[def.requiresBlueprint].name}.` };
  }
  if (
    def.requiresBuilding &&
    !ast.buildings.some((b) => b.type === def.requiresBuilding && b.buildProgress >= 1 && b.enabled)
  ) {
    return {
      ok: false,
      message: `Requires operational ${BUILDINGS[def.requiresBuilding].name} on ${ast.name}.`,
    };
  }
  if (ast.shipQueue.length >= 6) {
    return { ok: false, message: 'Shipyard queue is full.' };
  }
  if (!canAfford(state, factionId, def.costCredits, def.costOres, ast)) {
    return { ok: false, message: `Insufficient credits or local ores on ${ast.name}.` };
  }

  spendResources(state, factionId, def.costCredits, def.costOres, ast);
  ast.shipQueue.push({
    id: allocId(state, 'sq'),
    shipClass,
    progress: 0,
    buildTime: def.buildTime,
  });

  return { ok: true, message: `Queued ${def.name}.`, sound: 'build' };
}

export function launchMissile(
  state: GameState,
  fromAsteroidId: string,
  targetAsteroidId: string,
  warhead: WarheadType,
  factionId: FactionId = 'player',
  chassis: MissileChassis = 'standard'
): CommandResult {
  return launchMissileWave(state, fromAsteroidId, targetAsteroidId, { [warhead]: 1 }, factionId, chassis);
}

export function launchMissileWave(
  state: GameState,
  fromAsteroidId: string,
  targetAsteroidId: string,
  warheads: Partial<Record<WarheadType, number>>,
  factionId: FactionId = 'player',
  chassis: MissileChassis = 'standard'
): CommandResult {
  if (fromAsteroidId === targetAsteroidId) {
    return { ok: false, message: 'Cannot fire on your own launch site.' };
  }
  const from = state.asteroids.find((a) => a.id === fromAsteroidId);
  const target = state.asteroids.find((a) => a.id === targetAsteroidId);
  if (!from || !target) return { ok: false, message: 'Invalid launch or target asteroid.' };
  if (from.owner !== factionId) return { ok: false, message: 'You do not control the launch colony.' };

  const readySilo = from.buildings.find(
    (b) =>
      b.type === 'missile_silo' &&
      b.buildProgress >= 1 &&
      b.enabled &&
      b.empDisabledTimer <= 0 &&
      from.empStormTimer <= 0
  );
  if (!readySilo) return { ok: false, message: 'No operational Missile Silo online.' };

  const chDef = MISSILE_CHASSIS[chassis];
  if (chDef.requiresBlueprint && !state.factions[factionId].blueprints.includes(chDef.requiresBlueprint)) {
    return { ok: false, message: `Requires blueprint: ${BLUEPRINTS[chDef.requiresBlueprint].name}.` };
  }

  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  if (chDef.maxRange > 0 && dist > chDef.maxRange) {
    return {
      ok: false,
      message: `${target.name} (${Math.round(dist)}u) exceeds ${chDef.name} range (${chDef.maxRange}u)! Use Heavy Long-Range Chassis.`,
    };
  }

  const order: WarheadType[] = ['emp', 'standard', 'bio_plague', 'subverter', 'cluster', 'seismic', 'nuclear'];
  const manifest = emptyMissileBag();
  let totalCount = 0;
  for (const w of order) {
    const qty = Math.max(0, Math.floor(warheads[w] ?? 0));
    manifest[w] = qty;
    totalCount += qty;
  }

  if (totalCount === 0) {
    return { ok: false, message: 'Select at least 1 warhead to launch.' };
  }

  for (const w of order) {
    if ((from.missiles[w] ?? 0) < manifest[w]) {
      return { ok: false, message: `Not enough ${WARHEADS[w].name} in stockpile.` };
    }
  }

  const chassisCost = chDef.extraCredits * totalCount;
  if (chassisCost > 0 && state.factions[factionId].credits < chassisCost) {
    return { ok: false, message: `Need ${chassisCost} Cr for ${chDef.name} boosters.` };
  }
  if (chassisCost > 0) {
    state.factions[factionId].credits -= chassisCost;
  }

  const nx = dx / dist;
  const ny = dy / dist;
  const perpX = -ny;
  const perpY = nx;

  let waveIdx = 0;
  let hasNuke = false;
  let hasBio = false;
  for (const w of order) {
    const qty = manifest[w];
    if (qty <= 0) continue;
    const def = WARHEADS[w];
    if (w === 'nuclear') hasNuke = true;
    if (w === 'bio_plague') hasBio = true;
    for (let k = 0; k < qty; k++) {
      from.missiles[w] -= 1;
      const spread = (waveIdx - (totalCount - 1) / 2) * 8;
      const backStep = Math.floor(waveIdx / 3) * 6;
      const spd = def.speed * chDef.speedMult;
      state.missiles.push({
        id: allocId(state, 'msl'),
        owner: factionId,
        warhead: w,
        chassis,
        cloaked: chDef.cloaked,
        fromAsteroidId,
        targetAsteroidId,
        x: from.x + nx * (from.radius + 4 - backStep) + perpX * spread,
        y: from.y + ny * (from.radius + 4 - backStep) + perpY * spread,
        vx: nx * spd,
        vy: ny * spd,
        speed: spd,
        hp: def.hp + chDef.bonusHp,
        maxRange: chDef.maxRange,
        distanceTraveled: 0,
      });
      waveIdx++;
    }
  }

  if (factionId === 'player') {
    state.stats.missilesLaunched += totalCount;
    if (target.owner && target.owner !== 'player') {
      setFactionRelation(state, 'player', target.owner, hasNuke ? -45 : hasBio ? -35 : -22);
      setFactionTreaty(state, 'player', target.owner, 'war');
      if (hasNuke || hasBio) {
        for (const fid of ALL_FACTION_IDS) {
          if (fid !== 'player' && fid !== target.owner && state.factions[fid].alive) {
            setFactionRelation(state, 'player', fid, hasNuke ? -10 : -8);
          }
        }
      }
    }
  } else if (target.owner && target.owner !== factionId) {
    setFactionRelation(state, factionId, target.owner, hasNuke ? -40 : -20);
    setFactionTreaty(state, factionId, target.owner, 'war');
    if (target.owner === 'player' && isPointInPlayerSensors(state, from.x, from.y, chDef.cloaked)) {
      pushAlert(
        state,
        'danger',
        totalCount > 1 ? 'INCOMING MISSILE SALVO DETECTED!' : 'INCOMING MISSILE DETECTED!',
        `${state.factions[factionId].name} launched ${totalCount} missile(s) toward ${target.name}!`,
        { asteroidId: target.id, factionId, autoPauseKind: 'danger' }
      );
    }
  }

  return {
    ok: true,
    message:
      totalCount > 1
        ? `Launched ${totalCount}-missile ${chDef.short} wave at ${target.name}!`
        : `Launched ${chDef.short} missile at ${target.name}.`,
    sound: 'missile',
  };
}

function spawnDepartingShipsVisual(
  state: GameState,
  from: Asteroid,
  target: Asteroid,
  manifest: Record<ShipClass, number>,
  factionId: FactionId
): void {
  if (!Array.isArray(state.departingShips)) {
    state.departingShips = [];
  }
  const heading = Math.atan2(target.y - from.y, target.x - from.x);
  const center = (from.gridSize - 1) / 2;
  const orbitR = from.gridSize * 0.56;
  let depIdx = 0;
  for (const cls of SHIP_CLASS_LIST) {
    for (let k = 0; k < Math.min(4, manifest[cls]); k++) {
      const slotTheta = (depIdx * 2.39996 + 0.5) % (Math.PI * 2);
      state.departingShips.push({
        id: allocId(state, 'dep'),
        asteroidId: from.id,
        owner: factionId,
        shipClass: cls,
        x: center + Math.cos(slotTheta) * orbitR,
        y: center + Math.sin(slotTheta) * orbitR,
        z: 92,
        vx: Math.cos(heading) * 4.2,
        vy: Math.sin(heading) * 4.2,
        vz: 28,
        age: 0,
        duration: 2.2,
      });
      depIdx++;
    }
  }
}

export function dispatchFleet(
  state: GameState,
  fromAsteroidId: string,
  targetAsteroidId: string,
  mission: 'scout' | 'colonize' | 'attack' | 'reinforce',
  ships: Partial<Record<ShipClass, number>>,
  factionId: FactionId = 'player'
): CommandResult {
  if (fromAsteroidId === targetAsteroidId) {
    return { ok: false, message: 'Select a different destination asteroid.' };
  }
  const from = state.asteroids.find((a) => a.id === fromAsteroidId);
  const target = state.asteroids.find((a) => a.id === targetAsteroidId);
  if (!from || !target) return { ok: false, message: 'Invalid asteroid selection.' };
  if (from.owner !== factionId) return { ok: false, message: 'You do not control the origin colony.' };

  const manifest = emptyShipBag();
  for (const cls of SHIP_CLASS_LIST) {
    manifest[cls] = Math.max(0, Math.floor(ships[cls] ?? 0));
  }

  const totalShips = totalShipsInBag(manifest);
  if (totalShips === 0) return { ok: false, message: 'No ships selected for dispatch.' };

  for (const cls of SHIP_CLASS_LIST) {
    if ((from.stationedShips[cls] ?? 0) < manifest[cls]) {
      return { ok: false, message: `Not enough ${SHIPS[cls].name} stationed at ${from.name}.` };
    }
  }

  if (mission === 'colonize' && manifest.colony_ship <= 0) {
    return { ok: false, message: 'Colonization mission requires at least 1 Colony Transport.' };
  }
  if (mission === 'colonize' && target.owner !== null) {
    return { ok: false, message: `${target.name} is already claimed!` };
  }
  if (mission === 'reinforce' && target.owner !== factionId) {
    return { ok: false, message: 'Reinforce missions must target one of your own colonies.' };
  }

  let minSpeed = 999;
  let totalHp = 0;
  for (const cls of SHIP_CLASS_LIST) {
    if (manifest[cls] > 0) {
      from.stationedShips[cls] -= manifest[cls];
      minSpeed = Math.min(minSpeed, SHIPS[cls].speed);
      totalHp += SHIPS[cls].hp * manifest[cls];
    }
  }

  spawnDepartingShipsVisual(state, from, target, manifest, factionId);

  const cloaked = from.buildings.some(
    (b) => b.type === 'cloak_gen' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0 && from.empStormTimer <= 0
  );

  state.fleets.push({
    id: allocId(state, 'flt'),
    owner: factionId,
    fromAsteroidId,
    targetAsteroidId,
    mission,
    ships: manifest,
    cloaked,
    x: from.x,
    y: from.y,
    speed: minSpeed,
    hp: totalHp,
    maxHp: totalHp,
  });

  if (factionId === 'player' && mission === 'attack' && target.owner && target.owner !== 'player') {
    setFactionRelation(state, 'player', target.owner, -25);
    setFactionTreaty(state, 'player', target.owner, 'war');
  } else if (factionId !== 'player' && mission === 'attack' && target.owner && target.owner !== factionId) {
    setFactionRelation(state, factionId, target.owner, -25);
    setFactionTreaty(state, factionId, target.owner, 'war');
    if (target.owner === 'player' && isPointInPlayerSensors(state, from.x, from.y, cloaked)) {
      pushAlert(
        state,
        'danger',
        'HOSTILE FLEET INBOUND!',
        `${state.factions[factionId].name} strike fleet heading for ${target.name}!`,
        { asteroidId: target.id, factionId, autoPauseKind: 'danger' }
      );
    }
  }

  return {
    ok: true,
    message: `Dispatched ${cloaked ? 'CLOAKED ' : ''}${mission.toUpperCase()} wing (${totalShips} ships) to ${target.name}.`,
    sound: 'scan',
  };
}

export function redirectFleet(
  state: GameState,
  fleetId: string,
  newTargetAsteroidId: string,
  factionId: FactionId = 'player'
): CommandResult {
  const fleet = state.fleets.find((f) => f.id === fleetId && f.owner === factionId);
  if (!fleet) {
    return { ok: false, message: 'Fleet is no longer in transit.' };
  }
  const target = state.asteroids.find((a) => a.id === newTargetAsteroidId);
  if (!target) {
    return { ok: false, message: 'Invalid destination asteroid.' };
  }
  if (fleet.targetAsteroidId === target.id) {
    return { ok: false, message: `Fleet is already heading to ${target.name}.` };
  }

  const hasCombat =
    fleet.ships.interceptor +
      fleet.ships.bomber +
      fleet.ships.frigate +
      fleet.ships.cruiser +
      fleet.ships.assault_pod >
    0;
  const hasColony = fleet.ships.colony_ship > 0;
  const hasScout = fleet.ships.scout > 0;
  const hasCargo = fleet.mission === 'cargo' || (fleet.cargo && totalOreInBag(fleet.cargo) > 0);

  let nextMission: FleetInFlight['mission'];
  if (target.owner === factionId) {
    nextMission = hasCargo ? 'cargo' : 'reinforce';
  } else if (target.owner === null) {
    if (hasColony) nextMission = 'colonize';
    else if (hasScout) nextMission = 'scout';
    else return { ok: false, message: 'Need a Scout Probe or Colony Transport to target an unclaimed asteroid.' };
  } else {
    if (hasCombat) nextMission = 'attack';
    else if (hasScout) nextMission = 'scout';
    else return { ok: false, message: 'Need combat warships or a Scout to target a rival colony.' };
  }

  fleet.targetAsteroidId = target.id;
  fleet.mission = nextMission;

  if (factionId === 'player' && nextMission === 'attack' && target.owner && target.owner !== 'player') {
    setFactionRelation(state, 'player', target.owner, -25);
    setFactionTreaty(state, 'player', target.owner, 'war');
  }

  return {
    ok: true,
    message: `Fleet redirected to ${target.name} (${nextMission.toUpperCase()}).`,
    sound: 'scan',
  };
}

export function setAsteroidThrusterTarget(
  state: GameState,
  asteroidId: string,
  x: number,
  y: number
): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== 'player') return { ok: false, message: 'Invalid colony.' };
  const hasEngine = ast.buildings.some(
    (b) => b.type === 'asteroid_engine' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
  );
  if (!hasEngine) return { ok: false, message: 'Requires an operational Mass-Driver Engine.' };

  const clampedX = Math.max(ast.radius + 16, Math.min(state.sectorWidth - ast.radius - 16, x));
  const clampedY = Math.max(ast.radius + 16, Math.min(state.sectorHeight - ast.radius - 16, y));
  ast.thrusterTarget = { x: clampedX, y: clampedY };
  return {
    ok: true,
    message: `${ast.name} thrusters ignited toward sector coordinates (${Math.round(clampedX)}, ${Math.round(clampedY)}).`,
    sound: 'missile',
  };
}

export function clearAsteroidThruster(state: GameState, asteroidId: string): CommandResult {
  const ast = state.asteroids.find((a) => a.id === asteroidId);
  if (!ast || ast.owner !== 'player') return { ok: false, message: 'Invalid colony.' };
  ast.thrusterTarget = null;
  ast.vx *= 0.2;
  ast.vy *= 0.2;
  return { ok: true, message: `${ast.name} thrusters cut to station-keeping.`, sound: 'click' };
}

export function sellOre(state: GameState, ore: OreType, amount: number): CommandResult {
  if (state.market.convoyDockedTimer <= 0) {
    return { ok: false, message: 'Wait for the TetraCorp Supply Convoy to dock (or summon emergency convoy).' };
  }
  syncFactionOreStock(state, 'player');
  const available = Math.floor(state.factions.player.oreStock[ore]);
  const qty = Math.min(available, Math.max(0, Math.floor(amount)));
  if (qty <= 0) return { ok: false, message: 'No units available to sell.' };

  const unitPrice = Math.round(state.market.prices[ore] * getOreSellMultiplier(state));
  const total = qty * unitPrice;
  spendResources(state, 'player', 0, { [ore]: qty });
  state.factions.player.credits += total;
  state.market.totalSales += total;
  state.stats.oreSoldValue += total;

  return {
    ok: true,
    message: `Sold ${qty} ${ORES[ore].short} for +${total} Cr.`,
    sound: 'cash',
  };
}

export function sellAllOres(state: GameState, reserveBasic = 12): CommandResult {
  if (state.market.convoyDockedTimer <= 0) {
    return { ok: false, message: 'TetraCorp Supply Convoy is currently in transit.' };
  }
  syncFactionOreStock(state, 'player');
  let earned = 0;
  let units = 0;
  const mult = getOreSellMultiplier(state);
  const toSpend: Partial<OreBag> = {};

  for (const ore of ORE_LIST) {
    const keep = ore === 'ferrite' || ore === 'silicate' ? reserveBasic : 0;
    const sellQty = Math.max(0, Math.floor(state.factions.player.oreStock[ore]) - keep);
    if (sellQty > 0) {
      toSpend[ore] = sellQty;
      earned += sellQty * Math.round(state.market.prices[ore] * mult);
      units += sellQty;
    }
  }

  if (units === 0) return { ok: false, message: 'No surplus ores above reserve to sell.' };
  spendResources(state, 'player', 0, toSpend);
  state.factions.player.credits += earned;
  state.market.totalSales += earned;
  state.stats.oreSoldValue += earned;

  return {
    ok: true,
    message: `Sold ${units} units of ore to TetraCorp for +${earned} Cr.`,
    sound: 'cash',
  };
}

export function tradeWithAlien(
  state: GameState,
  factionId: FactionId,
  direction: 'sell' | 'buy',
  ore: OreType,
  amount: number
): CommandResult {
  const f = state.factions[factionId];
  if (!f || factionId === 'player' || !f.alive) {
    return { ok: false, message: 'Alien faction is unavailable.' };
  }
  if (f.treatyWithPlayer === 'war' || f.treatyWithPlayer === 'hostile') {
    return { ok: false, message: `${f.name} refuses commerce while hostile/at war.` };
  }

  const qty = Math.max(1, Math.floor(amount));
  const treatyMult =
    f.treatyWithPlayer === 'alliance' ? 1.12 : f.treatyWithPlayer === 'trade' ? 1.08 : 0.96;
  const prefMult = f.preferredOre === ore ? 1.25 : 1.0;

  if (direction === 'sell') {
    syncFactionOreStock(state, 'player');
    const avail = Math.floor(state.factions.player.oreStock[ore]);
    const actual = Math.min(avail, qty);
    if (actual <= 0) return { ok: false, message: `No ${ORES[ore].short} available to sell.` };

    const unitPrice = Math.round(state.market.prices[ore] * treatyMult * prefMult);
    const total = actual * unitPrice;
    if (f.credits < total) {
      return { ok: false, message: `${f.name} only has ${Math.round(f.credits)} Cr available.` };
    }

    spendResources(state, 'player', 0, { [ore]: actual });
    const theirCol = getFactionColonies(state, factionId)[0];
    if (theirCol) {
      theirCol.oreStock[ore] = Number((theirCol.oreStock[ore] + actual).toFixed(2));
      syncFactionOreStock(state, factionId);
    }
    f.credits -= total;
    state.factions.player.credits += total;
    state.market.totalSales += total;
    state.stats.oreSoldValue += total;
    setFactionRelation(state, 'player', factionId, Math.min(3, Math.ceil(actual / 10)));

    return {
      ok: true,
      message: `Sold ${actual} ${ORES[ore].short} to ${f.name} for +${total} Cr${f.preferredOre === ore ? ' (Preferred Ore +25%!)' : ''}.`,
      sound: 'cash',
    };
  } else {
    syncFactionOreStock(state, factionId);
    const theirAvail = Math.floor(f.oreStock[ore]);
    const actual = Math.min(theirAvail, qty);
    if (actual <= 0) {
      return { ok: false, message: `${f.name} has no ${ORES[ore].short} to export.` };
    }
    const buyMult = f.treatyWithPlayer === 'alliance' ? 1.05 : f.treatyWithPlayer === 'trade' ? 1.12 : 1.28;
    const unitPrice = Math.round(state.market.prices[ore] * buyMult);
    const total = actual * unitPrice;
    if (state.factions.player.credits < total) {
      return { ok: false, message: `Need ${total} Cr to buy ${actual} ${ORES[ore].short}.` };
    }
    const depot =
      getFactionColonies(state, 'player').find((c) => c.logisticsRole === 'depot') ??
      getFactionColonies(state, 'player')[0];
    if (!depot) return { ok: false, message: 'No player colony available to receive cargo.' };

    spendResources(state, factionId, 0, { [ore]: actual });
    state.factions.player.credits -= total;
    f.credits += total;
    depot.oreStock[ore] = Number((depot.oreStock[ore] + actual).toFixed(2));
    syncFactionOreStock(state, 'player');
    setFactionRelation(state, 'player', factionId, 1);

    return {
      ok: true,
      message: `Bought ${actual} ${ORES[ore].short} from ${f.name} (-${total} Cr) → delivered to ${depot.name}.`,
      sound: 'cash',
    };
  }
}

export function buyAlienBlueprint(
  state: GameState,
  factionId: FactionId,
  blueprintId: BlueprintId
): CommandResult {
  const f = state.factions[factionId];
  if (!f || factionId === 'player' || !f.alive) {
    return { ok: false, message: 'Alien faction is unavailable.' };
  }
  if (f.treatyWithPlayer !== 'trade' && f.treatyWithPlayer !== 'alliance') {
    return { ok: false, message: `Need a Trade Pact or Alliance with ${f.name} to trade blueprints.` };
  }
  if (!f.blueprints.includes(blueprintId)) {
    return { ok: false, message: `${f.name} does not possess this blueprint.` };
  }
  if (state.factions.player.blueprints.includes(blueprintId)) {
    return { ok: false, message: 'Blueprint already licensed.' };
  }
  const def = BLUEPRINTS[blueprintId];
  const discount = f.treatyWithPlayer === 'alliance' ? 0.8 : 0.9;
  const price = Math.round(def.costCredits * discount);
  if (state.factions.player.credits < price) {
    return { ok: false, message: `Need ${price} Cr to purchase ${def.name} from ${f.name}.` };
  }
  state.factions.player.credits -= price;
  f.credits += price;
  state.factions.player.blueprints.push(blueprintId);
  setFactionRelation(state, 'player', factionId, 4);
  pushAlert(state, 'success', 'Alien Tech Acquired', `Purchased ${def.name} from ${f.name} for ${price} Cr.`);
  return { ok: true, message: `Purchased ${def.name} from ${f.name} (${price} Cr)!`, sound: 'complete' };
}

export function buyBlueprint(state: GameState, blueprintId: BlueprintId): CommandResult {
  const f = state.factions.player;
  if (f.blueprints.includes(blueprintId)) {
    return { ok: false, message: 'Blueprint already licensed.' };
  }
  const def = BLUEPRINTS[blueprintId];
  if (f.credits < def.costCredits) {
    return { ok: false, message: `Need ${def.costCredits} Cr to license ${def.name}.` };
  }
  f.credits -= def.costCredits;
  f.blueprints.push(blueprintId);
  pushAlert(state, 'success', 'Blueprint Licensed', `${def.name} is now available across all colonies.`);
  return { ok: true, message: `Licensed ${def.name}!`, sound: 'complete' };
}

export function hireAgent(
  state: GameState,
  agentId: string,
  asteroidId?: string
): CommandResult {
  const ag = (state.agents ?? []).find((a) => a.id === agentId);
  if (!ag) return { ok: false, message: 'Agent not found.' };
  if (ag.status !== 'available') return { ok: false, message: `${ag.name} is already on payroll.` };
  if (state.factions.player.credits < ag.hireCost) {
    return { ok: false, message: `Need ${ag.hireCost} Cr signing bonus.` };
  }
  const home =
    (asteroidId ? state.asteroids.find((a) => a.id === asteroidId && a.owner === 'player') : null) ??
    getFactionColonies(state, 'player')[0];
  if (!home) return { ok: false, message: 'No player colony available to station agent.' };

  state.factions.player.credits -= ag.hireCost;
  ag.status = 'stationed';
  ag.asteroidId = home.id;
  ag.targetAsteroidId = null;
  ag.transitTimer = 0;

  // Keep legacy advisor flag synced for compatibility
  const advMap: Partial<Record<AgentEntity['role'], AdvisorId>> = {
    engineer: 'engineer',
    geologist: 'miner',
    tactician: 'tactician',
    spy: 'spymaster',
    diplomat: 'broker',
  };
  const mappedAdv = advMap[ag.role];
  if (mappedAdv && !state.market.hiredAdvisors.includes(mappedAdv)) {
    state.market.hiredAdvisors.push(mappedAdv);
  }

  pushAlert(
    state,
    'success',
    `${AGENT_ROLES[ag.role].label} Recruited`,
    `${ag.name} (Skill ★${ag.skill}) stationed at ${home.name}.`,
    { asteroidId: home.id }
  );
  return { ok: true, message: `Recruited ${ag.name} → stationed at ${home.name}.`, sound: 'complete' };
}

export function assignAgent(
  state: GameState,
  agentId: string,
  targetAsteroidId: string
): CommandResult {
  const ag = (state.agents ?? []).find((a) => a.id === agentId);
  if (!ag) return { ok: false, message: 'Agent not found.' };
  if (ag.status === 'available' || ag.status === 'captured') {
    return { ok: false, message: `${ag.name} cannot be reassigned right now.` };
  }
  const target = state.asteroids.find((a) => a.id === targetAsteroidId);
  if (!target || !target.owner) {
    return { ok: false, message: 'Agents can only be assigned to colonized asteroids.' };
  }
  if (target.owner !== 'player' && ag.role !== 'spy') {
    return { ok: false, message: 'Only Covert Agents (SPY) can infiltrate alien colonies!' };
  }
  if (ag.asteroidId === target.id && ag.status !== 'in_transit') {
    return { ok: false, message: `${ag.name} is already at ${target.name}.` };
  }

  const fromAst = ag.asteroidId ? state.asteroids.find((a) => a.id === ag.asteroidId) : null;
  const dist = fromAst ? Math.hypot(target.x - fromAst.x, target.y - fromAst.y) : 160;
  ag.status = 'in_transit';
  ag.targetAsteroidId = target.id;
  ag.transitTimer = Math.max(6, Math.min(28, Math.round(dist / 26)));

  return {
    ok: true,
    message:
      target.owner === 'player'
        ? `${ag.name} departing by courier for ${target.name} (~${ag.transitTimer}s).`
        : `${ag.name} infiltrating ${target.name} undercover (~${ag.transitTimer}s)!`,
    sound: 'scan',
  };
}

export function ransomAgent(state: GameState, agentId: string): CommandResult {
  const ag = (state.agents ?? []).find((a) => a.id === agentId);
  if (!ag || ag.status !== 'captured') return { ok: false, message: 'Agent is not held captive.' };
  const cost = Math.max(250, ag.ransomCost);
  if (state.factions.player.credits < cost) {
    return { ok: false, message: `Need ${cost} Cr to ransom ${ag.name}.` };
  }
  const home = getFactionColonies(state, 'player')[0];
  if (!home) return { ok: false, message: 'No colony to return agent to.' };

  state.factions.player.credits -= cost;
  if (ag.capturedBy && state.factions[ag.capturedBy]) {
    state.factions[ag.capturedBy].credits += cost;
  }
  ag.status = 'stationed';
  ag.asteroidId = home.id;
  ag.targetAsteroidId = null;
  ag.capturedBy = null;
  ag.ransomCost = 0;
  return { ok: true, message: `Ransomed ${ag.name} for ${cost} Cr! Returned to ${home.name}.`, sound: 'cash' };
}

export function dismissAgent(state: GameState, agentId: string): CommandResult {
  const ag = (state.agents ?? []).find((a) => a.id === agentId);
  if (!ag || ag.status === 'available') return { ok: false, message: 'Agent is not on staff.' };
  ag.status = 'available';
  ag.asteroidId = null;
  ag.targetAsteroidId = null;
  ag.capturedBy = null;
  ag.ransomCost = 0;
  return { ok: true, message: `Dismissed ${ag.name} from service.`, sound: 'click' };
}

export function hireAdvisor(state: GameState, advisorId: AdvisorId): CommandResult {
  if (state.market.hiredAdvisors.includes(advisorId)) {
    return { ok: false, message: 'Advisor already on staff.' };
  }
  const roleMap: Record<AdvisorId, AgentEntity['role']> = {
    engineer: 'engineer',
    miner: 'geologist',
    tactician: 'tactician',
    spymaster: 'spy',
    broker: 'diplomat',
  };
  const match = (state.agents ?? []).find((a) => a.role === roleMap[advisorId] && a.status === 'available');
  if (match) {
    const res = hireAgent(state, match.id);
    if (res.ok && !state.market.hiredAdvisors.includes(advisorId)) {
      state.market.hiredAdvisors.push(advisorId);
    }
    return res;
  }

  const def = ADVISORS[advisorId];
  if (state.factions.player.credits < def.hireCost) {
    return { ok: false, message: `Need ${def.hireCost} Cr signing bonus.` };
  }
  state.factions.player.credits -= def.hireCost;
  state.market.hiredAdvisors.push(advisorId);
  pushAlert(state, 'success', `${def.role} Hired`, `${def.name} joined your sector command staff.`);
  return { ok: true, message: `Hired ${def.name} (${def.role}).`, sound: 'complete' };
}

export function dismissAdvisor(state: GameState, advisorId: AdvisorId): CommandResult {
  const idx = state.market.hiredAdvisors.indexOf(advisorId);
  if (idx === -1) return { ok: false, message: 'Advisor not on staff.' };
  state.market.hiredAdvisors.splice(idx, 1);
  return { ok: true, message: `Dismissed ${ADVISORS[advisorId].name}.`, sound: 'click' };
}

export function summonEmergencyConvoy(state: GameState): CommandResult {
  if (state.market.convoyDockedTimer > 0) {
    return { ok: false, message: 'Supply convoy is already docked!' };
  }
  const fee = 250;
  if (state.factions.player.credits < fee) {
    return { ok: false, message: `Emergency courier fee is ${fee} Cr.` };
  }
  state.factions.player.credits -= fee;
  state.market.convoyTimer = 0;
  state.market.convoyDockedTimer = state.market.convoyDockedDuration;
  pushAlert(state, 'success', 'Emergency Convoy Docked', 'TetraCorp express freighter has arrived in sector.');
  return { ok: true, message: 'TetraCorp express convoy docked!', sound: 'convoy' };
}

export interface DiplomaticProposalAssessment {
  action: DiplomaticActionType;
  factionId: FactionId;
  title: string;
  summary: string;
  benefitsText: string;
  risksText: string;
  allowed: boolean;
  blockReason?: string;
  costCredits: number;
  deliberationSeconds: number;
  factors: DiplomaticFactor[];
  score: number;
  chancePct: number;
  outlookLabel: 'UNILATERAL' | 'CERTAIN' | 'FAVORABLE' | 'UNCERTAIN' | 'UNLIKELY' | 'HOSTILE';
}

export function getFactionMilitaryPower(state: GameState, factionId: FactionId): number {
  let power = 0;
  for (const ast of getFactionColonies(state, factionId)) {
    power += 40;
    for (const cls of SHIP_CLASS_LIST) {
      power += (ast.stationedShips[cls] ?? 0) * SHIPS[cls].attack;
    }
    for (const wh of WARHEAD_LIST) {
      power += (ast.missiles[wh] ?? 0) * (WARHEADS[wh].damage * 0.22 + 12);
    }
    power += ast.buildings.filter((b) => b.type === 'defense_laser' && b.buildProgress >= 1).length * 22;
    power += ast.buildings.filter((b) => b.type === 'flak_battery' && b.buildProgress >= 1).length * 36;
    power += ast.shieldMax * 0.25;
  }
  for (const flt of state.fleets) {
    if (flt.owner !== factionId) continue;
    for (const cls of SHIP_CLASS_LIST) {
      power += (flt.ships[cls] ?? 0) * SHIPS[cls].attack;
    }
  }
  for (const btl of state.battles ?? []) {
    for (const s of btl.ships) {
      if (s.owner !== factionId || s.hp <= 0) continue;
      power += SHIPS[s.shipClass].attack;
    }
  }
  return Math.round(power);
}

function getClosestColonyDistance(state: GameState, a: FactionId, b: FactionId): number {
  const colsA = getFactionColonies(state, a);
  const colsB = getFactionColonies(state, b);
  let best = 9999;
  for (const ca of colsA) {
    for (const cb of colsB) {
      const d = Math.hypot(ca.x - cb.x, ca.y - cb.y);
      if (d < best) best = d;
    }
  }
  return best;
}

const TREATY_RANK: Record<string, number> = {
  war: -2,
  hostile: -1,
  neutral: 0,
  trade: 1,
  non_aggression: 2,
  alliance: 3,
};

export function evaluateDiplomaticProposal(
  state: GameState,
  factionId: FactionId,
  action: DiplomaticActionType
): DiplomaticProposalAssessment {
  const f = state.factions[factionId];
  const base: DiplomaticProposalAssessment = {
    action,
    factionId,
    title: action.toUpperCase(),
    summary: '',
    benefitsText: '',
    risksText: '',
    allowed: true,
    costCredits: 0,
    deliberationSeconds: 44,
    factors: [],
    score: 0,
    chancePct: 50,
    outlookLabel: 'UNCERTAIN',
  };

  if (!f || factionId === 'player' || !f.alive) {
    return { ...base, allowed: false, blockReason: 'Faction is no longer active.' };
  }

  const pendingToFaction = state.pendingProposals.find((p) => p.targetFaction === factionId);
  const playerPower = getFactionMilitaryPower(state, 'player');
  const theirPower = Math.max(1, getFactionMilitaryPower(state, factionId));
  const powerRatio = playerPower / theirPower;
  const closestDist = getClosestColonyDistance(state, 'player', factionId);
  const playerCols = getFactionColonies(state, 'player').length;
  const theirCols = getFactionColonies(state, factionId).length;
  const currentRank = TREATY_RANK[f.treatyWithPlayer] ?? 0;

  if (action === 'declare_war') {
    base.title = `Declare War on ${f.name}`;
    base.summary = `Formally sever all diplomatic ties and authorize unrestricted missile and fleet strikes against ${f.name}.`;
    base.benefitsText = 'Immediate authorization to bombard and capture rival colonies.';
    base.risksText = 'Terminates all trade dividends, plunges relations by -50, and triggers retaliatory strikes.';
    base.deliberationSeconds = 0;
    base.chancePct = 100;
    base.outlookLabel = 'UNILATERAL';
    if (f.treatyWithPlayer === 'war') {
      base.allowed = false;
      base.blockReason = `Already at war with ${f.name}.`;
    }
    return base;
  }

  if (pendingToFaction) {
    base.allowed = false;
    base.blockReason = `An envoy is already awaiting ${f.name}'s reply (${Math.ceil(pendingToFaction.remainingSeconds)}s).`;
  }

  const factors: DiplomaticFactor[] = [];

  if (action === 'gift') {
    base.title = `Send Diplomatic Aid to ${f.name}`;
    base.summary = `Dispatch a 300 Cr goodwill freighter to ${f.name} to ease tensions and build diplomatic trust.`;
    base.benefitsText = 'Raises relations by +12 to +18 (scaled by faction temperament) once delivered.';
    base.risksText = 'Costs 300 Cr upfront. Enforces a 25-day cooldown between aid shipments.';
    base.costCredits = 300;
    base.deliberationSeconds = 36;
    base.chancePct = f.treatyWithPlayer === 'war' ? 35 : 95;
    base.outlookLabel = f.treatyWithPlayer === 'war' ? 'UNLIKELY' : 'CERTAIN';
    factors.push({
      label: f.treatyWithPlayer === 'war' ? 'Active State of War' : 'Aid Freighter Goodwill',
      delta: f.treatyWithPlayer === 'war' ? -25 : 40,
    });
    if (f.personality === 'mercantile') factors.push({ label: 'Mercantile Appreciation', delta: 12 });
    if (f.personality === 'hive') factors.push({ label: 'Hive Suspicion of Outsiders', delta: -8 });
    base.factors = factors;

    if (base.allowed && f.giftCooldownDays > 0) {
      base.allowed = false;
      base.blockReason = `Recent aid still being processed (${Math.ceil(f.giftCooldownDays)}d cooldown).`;
    } else if (base.allowed && state.factions.player.credits < base.costCredits) {
      base.allowed = false;
      base.blockReason = `Requires ${base.costCredits} Cr.`;
    }
    return base;
  }

  if (base.allowed && f.proposalCooldownDays > 0 && action !== 'peace') {
    base.allowed = false;
    base.blockReason = `${f.name} council is in recess after recent talks (${Math.ceil(f.proposalCooldownDays)}d).`;
  }

  const relFactor = Math.round(f.relationToPlayer * 0.65);
  factors.push({ label: `Current Relations (${Math.round(f.relationToPlayer)})`, delta: relFactor });

  if (action === 'trade') {
    base.title = `Propose Trade Pact to ${f.name}`;
    base.summary = `Open shared shipping lanes, direct alien ore/blueprint exchange, and tariff exemptions with ${f.name}.`;
    base.benefitsText = '+6 Cr/day dividend, +6% ore prices, unlocks Alien Blueprint trading, +8 relations.';
    base.risksText = 'Rejection incurs a brief diplomatic cooldown and -4 relations.';
    base.deliberationSeconds = 40;

    if (base.allowed && f.treatyWithPlayer === 'war') {
      base.allowed = false;
      base.blockReason = 'Negotiate a ceasefire before proposing trade.';
    } else if (base.allowed && currentRank >= TREATY_RANK.trade) {
      base.allowed = false;
      base.blockReason =
        f.treatyWithPlayer === 'trade'
          ? 'Trade Pact is already active.'
          : `Superseded by active ${f.treatyWithPlayer.replace('_', ' ').toUpperCase()} treaty.`;
    }

    if (f.personality === 'mercantile') factors.push({ label: 'Mercantile Doctrine', delta: 18 });
    if (f.personality === 'xenobio') factors.push({ label: 'Zephyri Scientific Exchange', delta: 10 });
    if (f.personality === 'industrial') factors.push({ label: 'Krellian Ore Demand', delta: 8 });
    if (f.personality === 'shadow') factors.push({ label: 'Vexari Commercial Opportunism', delta: 8 });
    if (f.personality === 'hive') factors.push({ label: 'Mauna Xenophobia', delta: -12 });
    if (f.personality === 'raider') factors.push({ label: 'Brak Disdain for Merchants', delta: -16 });
    if (hasAdvisor(state, 'broker')) factors.push({ label: 'Trade Envoy Bonus', delta: 12 });
    if (closestDist < 480) {
      factors.push({
        label: f.personality === 'hive' ? 'Border Encroachment' : 'Close Trade Lanes',
        delta: f.personality === 'hive' ? -10 : 8,
      });
    }
    factors.push({ label: 'Council Threshold', delta: -12 });
  } else if (action === 'non_aggression') {
    base.title = `Propose Non-Aggression Pact to ${f.name}`;
    base.summary = `Establish mutual border guarantees and missile-free buffer zones with ${f.name}.`;
    base.benefitsText = 'Deters hostile raids/tribute demands, preserves trade, and grants +8 relations once ratified.';
    base.risksText = 'Cannot be re-signed while active. Rejection sets a 16-day council cooldown.';
    base.deliberationSeconds = 48;

    if (base.allowed && f.treatyWithPlayer === 'war') {
      base.allowed = false;
      base.blockReason = 'Negotiate peace before proposing Non-Aggression.';
    } else if (base.allowed && currentRank >= TREATY_RANK.non_aggression) {
      base.allowed = false;
      base.blockReason =
        f.treatyWithPlayer === 'non_aggression'
          ? 'Non-Aggression Pact is already active.'
          : 'Superseded by Full Sector Alliance.';
    }

    if (f.treatyWithPlayer === 'trade') factors.push({ label: 'Existing Trade Trust', delta: 12 });
    if (powerRatio >= 1.25) factors.push({ label: 'Your Military Deterrence', delta: 14 });
    else if (powerRatio < 0.7) factors.push({ label: 'Perceived Military Weakness', delta: -12 });
    if (f.personality === 'raider') factors.push({ label: 'Brak Warclan Aggression', delta: -14 });
    if (f.personality === 'hive' && closestDist < 440) {
      factors.push({ label: 'Territorial Border Friction', delta: -14 });
    }
    factors.push({ label: 'Treaty Scrutiny', delta: -22 });
  } else if (action === 'alliance') {
    base.title = `Propose Full Sector Alliance to ${f.name}`;
    base.summary = `Bind TetraCorp and ${f.name} into a permanent strategic alliance toward Sector Hegemony.`;
    base.benefitsText = '+10 Cr/day joint commerce, +6% ore prices, -20% alien tech discount, counts toward Hegemony Victory.';
    base.risksText = 'High trust bar — requires strong relations, prior treaties, and credible fleet strength.';
    base.deliberationSeconds = 56;

    if (base.allowed && f.treatyWithPlayer === 'war') {
      base.allowed = false;
      base.blockReason = 'Cannot propose alliance while at war.';
    } else if (base.allowed && f.treatyWithPlayer === 'alliance') {
      base.allowed = false;
      base.blockReason = 'Full Sector Alliance is already active.';
    }

    if (f.treatyWithPlayer === 'non_aggression') factors.push({ label: 'Non-Aggression Foundation', delta: 16 });
    else if (f.treatyWithPlayer === 'trade') factors.push({ label: 'Trade Partnership', delta: 8 });
    else factors.push({ label: 'No Prior Treaty', delta: -18 });

    if (powerRatio >= 1.1) factors.push({ label: 'Credible Fleet Partner', delta: 10 });
    else factors.push({ label: 'Insufficient Military Weight', delta: -12 });

    if (f.personality === 'mercantile') factors.push({ label: 'Cooperative Ethos', delta: 8 });
    if (f.personality === 'hive') factors.push({ label: 'Hive Isolationism', delta: -14 });
    if (f.personality === 'shadow') factors.push({ label: 'Vexari Distrust of Commitments', delta: -12 });
    factors.push({ label: 'Alliance Commitment Bar', delta: -42 });
  } else if (action === 'peace') {
    const peaceFee =
      powerRatio >= 1.35 ? 150 : f.relationToPlayer < -55 ? 420 : 280;
    base.title = `Offer Ceasefire to ${f.name}`;
    base.summary = `Transmit formal ceasefire terms with ${peaceFee} Cr in escrowed war reparations to end hostilities.`;
    base.benefitsText = 'Ends active war and restores Neutral status (+25 relations).';
    base.risksText = `${peaceFee} Cr escrowed during talks (fully refunded if ${f.name} rejects peace).`;
    base.costCredits = peaceFee;
    base.deliberationSeconds = 44;

    if (base.allowed && f.treatyWithPlayer !== 'war') {
      base.allowed = false;
      base.blockReason = `Not currently at war with ${f.name}.`;
    } else if (base.allowed && state.factions.player.credits < peaceFee) {
      base.allowed = false;
      base.blockReason = `Requires ${peaceFee} Cr for escrowed reparations.`;
    }

    factors.push({ label: `Escrowed Reparations (${peaceFee} Cr)`, delta: 22 });
    if (powerRatio >= 1.3) factors.push({ label: 'Your Battlefield Advantage', delta: 22 });
    else if (powerRatio < 0.75) factors.push({ label: 'Enemy Expects Victory', delta: -18 });
    if (theirCols === 1 && playerCols >= 2) factors.push({ label: 'Enemy War Exhaustion', delta: 18 });
    if (f.personality === 'raider') factors.push({ label: 'Brak Bloodlust', delta: -12 });
    factors.push({ label: 'Wartime Bitterness', delta: -16 });
  } else if (action === 'demand_tribute') {
    base.title = `Demand Tribute from ${f.name}`;
    base.summary = `Issue an ultimatum demanding sector protection payments backed by your fleet strength.`;
    base.benefitsText = 'If intimidated, yields 220–520 Cr from their treasury.';
    base.risksText = 'Immediately damages relations (-14). Refusal risks an outright declaration of war!';
    base.deliberationSeconds = 36;

    if (powerRatio >= 1.7) factors.push({ label: 'Overwhelming Military Superiority', delta: 38 });
    else if (powerRatio >= 1.25) factors.push({ label: 'Superior Military Force', delta: 16 });
    else factors.push({ label: 'Unconvincing Threat', delta: -34 });

    if (playerCols > theirCols) factors.push({ label: `Colony Advantage (${playerCols} vs ${theirCols})`, delta: 14 });
    if (f.credits < 260) factors.push({ label: 'Low Enemy Treasury', delta: -24 });
    if (f.personality === 'raider') factors.push({ label: 'Brak Defiance', delta: -28 });
    if (f.personality === 'mercantile' || f.personality === 'xenobio') {
      factors.push({ label: 'Pragmatic Risk Aversion', delta: 10 });
    }
    factors.push({ label: 'Diplomatic Resentment', delta: -18 });
  }

  const score = factors.reduce((acc, item) => acc + item.delta, 0);
  const chancePct = Math.max(5, Math.min(95, Math.round(50 + score * 1.05)));
  const outlookLabel: DiplomaticProposalAssessment['outlookLabel'] =
    chancePct >= 80
      ? 'CERTAIN'
      : chancePct >= 60
        ? 'FAVORABLE'
        : chancePct >= 40
          ? 'UNCERTAIN'
          : chancePct >= 20
            ? 'UNLIKELY'
            : 'HOSTILE';

  base.factors = factors;
  base.score = score;
  base.chancePct = chancePct;
  base.outlookLabel = outlookLabel;
  return base;
}

export function sendDiplomaticProposal(
  state: GameState,
  factionId: FactionId,
  action: DiplomaticActionType
): CommandResult {
  const assessment = evaluateDiplomaticProposal(state, factionId, action);
  if (!assessment.allowed) {
    return { ok: false, message: assessment.blockReason ?? 'Diplomatic action unavailable.' };
  }

  const f = state.factions[factionId];

  if (action === 'declare_war') {
    state.pendingProposals = state.pendingProposals.filter((p) => p.targetFaction !== factionId);
    setFactionTreaty(state, 'player', factionId, 'war');
    setFactionRelation(state, 'player', factionId, -50);
    pushAlert(state, 'warning', `War Declared on ${f.name}`, 'All treaties terminated. Expect retaliation.', {
      factionId,
    });
    return { ok: true, message: `Declared war on ${f.name}!`, sound: 'alert' };
  }

  if (assessment.costCredits > 0) {
    state.factions.player.credits = Math.max(0, state.factions.player.credits - assessment.costCredits);
  }

  if (action === 'demand_tribute') {
    setFactionRelation(state, 'player', factionId, -14);
  }

  state.pendingProposals.push({
    id: allocId(state, 'prop'),
    targetFaction: factionId,
    action,
    sentDay: state.stardateDay,
    remainingSeconds: assessment.deliberationSeconds,
    totalSeconds: assessment.deliberationSeconds,
    offeredCredits: assessment.costCredits,
  });

  const approxDays = Math.max(2, Math.round(assessment.deliberationSeconds / SECONDS_PER_DAY));
  return {
    ok: true,
    message: `Envoy dispatched to ${f.name} (${assessment.title}). Response expected in ~${approxDays} days.`,
    sound: 'hail',
  };
}

export function resolvePendingProposal(
  state: GameState,
  proposal: PendingDiplomaticProposal,
  rngVal = Math.random()
): { sound: SoundCue; accepted: boolean } {
  const f = state.factions[proposal.targetFaction];
  if (!f || !f.alive) {
    if (proposal.offeredCredits > 0) {
      state.factions.player.credits += proposal.offeredCredits;
    }
    return { sound: 'click', accepted: false };
  }

  const prevPending = state.pendingProposals;
  state.pendingProposals = prevPending.filter((p) => p.id !== proposal.id);
  const live = evaluateDiplomaticProposal(state, proposal.targetFaction, proposal.action);
  state.pendingProposals = prevPending;

  const accepted = rngVal < live.chancePct / 100;

  if (proposal.action === 'gift') {
    f.giftCooldownDays = 25;
    if (accepted) {
      f.credits += proposal.offeredCredits;
      const gain = f.personality === 'mercantile' ? 18 : f.personality === 'hive' ? 12 : 15;
      setFactionRelation(state, 'player', f.id, gain);
      if (f.treatyWithPlayer === 'hostile' && f.relationToPlayer >= -15) {
        setFactionTreaty(state, 'player', f.id, 'neutral');
      }
      const text = `${f.name} accepted your ${proposal.offeredCredits} Cr aid convoy. Bilateral relations improved (+${gain}).`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_accepted',
        text,
        resolved: false,
      });
      pushAlert(state, 'success', `Aid Received: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'hail', accepted: true };
    } else {
      state.factions.player.credits += proposal.offeredCredits;
      const text = `${f.name} turned back your aid freighter amidst ongoing hostilities. Credits returned.`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_rejected',
        text,
        resolved: false,
      });
      pushAlert(state, 'warning', `Aid Refused: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'alert', accepted: false };
    }
  }

  if (proposal.action === 'trade') {
    if (accepted && f.treatyWithPlayer !== 'war' && (TREATY_RANK[f.treatyWithPlayer] ?? 0) < TREATY_RANK.trade) {
      setFactionTreaty(state, 'player', f.id, 'trade');
      setFactionRelation(state, 'player', f.id, 8);
      f.proposalCooldownDays = 10;
      const text = `${f.name} ratified your Trade Pact! Shared commerce yields +6 Cr/day, +6% ore prices, and direct tech exchange.`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_accepted',
        text,
        resolved: false,
      });
      pushAlert(state, 'success', `Trade Pact Ratified: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'complete', accepted: true };
    }
  } else if (proposal.action === 'non_aggression') {
    if (
      accepted &&
      f.treatyWithPlayer !== 'war' &&
      (TREATY_RANK[f.treatyWithPlayer] ?? 0) < TREATY_RANK.non_aggression
    ) {
      setFactionTreaty(state, 'player', f.id, 'non_aggression');
      setFactionRelation(state, 'player', f.id, 8);
      f.proposalCooldownDays = 12;
      const text = `${f.name} council ratified the Non-Aggression Pact. Mutual borders are now formally recognized.`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_accepted',
        text,
        resolved: false,
      });
      pushAlert(state, 'success', `Non-Aggression Pact: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'complete', accepted: true };
    }
  } else if (proposal.action === 'alliance') {
    if (accepted && f.treatyWithPlayer !== 'war' && f.treatyWithPlayer !== 'alliance') {
      setFactionTreaty(state, 'player', f.id, 'alliance');
      setFactionRelation(state, 'player', f.id, 12);
      f.proposalCooldownDays = 15;
      const text = `${f.name} agreed to a Full Sector Alliance! Joint commerce pays +10 Cr/day and unites our sector charter.`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_accepted',
        text,
        resolved: false,
      });
      pushAlert(state, 'success', `Alliance Formed: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'complete', accepted: true };
    }
  } else if (proposal.action === 'peace') {
    if (accepted && f.treatyWithPlayer === 'war') {
      f.credits += proposal.offeredCredits;
      setFactionTreaty(state, 'player', f.id, 'neutral');
      setFactionRelation(state, 'player', f.id, Math.max(-15, f.relationToPlayer + 25), 'exact');
      f.proposalCooldownDays = 12;
      const text = `${f.name} accepted your ceasefire terms (${proposal.offeredCredits} Cr reparations). Hostilities have ceased.`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_accepted',
        text,
        resolved: false,
      });
      pushAlert(state, 'success', `Ceasefire Signed: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'complete', accepted: true };
    } else {
      state.factions.player.credits += proposal.offeredCredits;
      f.proposalCooldownDays = 14;
      const text = `${f.name} rejected your ceasefire offer! Escrowed ${proposal.offeredCredits} Cr reparations were returned.`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_rejected',
        text,
        resolved: false,
      });
      pushAlert(state, 'warning', `Ceasefire Rejected: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'alert', accepted: false };
    }
  } else if (proposal.action === 'demand_tribute') {
    f.proposalCooldownDays = 18;
    if (accepted && f.credits >= 200) {
      const tribute = Math.min(520, Math.max(220, Math.round(f.credits * 0.28)));
      f.credits -= tribute;
      state.factions.player.credits += tribute;
      const text = `Intimidated by your fleet strength, ${f.name} wired ${tribute} Cr in tribute!`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_accepted',
        text,
        resolved: false,
      });
      pushAlert(state, 'success', `Tribute Paid: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'cash', accepted: true };
    } else {
      setFactionRelation(state, 'player', f.id, -10);
      if (f.relationToPlayer <= -45) setFactionTreaty(state, 'player', f.id, 'war');
      const text = `${f.name} flatly refused your tribute ultimatum${f.treatyWithPlayer === 'war' ? ' and mobilized for WAR!' : '!'}`;
      state.diplomaticInbox.unshift({
        id: allocId(state, 'msg'),
        from: f.id,
        day: state.stardateDay,
        kind: 'proposal_rejected',
        text,
        resolved: false,
      });
      pushAlert(state, 'warning', `Ultimatum Rejected: ${f.name}`, text, {
        factionId: f.id,
        autoPauseKind: 'diplomacy',
      });
      return { sound: 'alert', accepted: false };
    }
  }

  f.proposalCooldownDays = 16;
  setFactionRelation(state, 'player', f.id, -4);
  const labelMap: Record<DiplomaticActionType, string> = {
    gift: 'diplomatic aid',
    trade: 'Trade Pact',
    non_aggression: 'Non-Aggression Pact',
    alliance: 'Full Sector Alliance',
    peace: 'ceasefire',
    declare_war: 'war declaration',
    demand_tribute: 'tribute demand',
  };
  const rejectText = `After council deliberation, ${f.name} declined your ${labelMap[proposal.action]} proposal (estimated odds were ${live.chancePct}%).`;
  state.diplomaticInbox.unshift({
    id: allocId(state, 'msg'),
    from: f.id,
    day: state.stardateDay,
    kind: 'proposal_rejected',
    text: rejectText,
    resolved: false,
  });
  pushAlert(state, 'warning', `Proposal Declined: ${f.name}`, rejectText, {
    factionId: f.id,
    autoPauseKind: 'diplomacy',
  });
  return { sound: 'hail', accepted: false };
}

export function respondDiplomaticMessage(
  state: GameState,
  messageId: string,
  accept: boolean
): CommandResult {
  const msg = state.diplomaticInbox.find((m) => m.id === messageId);
  if (!msg || msg.resolved) return { ok: false, message: 'Message already handled.' };
  const f = state.factions[msg.from];
  msg.resolved = true;

  if (!f || !f.alive) return { ok: true, message: 'Transmission archived.' };

  if (msg.kind === 'demand_tribute') {
    const amt = msg.tributeAmount ?? 300;
    if (accept) {
      if (state.factions.player.credits < amt) {
        msg.resolved = false;
        return { ok: false, message: `Need ${amt} Cr to pay tribute.` };
      }
      state.factions.player.credits -= amt;
      f.credits += amt;
      setFactionRelation(state, 'player', f.id, 20);
      if (f.treatyWithPlayer === 'war') setFactionTreaty(state, 'player', f.id, 'neutral');
      return { ok: true, message: `Paid ${amt} Cr tribute to ${f.name}.`, sound: 'cash' };
    } else {
      setFactionRelation(state, 'player', f.id, -20);
      if (f.relationToPlayer <= -40) setFactionTreaty(state, 'player', f.id, 'war');
      return { ok: true, message: `Refused ${f.name}'s demand!`, sound: 'alert' };
    }
  }

  if (msg.kind === 'offer_trade') {
    if (accept) {
      setFactionTreaty(state, 'player', f.id, 'trade');
      setFactionRelation(state, 'player', f.id, 15);
      return { ok: true, message: `Accepted Trade Pact with ${f.name}!`, sound: 'complete' };
    }
    setFactionRelation(state, 'player', f.id, -6);
    return { ok: true, message: `Declined ${f.name}'s trade offer.`, sound: 'click' };
  }

  if (msg.kind === 'offer_peace') {
    if (accept) {
      setFactionTreaty(state, 'player', f.id, 'neutral');
      setFactionRelation(state, 'player', f.id, Math.max(-10, f.relationToPlayer + 28), 'exact');
      return { ok: true, message: `Signed peace treaty with ${f.name}.`, sound: 'hail' };
    }
    return { ok: true, message: `Rejected ${f.name}'s peace overture.`, sound: 'click' };
  }

  return { ok: true, message: 'Transmission acknowledged.', sound: 'click' };
}

export function executeEspionage(
  state: GameState,
  targetAsteroidId: string,
  op: EspionageOpType,
  agentId?: string
): CommandResult {
  const target = state.asteroids.find((a) => a.id === targetAsteroidId);
  if (!target || !target.owner || target.owner === 'player') {
    return { ok: false, message: 'Select an alien-controlled asteroid.' };
  }

  const undercoverAgent =
    (agentId
      ? (state.agents ?? []).find(
          (a) => a.id === agentId && a.role === 'spy' && a.status === 'undercover' && a.asteroidId === target.id
        )
      : (state.agents ?? []).find(
          (a) => a.role === 'spy' && a.status === 'undercover' && a.asteroidId === target.id
        )) ?? null;

  const hasArray = countFactionBuildings(state, 'player', 'spy_uplink') > 0;
  if (!hasArray && !undercoverAgent && op !== 'recon') {
    return {
      ok: false,
      message: 'Build a Subspace Intel Array or infiltrate a Covert Agent (SPY) onto the target rock.',
    };
  }
  if (undercoverAgent && undercoverAgent.cooldown > 0) {
    return {
      ok: false,
      message: `${undercoverAgent.name} is laying low (${Math.ceil(undercoverAgent.cooldown)}s cooldown).`,
    };
  }

  const def = ESPIONAGE_OPS[op];
  if (state.factions.player.credits < def.costCredits) {
    return { ok: false, message: `Operation costs ${def.costCredits} Cr.` };
  }

  state.factions.player.credits -= def.costCredits;
  const enemyFaction = state.factions[target.owner];
  const enemyHasCounterIntel = target.buildings.some(
    (b) => b.type === 'spy_uplink' && b.buildProgress >= 1 && b.enabled
  );
  const enemyHasSecurity = target.buildings.some(
    (b) => b.type === 'security_hq' && b.buildProgress >= 1 && b.enabled
  );

  const agentSkillBonus = undercoverAgent ? 0.08 * undercoverAgent.skill : hasAdvisor(state, 'spymaster') ? 0.2 : 0;
  const arrayBonus = Math.min(0.16, countFactionBuildings(state, 'player', 'spy_uplink') * 0.08);
  const counterPenalty = (enemyHasCounterIntel ? 0.18 : 0) + (enemyHasSecurity ? 0.12 : 0);
  const successProb = Math.max(0.12, Math.min(0.95, def.baseSuccess + agentSkillBonus + arrayBonus - counterPenalty));

  const detectReduction = undercoverAgent ? Math.max(0.45, 1 - undercoverAgent.skill * 0.11) : hasAdvisor(state, 'spymaster') ? 0.65 : 1.0;
  const detectProb = Math.min(
    0.92,
    (def.detectChance + (enemyHasCounterIntel ? 0.18 : 0) + (enemyHasSecurity ? 0.12 : 0)) * detectReduction
  );

  const succeeded = state.isDemoMode ? true : Math.random() < successProb;
  const detected = state.isDemoMode ? false : Math.random() < detectProb;

  if (undercoverAgent) {
    undercoverAgent.cooldown = 32;
  }

  let outcomeText = '';
  if (succeeded) {
    state.stats.espionageSuccesses += 1;
    if (op === 'recon') {
      target.scannedByPlayer = true;
      target.intelTimer = 360;
      outcomeText = `Intel tap active on ${target.name} for 90 days.`;
    } else if (op === 'sabotage_power') {
      target.empStormTimer = Math.max(target.empStormTimer, 45);
      target.shieldCurrent = 0;
      recomputeColonyStats(target);
      addEffect(state, {
        kind: 'emp',
        scope: 'sector',
        x: target.x,
        y: target.y,
        color: '#38d6f0',
        radius: target.radius * 2.2,
        duration: 1.2,
      });
      outcomeText = `Grid Overload succeeded! ${target.name} shields & power disrupted for 45s.`;
    } else if (op === 'steal_credits') {
      const stolen = Math.min(Math.max(250, enemyFaction.credits), 350 + Math.floor(Math.random() * 400));
      enemyFaction.credits = Math.max(0, enemyFaction.credits - stolen);
      state.factions.player.credits += stolen;
      outcomeText = `Siphoned +${stolen} Cr from ${enemyFaction.name}!`;
    } else if (op === 'steal_blueprint') {
      const missing = enemyFaction.blueprints.filter(
        (bp) => !state.factions.player.blueprints.includes(bp)
      );
      if (missing.length > 0) {
        const bp = missing[Math.floor(Math.random() * missing.length)];
        state.factions.player.blueprints.push(bp);
        outcomeText = `Exfiltrated blueprint: ${BLUEPRINTS[bp].name}!`;
      } else {
        state.factions.player.credits += 380;
        outcomeText = `No unique blueprints found, but sold stolen lab data for +380 Cr.`;
      }
    } else if (op === 'incite_unrest') {
      target.morale = Math.max(10, target.morale - 35);
      target.crimeLevel = Math.min(100, (target.crimeLevel ?? 0) + 45);
      const nonHub = target.buildings.filter((b) => b.type !== 'command_hub');
      if (nonHub.length > 0) {
        const victim = nonHub[Math.floor(Math.random() * nonHub.length)];
        victim.hp = Math.max(15, victim.hp - Math.round(victim.maxHp * 0.55));
      }
      outcomeText = `Mutiny incited on ${target.name}! Crime spiked, morale plunged, and infrastructure damaged.`;
    }
  } else {
    outcomeText = `Covert op (${def.name}) failed on ${target.name}.`;
  }

  if (detected) {
    setFactionRelation(state, 'player', target.owner, -22);
    if (enemyFaction.relationToPlayer <= -48) {
      setFactionTreaty(state, 'player', target.owner, 'war');
    }
    if (undercoverAgent && (!succeeded || Math.random() < 0.45)) {
      undercoverAgent.status = 'captured';
      undercoverAgent.capturedBy = target.owner;
      undercoverAgent.ransomCost = 300 + undercoverAgent.skill * 120;
      outcomeText += ` ${undercoverAgent.name} was CAPTURED by ${enemyFaction.name} (Ransom: ${undercoverAgent.ransomCost} Cr)!`;
    } else {
      outcomeText += ` Covert trace detected by ${enemyFaction.name} (Relations -22)!`;
    }
  }

  pushAlert(state, succeeded ? 'success' : 'warning', `Espionage: ${def.name}`, outcomeText, {
    asteroidId: target.id,
    factionId: target.owner,
  });

  return { ok: succeeded, message: outcomeText, sound: succeeded ? 'spy' : 'alert' };
}
