import {
  ADVISORS,
  BLUEPRINTS,
  BUILDINGS,
  ESPIONAGE_OPS,
  ORE_LIST,
  SHIPS,
  WARHEADS,
} from '../data/catalog';
import { createBuildingInstance, recomputeColonyStats } from './generator';
import type {
  AdvisorId,
  AlertLogEntry,
  Asteroid,
  BlueprintId,
  BuildingType,
  EspionageOpType,
  FactionId,
  GameState,
  OreBag,
  OreType,
  ShipClass,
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
  if (state.alerts.length > 60) {
    state.alerts.length = 60;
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
  if (state.effects.length > 90) {
    state.effects.splice(0, state.effects.length - 90);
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

export function hasAdvisor(state: GameState, advisor: AdvisorId): boolean {
  return state.market.hiredAdvisors.includes(advisor);
}

export function getOreSellMultiplier(state: GameState): number {
  const relays = countFactionBuildings(state, 'player', 'trade_beacon');
  const brokerBonus = hasAdvisor(state, 'broker') ? 0.18 : 0;
  const tradePacts = Object.values(state.factions).filter(
    (f) => f.id !== 'player' && f.alive && (f.treatyWithPlayer === 'trade' || f.treatyWithPlayer === 'alliance')
  ).length;
  return 1 + Math.min(0.4, relays * 0.08) + brokerBonus + tradePacts * 0.06;
}

export function getBuildSpeedMultiplier(state: GameState, factionId: FactionId): number {
  if (factionId === 'player' && hasAdvisor(state, 'engineer')) return 1.3;
  return 1.0;
}

export function canAfford(
  state: GameState,
  factionId: FactionId,
  credits: number,
  ores: Partial<OreBag>
): boolean {
  const f = state.factions[factionId];
  if (f.credits < credits) return false;
  for (const ore of ORE_LIST) {
    const req = ores[ore] ?? 0;
    if (f.oreStock[ore] < req) return false;
  }
  return true;
}

export function spendResources(
  state: GameState,
  factionId: FactionId,
  credits: number,
  ores: Partial<OreBag>
): void {
  const f = state.factions[factionId];
  f.credits = Math.max(0, Math.round(f.credits - credits));
  for (const ore of ORE_LIST) {
    const req = ores[ore] ?? 0;
    if (req > 0) {
      f.oreStock[ore] = Math.max(0, Number((f.oreStock[ore] - req).toFixed(2)));
    }
  }
}

export function getPlayerNetIncomePerDay(state: GameState): number {
  let income = 0;
  for (const ast of getFactionColonies(state, 'player')) {
    const moraleFactor = 0.5 + ast.morale / 120;
    income += ast.population * 0.85 * moraleFactor;
    for (const b of ast.buildings) {
      if (b.buildProgress >= 1) {
        income -= BUILDINGS[b.type].upkeepCredits;
      }
    }
  }
  for (const adv of state.market.hiredAdvisors) {
    income -= ADVISORS[adv].upkeepPerDay;
  }
  // Trade pact passive dividend
  for (const f of Object.values(state.factions)) {
    if (f.id !== 'player' && f.alive) {
      if (f.treatyWithPlayer === 'trade') income += 22;
      if (f.treatyWithPlayer === 'alliance') income += 35;
    }
  }
  return Math.round(income);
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
  if (!canAfford(state, factionId, def.costCredits, def.costOres)) {
    return { ok: false, message: 'Insufficient credits or ores.' };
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

  spendResources(state, factionId, def.costCredits, def.costOres);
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
  const repairCost = Math.max(20, Math.round(Math.max(120, BUILDINGS[b.type].costCredits) * 0.45 * damageRatio * engDiscount));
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
  if (!canAfford(state, factionId, def.costCredits, def.costOres)) {
    return { ok: false, message: 'Insufficient credits or ores.' };
  }

  spendResources(state, factionId, def.costCredits, def.costOres);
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
  if (ast.shipQueue.length >= 6) {
    return { ok: false, message: 'Shipyard queue is full.' };
  }
  if (!canAfford(state, factionId, def.costCredits, def.costOres)) {
    return { ok: false, message: 'Insufficient credits or ores.' };
  }

  spendResources(state, factionId, def.costCredits, def.costOres);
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
  factionId: FactionId = 'player'
): CommandResult {
  if (fromAsteroidId === targetAsteroidId) {
    return { ok: false, message: 'Cannot fire on your own launch site.' };
  }
  const from = state.asteroids.find((a) => a.id === fromAsteroidId);
  const target = state.asteroids.find((a) => a.id === targetAsteroidId);
  if (!from || !target) return { ok: false, message: 'Invalid launch or target asteroid.' };
  if (from.owner !== factionId) return { ok: false, message: 'You do not control the launch colony.' };
  if (from.missiles[warhead] <= 0) return { ok: false, message: `No ${WARHEADS[warhead].name} in stockpile.` };

  const readySilo = from.buildings.find(
    (b) =>
      b.type === 'missile_silo' &&
      b.buildProgress >= 1 &&
      b.enabled &&
      b.empDisabledTimer <= 0 &&
      from.empStormTimer <= 0
  );
  if (!readySilo) return { ok: false, message: 'No operational Missile Silo online.' };

  from.missiles[warhead] -= 1;
  const def = WARHEADS[warhead];
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dist = Math.max(1, Math.hypot(dx, dy));

  state.missiles.push({
    id: allocId(state, 'msl'),
    owner: factionId,
    warhead,
    fromAsteroidId,
    targetAsteroidId,
    x: from.x + (dx / dist) * (from.radius + 4),
    y: from.y + (dy / dist) * (from.radius + 4),
    vx: (dx / dist) * def.speed,
    vy: (dy / dist) * def.speed,
    speed: def.speed,
    hp: def.hp,
  });

  if (factionId === 'player') {
    state.stats.missilesLaunched += 1;
    if (target.owner && target.owner !== 'player') {
      const targetFaction = state.factions[target.owner];
      targetFaction.relationToPlayer = Math.max(-100, targetFaction.relationToPlayer - (warhead === 'nuclear' ? 45 : 22));
      targetFaction.treatyWithPlayer = 'war';
      if (warhead === 'nuclear') {
        // Other alien factions frown on nukes
        for (const f of Object.values(state.factions)) {
          if (f.id !== 'player' && f.id !== target.owner && f.alive) {
            f.relationToPlayer = Math.max(-100, f.relationToPlayer - 10);
          }
        }
      }
    }
  } else if (target.owner === 'player') {
    pushAlert(
      state,
      'danger',
      'INCOMING MISSILE DETECTED!',
      `${state.factions[factionId].name} launched a ${def.name} toward ${target.name}!`,
      { asteroidId: target.id, factionId, autoPauseKind: 'danger' }
    );
  }

  return {
    ok: true,
    message: `Launched ${def.name} at ${target.name}.`,
    sound: 'missile',
  };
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

  const manifest: Record<ShipClass, number> = {
    scout: Math.max(0, Math.floor(ships.scout ?? 0)),
    colony_ship: Math.max(0, Math.floor(ships.colony_ship ?? 0)),
    interceptor: Math.max(0, Math.floor(ships.interceptor ?? 0)),
    frigate: Math.max(0, Math.floor(ships.frigate ?? 0)),
  };

  const totalShips =
    manifest.scout + manifest.colony_ship + manifest.interceptor + manifest.frigate;
  if (totalShips === 0) return { ok: false, message: 'No ships selected for dispatch.' };

  for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
    if (from.stationedShips[cls] < manifest[cls]) {
      return { ok: false, message: `Not enough ${SHIPS[cls].name} stationed at ${from.name}.` };
    }
  }

  if (mission === 'colonize' && manifest.colony_ship <= 0) {
    return { ok: false, message: 'Colonization mission requires at least 1 Colony Transport.' };
  }
  if (mission === 'colonize' && target.owner !== null) {
    return { ok: false, message: `${target.name} is already claimed!` };
  }

  let minSpeed = 999;
  let totalHp = 0;
  for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
    if (manifest[cls] > 0) {
      from.stationedShips[cls] -= manifest[cls];
      minSpeed = Math.min(minSpeed, SHIPS[cls].speed);
      totalHp += SHIPS[cls].hp * manifest[cls];
    }
  }

  state.fleets.push({
    id: allocId(state, 'flt'),
    owner: factionId,
    fromAsteroidId,
    targetAsteroidId,
    mission,
    ships: manifest,
    x: from.x,
    y: from.y,
    speed: minSpeed,
    hp: totalHp,
    maxHp: totalHp,
  });

  if (factionId === 'player' && mission === 'attack' && target.owner && target.owner !== 'player') {
    const tf = state.factions[target.owner];
    tf.relationToPlayer = Math.max(-100, tf.relationToPlayer - 25);
    tf.treatyWithPlayer = 'war';
  } else if (factionId !== 'player' && mission === 'attack' && target.owner === 'player') {
    pushAlert(
      state,
      'danger',
      'HOSTILE FLEET INBOUND!',
      `${state.factions[factionId].name} strike fleet heading for ${target.name}!`,
      { asteroidId: target.id, factionId, autoPauseKind: 'danger' }
    );
  }

  return {
    ok: true,
    message: `Dispatched ${mission.toUpperCase()} wing (${totalShips} ships) to ${target.name}.`,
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
  const available = Math.floor(state.factions.player.oreStock[ore]);
  const qty = Math.min(available, Math.max(0, Math.floor(amount)));
  if (qty <= 0) return { ok: false, message: 'No units available to sell.' };

  const unitPrice = Math.round(state.market.prices[ore] * getOreSellMultiplier(state));
  const total = qty * unitPrice;
  state.factions.player.oreStock[ore] = Number((state.factions.player.oreStock[ore] - qty).toFixed(2));
  state.factions.player.credits += total;
  state.market.totalSales += total;
  state.stats.oreSoldValue += total;

  return {
    ok: true,
    message: `Sold ${qty} ${ore.toUpperCase()} for +${total} Cr.`,
    sound: 'cash',
  };
}

export function sellAllOres(state: GameState, reserveBasic = 12): CommandResult {
  if (state.market.convoyDockedTimer <= 0) {
    return { ok: false, message: 'TetraCorp Supply Convoy is currently in transit.' };
  }
  let earned = 0;
  let units = 0;
  const mult = getOreSellMultiplier(state);

  for (const ore of ORE_LIST) {
    const keep = ore === 'ferrite' || ore === 'silicate' ? reserveBasic : 0;
    const sellQty = Math.max(0, Math.floor(state.factions.player.oreStock[ore]) - keep);
    if (sellQty > 0) {
      const value = sellQty * Math.round(state.market.prices[ore] * mult);
      state.factions.player.oreStock[ore] = Number((state.factions.player.oreStock[ore] - sellQty).toFixed(2));
      earned += value;
      units += sellQty;
    }
  }

  if (units === 0) return { ok: false, message: 'No surplus ores above reserve to sell.' };
  state.factions.player.credits += earned;
  state.market.totalSales += earned;
  state.stats.oreSoldValue += earned;

  return {
    ok: true,
    message: `Sold ${units} units of ore to TetraCorp for +${earned} Cr.`,
    sound: 'cash',
  };
}

export function buyBlueprint(state: GameState, blueprintId: BlueprintId): CommandResult {
  if (state.market.convoyDockedTimer <= 0) {
    return { ok: false, message: 'Blueprints can only be purchased while the TetraCorp Convoy is docked.' };
  }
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

export function hireAdvisor(state: GameState, advisorId: AdvisorId): CommandResult {
  if (state.market.hiredAdvisors.includes(advisorId)) {
    return { ok: false, message: 'Advisor already on staff.' };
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

export function diplomacyAction(
  state: GameState,
  factionId: FactionId,
  action: 'gift' | 'trade' | 'non_aggression' | 'alliance' | 'peace' | 'declare_war' | 'demand_tribute'
): CommandResult {
  const f = state.factions[factionId];
  if (!f || factionId === 'player' || !f.alive) {
    return { ok: false, message: 'Faction unavailable.' };
  }

  if (action === 'gift') {
    const cost = 300;
    if (state.factions.player.credits < cost) {
      return { ok: false, message: `Diplomatic gift requires ${cost} Cr.` };
    }
    state.factions.player.credits -= cost;
    f.credits += cost;
    f.relationToPlayer = Math.min(100, f.relationToPlayer + 18);
    if (f.treatyWithPlayer === 'hostile' && f.relationToPlayer >= -15) {
      f.treatyWithPlayer = 'neutral';
    }
    return { ok: true, message: `Sent ${cost} Cr aid to ${f.name} (Relations +18).`, sound: 'hail' };
  }

  if (action === 'declare_war') {
    f.treatyWithPlayer = 'war';
    f.relationToPlayer = Math.max(-100, f.relationToPlayer - 50);
    pushAlert(state, 'warning', `War Declared on ${f.name}`, 'All treaties terminated. Expect retaliation.', { factionId });
    return { ok: true, message: `Declared war on ${f.name}!`, sound: 'alert' };
  }

  if (action === 'peace') {
    if (f.treatyWithPlayer !== 'war') return { ok: false, message: 'Not currently at war.' };
    const peaceFee = f.relationToPlayer < -50 ? 450 : 250;
    if (state.factions.player.credits < peaceFee) {
      return { ok: false, message: `Ceasefire reparations require ${peaceFee} Cr.` };
    }
    state.factions.player.credits -= peaceFee;
    f.credits += peaceFee;
    f.treatyWithPlayer = 'neutral';
    f.relationToPlayer = Math.max(-15, f.relationToPlayer + 32);
    return { ok: true, message: `${f.name} accepted ceasefire for ${peaceFee} Cr.`, sound: 'hail' };
  }

  if (action === 'trade') {
    if (f.treatyWithPlayer === 'war') return { ok: false, message: 'Cannot sign Trade Pact while at war.' };
    const threshold = f.personality === 'mercantile' ? 0 : 12;
    if (f.relationToPlayer < threshold) {
      return { ok: false, message: `${f.name} declined (requires relations >= ${threshold}).` };
    }
    f.treatyWithPlayer = 'trade';
    f.relationToPlayer = Math.min(100, f.relationToPlayer + 10);
    return { ok: true, message: `Signed Trade Pact with ${f.name} (+22 Cr/day & +6% ore prices)!`, sound: 'complete' };
  }

  if (action === 'non_aggression') {
    if (f.treatyWithPlayer === 'war') return { ok: false, message: 'Negotiate peace first.' };
    if (f.relationToPlayer < 22) {
      return { ok: false, message: `${f.name} declined Non-Aggression Pact (requires relations >= 22).` };
    }
    f.treatyWithPlayer = 'non_aggression';
    f.relationToPlayer = Math.min(100, f.relationToPlayer + 12);
    return { ok: true, message: `Non-Aggression Pact ratified with ${f.name}.`, sound: 'complete' };
  }

  if (action === 'alliance') {
    if (f.treatyWithPlayer === 'war') return { ok: false, message: 'Cannot ally while at war.' };
    if (f.relationToPlayer < 55) {
      return { ok: false, message: `${f.name} declined Full Alliance (requires relations >= 55).` };
    }
    f.treatyWithPlayer = 'alliance';
    f.relationToPlayer = Math.min(100, f.relationToPlayer + 15);
    pushAlert(state, 'success', `Alliance Formed with ${f.name}`, 'Shared intel and +35 Cr/day joint commerce.');
    return { ok: true, message: `Formed Full Sector Alliance with ${f.name}!`, sound: 'complete' };
  }

  if (action === 'demand_tribute') {
    const playerColonies = getFactionColonies(state, 'player').length;
    const theirColonies = getFactionColonies(state, factionId).length;
    f.relationToPlayer = Math.max(-100, f.relationToPlayer - 16);
    if (playerColonies > theirColonies && f.credits >= 250 && f.personality !== 'raider') {
      const tribute = Math.min(450, Math.round(f.credits * 0.3));
      f.credits -= tribute;
      state.factions.player.credits += tribute;
      return { ok: true, message: `${f.name} yielded ${tribute} Cr in tribute!`, sound: 'cash' };
    }
    if (f.relationToPlayer <= -45) f.treatyWithPlayer = 'war';
    return { ok: false, message: `${f.name} rejected your demand and relations soured!`, sound: 'alert' };
  }

  return { ok: false, message: 'Unknown diplomatic action.' };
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
      f.relationToPlayer = Math.min(100, f.relationToPlayer + 20);
      if (f.treatyWithPlayer === 'war') f.treatyWithPlayer = 'neutral';
      return { ok: true, message: `Paid ${amt} Cr tribute to ${f.name}.`, sound: 'cash' };
    } else {
      f.relationToPlayer = Math.max(-100, f.relationToPlayer - 20);
      if (f.relationToPlayer <= -40) f.treatyWithPlayer = 'war';
      return { ok: true, message: `Refused ${f.name}'s demand!`, sound: 'alert' };
    }
  }

  if (msg.kind === 'offer_trade') {
    if (accept) {
      f.treatyWithPlayer = 'trade';
      f.relationToPlayer = Math.min(100, f.relationToPlayer + 15);
      return { ok: true, message: `Accepted Trade Pact with ${f.name}!`, sound: 'complete' };
    }
    f.relationToPlayer = Math.max(-100, f.relationToPlayer - 6);
    return { ok: true, message: `Declined ${f.name}'s trade offer.`, sound: 'click' };
  }

  if (msg.kind === 'offer_peace') {
    if (accept) {
      f.treatyWithPlayer = 'neutral';
      f.relationToPlayer = Math.max(-10, f.relationToPlayer + 28);
      return { ok: true, message: `Signed peace treaty with ${f.name}.`, sound: 'hail' };
    }
    return { ok: true, message: `Rejected ${f.name}'s peace overture.`, sound: 'click' };
  }

  return { ok: true, message: 'Transmission acknowledged.', sound: 'click' };
}

export function executeEspionage(
  state: GameState,
  targetAsteroidId: string,
  op: EspionageOpType
): CommandResult {
  const target = state.asteroids.find((a) => a.id === targetAsteroidId);
  if (!target || !target.owner || target.owner === 'player') {
    return { ok: false, message: 'Select an alien-controlled asteroid.' };
  }
  const hasArray = countFactionBuildings(state, 'player', 'spy_uplink') > 0;
  if (!hasArray && op !== 'recon') {
    return { ok: false, message: 'Build a Subspace Intel Array to run offensive espionage ops.' };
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

  const spyBonus = hasAdvisor(state, 'spymaster') ? 0.25 : 0;
  const arrayBonus = Math.min(0.18, countFactionBuildings(state, 'player', 'spy_uplink') * 0.08);
  const counterPenalty = enemyHasCounterIntel ? 0.2 : 0;
  const successProb = Math.max(0.12, Math.min(0.95, def.baseSuccess + spyBonus + arrayBonus - counterPenalty));

  const detectReduction = hasAdvisor(state, 'spymaster') ? 0.65 : 1.0;
  const detectProb = Math.min(0.92, (def.detectChance + (enemyHasCounterIntel ? 0.2 : 0)) * detectReduction);

  const succeeded = Math.random() < successProb;
  const detected = Math.random() < detectProb;

  let outcomeText = '';
  if (succeeded) {
    state.stats.espionageSuccesses += 1;
    if (op === 'recon') {
      target.scannedByPlayer = true;
      target.intelTimer = 360; // 90 days
      outcomeText = `Intel tap active on ${target.name} for 90 days.`;
    } else if (op === 'sabotage_power') {
      target.empStormTimer = Math.max(target.empStormTimer, 24);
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
      outcomeText = `Grid Overload succeeded! ${target.name} shields & power disrupted for 24s.`;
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
        // Fallback: bonus credits for raw research data
        state.factions.player.credits += 380;
        outcomeText = `No unique blueprints found, but sold stolen lab data for +380 Cr.`;
      }
    } else if (op === 'incite_unrest') {
      target.morale = Math.max(10, target.morale - 35);
      const nonHub = target.buildings.filter((b) => b.type !== 'command_hub');
      if (nonHub.length > 0) {
        const victim = nonHub[Math.floor(Math.random() * nonHub.length)];
        victim.hp = Math.max(15, victim.hp - Math.round(victim.maxHp * 0.55));
      }
      outcomeText = `Mutiny incited on ${target.name}! Morale plunged and infrastructure damaged.`;
    }
  } else {
    outcomeText = `Covert op (${def.name}) failed on ${target.name}.`;
  }

  if (detected) {
    enemyFaction.relationToPlayer = Math.max(-100, enemyFaction.relationToPlayer - 22);
    if (enemyFaction.relationToPlayer <= -48) {
      enemyFaction.treatyWithPlayer = 'war';
    }
    outcomeText += ` Agents were detected by ${enemyFaction.name} (Relations -22)!`;
  }

  pushAlert(state, succeeded ? 'success' : 'warning', `Espionage: ${def.name}`, outcomeText, {
    asteroidId: target.id,
    factionId: target.owner,
  });

  return { ok: succeeded, message: outcomeText, sound: succeeded ? 'spy' : 'alert' };
}
