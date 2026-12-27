import {
  ADVISORS,
  BLUEPRINTS,
  BUILDINGS,
  ESPIONAGE_OPS,
  ORE_LIST,
  SECONDS_PER_DAY,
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
  DiplomaticActionType,
  DiplomaticFactor,
  EspionageOpType,
  FactionId,
  FleetInFlight,
  GameState,
  OreBag,
  OreType,
  PendingDiplomaticProposal,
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
  const engBonus = ast.owner === 'player' && hasAdvisor(state, 'engineer') ? 1.35 : 1.0;
  return bays * 2.4 * powerRatio * engBonus;
}

export function getPlayerNetIncomePerDay(state: GameState): number {
  let income = 0;
  for (const ast of getFactionColonies(state, 'player')) {
    const moraleFactor = 0.5 + ast.morale / 120;
    income += ast.population * 0.22 * moraleFactor;
    for (const b of ast.buildings) {
      if (b.buildProgress >= 1) {
        income -= BUILDINGS[b.type].upkeepCredits;
      }
    }
  }
  for (const adv of state.market.hiredAdvisors) {
    income -= ADVISORS[adv].upkeepPerDay;
  }
  // Trade pact passive dividend (scaled for 2s/day classic calendar)
  for (const f of Object.values(state.factions)) {
    if (f.id !== 'player' && f.alive) {
      if (f.treatyWithPlayer === 'trade') income += 6;
      if (f.treatyWithPlayer === 'alliance') income += 10;
    }
  }
  return Math.round(income);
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

  const retreatingShips: Record<ShipClass, number> = {
    scout: 0,
    colony_ship: 0,
    interceptor: 0,
    frigate: 0,
  };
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
      speed: minSpeed < 999 ? minSpeed : 20,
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

export function launchMissileWave(
  state: GameState,
  fromAsteroidId: string,
  targetAsteroidId: string,
  warheads: Partial<Record<WarheadType, number>>,
  factionId: FactionId = 'player'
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

  const order: WarheadType[] = ['emp', 'standard', 'cluster', 'nuclear'];
  const manifest: Record<WarheadType, number> = {
    standard: Math.max(0, Math.floor(warheads.standard ?? 0)),
    emp: Math.max(0, Math.floor(warheads.emp ?? 0)),
    cluster: Math.max(0, Math.floor(warheads.cluster ?? 0)),
    nuclear: Math.max(0, Math.floor(warheads.nuclear ?? 0)),
  };

  const totalCount = manifest.standard + manifest.emp + manifest.cluster + manifest.nuclear;
  if (totalCount === 0) {
    return { ok: false, message: 'Select at least 1 warhead to launch.' };
  }

  for (const w of order) {
    if (from.missiles[w] < manifest[w]) {
      return { ok: false, message: `Not enough ${WARHEADS[w].name} in stockpile.` };
    }
  }

  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const nx = dx / dist;
  const ny = dy / dist;
  const perpX = -ny;
  const perpY = nx;

  // Match wave cruise speed to the fastest EMP/lead warhead or slowest warhead so the salvo arrives together!
  let waveIdx = 0;
  let hasNuke = false;
  for (const w of order) {
    const qty = manifest[w];
    if (qty <= 0) continue;
    const def = WARHEADS[w];
    if (w === 'nuclear') hasNuke = true;
    for (let k = 0; k < qty; k++) {
      from.missiles[w] -= 1;
      const spread = (waveIdx - (totalCount - 1) / 2) * 8;
      const backStep = Math.floor(waveIdx / 3) * 6;
      state.missiles.push({
        id: allocId(state, 'msl'),
        owner: factionId,
        warhead: w,
        fromAsteroidId,
        targetAsteroidId,
        x: from.x + nx * (from.radius + 4 - backStep) + perpX * spread,
        y: from.y + ny * (from.radius + 4 - backStep) + perpY * spread,
        vx: nx * def.speed,
        vy: ny * def.speed,
        speed: def.speed,
        hp: def.hp,
      });
      waveIdx++;
    }
  }

  if (factionId === 'player') {
    state.stats.missilesLaunched += totalCount;
    if (target.owner && target.owner !== 'player') {
      const targetFaction = state.factions[target.owner];
      targetFaction.relationToPlayer = Math.max(-100, targetFaction.relationToPlayer - (hasNuke ? 45 : 22));
      targetFaction.treatyWithPlayer = 'war';
      if (hasNuke) {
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
      'INCOMING MISSILE SALVO DETECTED!',
      `${state.factions[factionId].name} launched a wave of ${totalCount} missiles toward ${target.name}!`,
      { asteroidId: target.id, factionId, autoPauseKind: 'danger' }
    );
  }

  return {
    ok: true,
    message: `Launched ${totalCount}-missile wave at ${target.name}!`,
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
  if (mission === 'reinforce' && target.owner !== factionId) {
    return { ok: false, message: 'Reinforce missions must target one of your own colonies.' };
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

  // Spawn visual orbit-departure ships above the Colony Surface so players see them break orbit and fly off!
  if (!Array.isArray(state.departingShips)) {
    state.departingShips = [];
  }
  const heading = Math.atan2(target.y - from.y, target.x - from.x);
  const center = (from.gridSize - 1) / 2;
  const orbitR = from.gridSize * 0.56;
  let depIdx = 0;
  for (const cls of ['frigate', 'interceptor', 'colony_ship', 'scout'] as ShipClass[]) {
    for (let k = 0; k < manifest[cls]; k++) {
      const slotTheta = ((depIdx * 2.39996) + 0.5) % (Math.PI * 2);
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

  const hasCombat = fleet.ships.interceptor + fleet.ships.frigate > 0;
  const hasColony = fleet.ships.colony_ship > 0;
  const hasScout = fleet.ships.scout > 0;

  let nextMission: FleetInFlight['mission'];
  if (target.owner === factionId) {
    nextMission = 'reinforce';
  } else if (target.owner === null) {
    if (hasColony) nextMission = 'colonize';
    else if (hasScout) nextMission = 'scout';
    else return { ok: false, message: 'Need a Scout Probe or Colony Transport to target an unclaimed asteroid.' };
  } else {
    if (hasCombat) nextMission = 'attack';
    else if (hasScout) nextMission = 'scout';
    else return { ok: false, message: 'Need Interceptors, Frigates, or a Scout to target a rival colony.' };
  }

  fleet.targetAsteroidId = target.id;
  fleet.mission = nextMission;

  if (factionId === 'player' && nextMission === 'attack' && target.owner && target.owner !== 'player') {
    const tf = state.factions[target.owner];
    tf.relationToPlayer = Math.max(-100, tf.relationToPlayer - 25);
    tf.treatyWithPlayer = 'war';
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
    power += 40; // colony baseline
    power += ast.stationedShips.scout * 5;
    power += ast.stationedShips.interceptor * 28;
    power += ast.stationedShips.frigate * 75;
    power += (ast.missiles.standard + ast.missiles.emp * 1.4 + ast.missiles.cluster * 1.6 + ast.missiles.nuclear * 2.5) * 20;
    power += ast.buildings.filter((b) => b.type === 'defense_laser' && b.buildProgress >= 1).length * 22;
    power += ast.shieldMax * 0.25;
  }
  for (const flt of state.fleets) {
    if (flt.owner !== factionId) continue;
    power += flt.ships.interceptor * 28 + flt.ships.frigate * 75;
  }
  for (const btl of state.battles ?? []) {
    for (const s of btl.ships) {
      if (s.owner !== factionId || s.hp <= 0) continue;
      if (s.shipClass === 'scout') power += 5;
      else if (s.shipClass === 'interceptor') power += 28;
      else if (s.shipClass === 'frigate') power += 75;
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
    deliberationSeconds: 28,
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
    base.deliberationSeconds = 20;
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

  // Cooldown check for treaty/tribute proposals after recent rejection
  if (base.allowed && f.proposalCooldownDays > 0 && action !== 'peace') {
    base.allowed = false;
    base.blockReason = `${f.name} council is in recess after recent talks (${Math.ceil(f.proposalCooldownDays)}d).`;
  }

  // Shared real strategic factors
  const relFactor = Math.round(f.relationToPlayer * 0.65);
  factors.push({ label: `Current Relations (${Math.round(f.relationToPlayer)})`, delta: relFactor });

  if (action === 'trade') {
    base.title = `Propose Trade Pact to ${f.name}`;
    base.summary = `Open shared shipping lanes and tariff exemptions between TetraCorp and ${f.name}.`;
    base.benefitsText = '+6 Cr/day trade dividend, +6% ore sale prices, and +8 relations upon ratification.';
    base.risksText = 'Rejection incurs a brief diplomatic cooldown and -4 relations.';
    base.deliberationSeconds = 24;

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

    if (f.personality === 'mercantile') factors.push({ label: 'Rigellian Mercantile Doctrine', delta: 18 });
    if (f.personality === 'shadow') factors.push({ label: 'Vexari Commercial Opportunism', delta: 8 });
    if (f.personality === 'hive') factors.push({ label: 'Mauna Xenophobia', delta: -12 });
    if (f.personality === 'raider') factors.push({ label: 'Brak Disdain for Merchants', delta: -16 });
    if (hasAdvisor(state, 'broker')) factors.push({ label: 'TetraCorp Broker Envoy', delta: 12 });
    if (closestDist < 420) {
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
    base.deliberationSeconds = 30;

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
    if (f.personality === 'hive' && closestDist < 380) {
      factors.push({ label: 'Territorial Border Friction', delta: -14 });
    }
    factors.push({ label: 'Treaty Scrutiny', delta: -22 });
  } else if (action === 'alliance') {
    base.title = `Propose Full Sector Alliance to ${f.name}`;
    base.summary = `Bind TetraCorp and ${f.name} into a permanent strategic alliance toward Sector Hegemony.`;
    base.benefitsText = '+10 Cr/day joint commerce, +6% ore prices, ends hostile spying, and counts toward Hegemony Victory.';
    base.risksText = 'High trust bar — requires strong relations, prior treaties, and credible fleet strength.';
    base.deliberationSeconds = 36;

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

    if (f.personality === 'mercantile') factors.push({ label: 'Rigellian Cooperative Ethos', delta: 8 });
    if (f.personality === 'hive') factors.push({ label: 'Mauna Isolationism', delta: -14 });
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
    base.deliberationSeconds = 28;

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
    base.benefitsText = 'If intimidated, yields 200–450 Cr from their treasury.';
    base.risksText = 'Immediately damages relations (-18). Refusal risks an outright declaration of war!';
    base.deliberationSeconds = 22;

    if (powerRatio >= 1.7) factors.push({ label: 'Overwhelming Military Superiority', delta: 38 });
    else if (powerRatio >= 1.25) factors.push({ label: 'Superior Military Force', delta: 16 });
    else factors.push({ label: 'Unconvincing Threat', delta: -34 });

    if (playerCols > theirCols) factors.push({ label: `Colony Advantage (${playerCols} vs ${theirCols})`, delta: 14 });
    if (f.credits < 260) factors.push({ label: 'Low Enemy Treasury', delta: -24 });
    if (f.personality === 'raider') factors.push({ label: 'Brak Defiance', delta: -28 });
    if (f.personality === 'mercantile') factors.push({ label: 'Pragmatic Risk Aversion', delta: 10 });
    factors.push({ label: 'Diplomatic Resentment', delta: -18 });
  }

  const score = factors.reduce((acc, item) => acc + item.delta, 0);
  // Convert score into smooth probability (score 0 => 50%, +35 => ~85%, -35 => ~15%)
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

  // Unilateral declaration of war takes effect immediately upon player confirmation
  if (action === 'declare_war') {
    state.pendingProposals = state.pendingProposals.filter((p) => p.targetFaction !== factionId);
    f.treatyWithPlayer = 'war';
    f.relationToPlayer = Math.max(-100, f.relationToPlayer - 50);
    pushAlert(state, 'warning', `War Declared on ${f.name}`, 'All treaties terminated. Expect retaliation.', {
      factionId,
    });
    return { ok: true, message: `Declared war on ${f.name}!`, sound: 'alert' };
  }

  // Escrow upfront credits if applicable
  if (assessment.costCredits > 0) {
    state.factions.player.credits = Math.max(0, state.factions.player.credits - assessment.costCredits);
  }

  // Demanding tribute immediately sours relations even while they deliberate
  if (action === 'demand_tribute') {
    f.relationToPlayer = Math.max(-100, f.relationToPlayer - 14);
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

  // Temporarily exclude this proposal while evaluating live strategic factors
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
      f.relationToPlayer = Math.min(100, f.relationToPlayer + gain);
      if (f.treatyWithPlayer === 'hostile' && f.relationToPlayer >= -15) {
        f.treatyWithPlayer = 'neutral';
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
      // War-time refusal returns the convoy credits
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
      f.treatyWithPlayer = 'trade';
      f.relationToPlayer = Math.min(100, f.relationToPlayer + 8);
      f.proposalCooldownDays = 10;
      const text = `${f.name} ratified your Trade Pact! Shared commerce yields +6 Cr/day and +6% ore prices.`;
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
      f.treatyWithPlayer = 'non_aggression';
      f.relationToPlayer = Math.min(100, f.relationToPlayer + 8);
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
      f.treatyWithPlayer = 'alliance';
      f.relationToPlayer = Math.min(100, f.relationToPlayer + 12);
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
      f.treatyWithPlayer = 'neutral';
      f.relationToPlayer = Math.max(-15, f.relationToPlayer + 25);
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
      // Refund escrowed peace reparations on rejection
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
      const tribute = Math.min(450, Math.max(200, Math.round(f.credits * 0.28)));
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
      f.relationToPlayer = Math.max(-100, f.relationToPlayer - 10);
      if (f.relationToPlayer <= -45) f.treatyWithPlayer = 'war';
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

  // Generic rejection for trade / non_aggression / alliance
  f.proposalCooldownDays = 16;
  f.relationToPlayer = Math.max(-100, f.relationToPlayer - 4);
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

  const succeeded = state.isDemoMode ? true : Math.random() < successProb;
  const detected = state.isDemoMode ? false : Math.random() < detectProb;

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
