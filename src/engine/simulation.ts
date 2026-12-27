import {
  ADVISORS,
  AI_FACTION_IDS,
  BLUEPRINTS,
  BUILDINGS,
  ORE_LIST,
  ORES,
  SECONDS_PER_DAY,
  SHIPS,
  WARHEADS,
} from '../data/catalog';
import {
  addEffect,
  allocId,
  countFactionBuildings,
  dispatchFleet,
  getBuildSpeedMultiplier,
  getColonyRepairRatePerSec,
  getFactionColonies,
  hasAdvisor,
  launchMissile,
  placeBuilding,
  pushAlert,
  queueMissile,
  queueShip,
  resolvePendingProposal,
  type SoundCue,
} from './commands';
import { placeInitialBuilding, recomputeColonyStats } from './generator';
import type {
  ActiveBattle,
  Asteroid,
  BattleShipEntity,
  BlueprintId,
  BuildingType,
  FactionId,
  FleetInFlight,
  GameState,
  MissileInFlight,
  ShipClass,
  SurfaceMissileEntity,
  WarheadType,
} from '../types/game';

export interface TickResult {
  sounds: SoundCue[];
  dayAdvanced: boolean;
  autosaveDue: boolean;
}

export function tickGame(state: GameState, rawDtSeconds: number): TickResult {
  const result: TickResult = {
    sounds: [],
    dayAdvanced: false,
    autosaveDue: false,
  };

  if (!Array.isArray(state.battles)) {
    state.battles = [];
  }
  if (!Array.isArray(state.surfaceMissiles)) {
    state.surfaceMissiles = [];
  }
  if (!Array.isArray(state.surfaceBeams)) {
    state.surfaceBeams = [];
  }
  if (!Array.isArray(state.departingShips)) {
    state.departingShips = [];
  }

  // Visual effects always tick gently even if paused (capped)
  const fxDt = Math.min(0.1, rawDtSeconds);
  for (let i = state.effects.length - 1; i >= 0; i--) {
    state.effects[i].age += fxDt;
    if (state.effects[i].age >= state.effects[i].duration) {
      state.effects.splice(i, 1);
    }
  }

  if (state.speed === 0 || state.outcome.status !== 'playing') {
    return result;
  }

  const totalDt = Math.min(0.15, rawDtSeconds) * state.speed;
  // Sub-step large dt values (e.g. at 8x speed) to keep missiles, lasers, collisions, and battles smooth
  const steps = Math.max(1, Math.ceil(totalDt / 0.25));
  const dt = totalDt / steps;

  for (let step = 0; step < steps; step++) {
    if ((state.speed as number) === 0 || state.outcome.status !== 'playing') break;

    const prevDay = state.stardateDay;
    state.elapsedSeconds += dt;
    const newDay = Math.floor(state.elapsedSeconds / SECONDS_PER_DAY) + 1;
    const daysElapsed = Math.max(0, newDay - prevDay);
    if (daysElapsed > 0) {
      state.stardateDay = newDay;
      result.dayAdvanced = true;
    }

    // 1. Asteroid drift, thrusters & kinetic collisions
    updateAsteroidsPhysics(state, dt, result.sounds);

    // 2. Colonies (construction, auto-repairs, production, shields, economy)
    updateColonies(state, dt, daysElapsed, result.sounds);

    // 3. TetraCorp supply convoy & market
    updateMarket(state, dt, result.sounds);

    // 4. Missiles in space & descending surface missiles (intercepted live over Colony Surface!)
    updateMissiles(state, dt, result.sounds);
    updateSurfaceMissiles(state, dt, result.sounds);

    // 5. Fleets in flight & arrivals / colonization / launching battles
    updateFleets(state, dt, result.sounds);

    // 6. Real-time orbital/surface battles over contested colonies
    updateBattles(state, dt, result.sounds);

    // 7. Alien AI brains & diplomatic deliberations
    updatePendingProposals(state, dt, result.sounds);
    updateAIFactions(state, dt, daysElapsed, result.sounds);

    // 8. Check victory & defeat conditions
    checkOutcome(state, result.sounds);

    // 9. Autosave trigger every 120 game days (~4 min at 1x, never during isolated training demos)
    if (!state.isDemoMode && state.stardateDay - state.lastAutosaveDay >= 120) {
      state.lastAutosaveDay = state.stardateDay;
      result.autosaveDue = true;
    }
  }

  return result;
}

function updateAsteroidsPhysics(state: GameState, dt: number, sounds: SoundCue[]): void {
  const margin = 42;
  for (const ast of state.asteroids) {
    // Mass-Driver Thruster steering
    if (ast.thrusterTarget && ast.owner) {
      const hasEngine = ast.buildings.some(
        (b) =>
          b.type === 'asteroid_engine' &&
          b.buildProgress >= 1 &&
          b.enabled &&
          b.empDisabledTimer <= 0 &&
          ast.empStormTimer <= 0
      );
      if (!hasEngine) {
        ast.thrusterTarget = null;
      } else {
        const dx = ast.thrusterTarget.x - ast.x;
        const dy = ast.thrusterTarget.y - ast.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 14) {
          ast.thrusterTarget = null;
          ast.vx *= 0.25;
          ast.vy *= 0.25;
        } else {
          const desiredSpeed = 12;
          const ax = (dx / dist) * desiredSpeed;
          const ay = (dy / dist) * desiredSpeed;
          const blend = Math.min(1, dt * 1.1);
          ast.vx += (ax - ast.vx) * blend;
          ast.vy += (ay - ast.vy) * blend;
        }
      }
    }

    ast.x += ast.vx * dt;
    ast.y += ast.vy * dt;

    // Soft bounce off sector borders
    if (ast.x < margin + ast.radius) {
      ast.x = margin + ast.radius;
      ast.vx = Math.abs(ast.vx) * 0.8;
    } else if (ast.x > state.sectorWidth - margin - ast.radius) {
      ast.x = state.sectorWidth - margin - ast.radius;
      ast.vx = -Math.abs(ast.vx) * 0.8;
    }

    if (ast.y < margin + ast.radius) {
      ast.y = margin + ast.radius;
      ast.vy = Math.abs(ast.vy) * 0.8;
    } else if (ast.y > state.sectorHeight - margin - ast.radius) {
      ast.y = state.sectorHeight - margin - ast.radius;
      ast.vy = -Math.abs(ast.vy) * 0.8;
    }
  }

  // Asteroid-to-asteroid elastic/kinetic collision check
  for (let i = 0; i < state.asteroids.length; i++) {
    for (let j = i + 1; j < state.asteroids.length; j++) {
      const a = state.asteroids[i];
      const b = state.asteroids[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius + 4;

      if (dist < minDist && dist > 0.001) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        a.x -= nx * (overlap * 0.55);
        a.y -= ny * (overlap * 0.55);
        b.x += nx * (overlap * 0.55);
        b.y += ny * (overlap * 0.55);

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVel = rvx * nx + rvy * ny;

        if (relVel < 0) {
          const impactSpeed = Math.abs(relVel);
          const impulse = (-(1 + 0.65) * relVel) / (1 / a.mass + 1 / b.mass);
          a.vx -= (impulse / a.mass) * nx;
          a.vy -= (impulse / a.mass) * ny;
          b.vx += (impulse / b.mass) * nx;
          b.vy += (impulse / b.mass) * ny;

          // If high-velocity impact (e.g. thruster-rammed asteroid!), deal massive kinetic damage!
          if (impactSpeed >= 6) {
            const kineticDmg = Math.round(impactSpeed * 24);
            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2;
            addEffect(state, {
              kind: 'collision',
              scope: 'sector',
              x: midX,
              y: midY,
              color: '#ff8a3d',
              radius: (a.radius + b.radius) * 1.4,
              duration: 1.1,
            });
            sounds.push('nuke');

            const aDrivenByPlayer = a.owner === 'player' && a.thrusterTarget !== null;
            const bDrivenByPlayer = b.owner === 'player' && b.thrusterTarget !== null;
            if (aDrivenByPlayer || bDrivenByPlayer) {
              state.stats.asteroidImpacts += 1;
            }

            if (a.owner) {
              applyColonyDamage(
                state,
                a,
                Math.round(kineticDmg * (b.mass / (a.mass + b.mass)) * 1.3),
                0,
                1,
                b.owner ?? 'player',
                sounds
              );
            }
            if (b.owner) {
              applyColonyDamage(
                state,
                b,
                Math.round(kineticDmg * (a.mass / (a.mass + b.mass)) * 1.3),
                0,
                1,
                a.owner ?? 'player',
                sounds
              );
            }

            a.thrusterTarget = null;
            b.thrusterTarget = null;

            if (a.owner === 'player' || b.owner === 'player') {
              pushAlert(
                state,
                'danger',
                'KINETIC ASTEROID COLLISION!',
                `${a.name} collided with ${b.name}! Shockwaves damaged surface structures.`,
                {
                  asteroidId: a.owner === 'player' ? a.id : b.id,
                  autoPauseKind: 'danger',
                }
              );
            }
          }
        }
      }
    }
  }
}

function updateColonies(
  state: GameState,
  dt: number,
  daysElapsed: number,
  sounds: SoundCue[]
): void {
  const playerMinerBonus = hasAdvisor(state, 'miner') ? 1.28 : 1.0;

  for (const ast of state.asteroids) {
    if (ast.intelTimer > 0 && ast.owner !== 'player') {
      ast.intelTimer = Math.max(0, ast.intelTimer - dt);
    }

    if (!ast.owner) continue;
    const ownerId = ast.owner;
    const faction = state.factions[ownerId];
    const buildSpeed = getBuildSpeedMultiplier(state, ownerId);

    if (ast.empStormTimer > 0) {
      ast.empStormTimer = Math.max(0, ast.empStormTimer - dt);
    }

    let statsChanged = false;
    for (const b of ast.buildings) {
      if (b.empDisabledTimer > 0) {
        b.empDisabledTimer = Math.max(0, b.empDisabledTimer - dt);
        if (b.empDisabledTimer === 0) statsChanged = true;
      }
      if (b.cooldown > 0) {
        b.cooldown = Math.max(0, b.cooldown - dt);
      }
      if (b.buildProgress < 1) {
        const def = BUILDINGS[b.type];
        b.buildProgress = Math.min(1, b.buildProgress + (dt * buildSpeed) / def.buildTime);
        b.hp = Math.min(b.maxHp, Math.round(b.maxHp * (0.15 + 0.85 * b.buildProgress)));
        if (b.buildProgress >= 1) {
          b.hp = b.maxHp;
          statsChanged = true;
          if (ownerId === 'player') {
            sounds.push('complete');
          }
        }
      }
    }

    if (statsChanged || ast.empStormTimer === 0) {
      recomputeColonyStats(ast);
    }

    const powerRatio =
      ast.powerConsumed <= 0
        ? 1
        : ast.powerProduced >= ast.powerConsumed
          ? 1
          : Math.max(0.25, ast.powerProduced / ast.powerConsumed);

    if (ast.shieldHitFlash && ast.shieldHitFlash > 0) {
      ast.shieldHitFlash = Math.max(0, ast.shieldHitFlash - dt * 2.4);
    }

    // Shield recharge (paused while under active orbital bombardment!)
    const underOrbitalAttack = (state.battles ?? []).some((b) => b.asteroidId === ast.id);
    if (ast.shieldMax > 0 && ast.empStormTimer <= 0 && powerRatio >= 0.8 && !underOrbitalAttack) {
      ast.shieldCurrent = Math.min(ast.shieldMax, ast.shieldCurrent + dt * (2.2 + ast.shieldMax * 0.008));
    }

    // Missile queue progression
    if (ast.missileQueue.length > 0 && ast.empStormTimer <= 0) {
      const siloCount = ast.buildings.filter(
        (b) => b.type === 'missile_silo' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
      ).length;
      if (siloCount > 0) {
        const item = ast.missileQueue[0];
        const rate = (1 + (siloCount - 1) * 0.5) * powerRatio * buildSpeed;
        item.progress += (dt * rate) / item.buildTime;
        if (item.progress >= 1) {
          ast.missiles[item.warhead] += 1;
          ast.missileQueue.shift();
          if (ownerId === 'player') sounds.push('complete');
        }
      }
    }

    // Shipyard queue progression
    if (ast.shipQueue.length > 0 && ast.empStormTimer <= 0) {
      const hasYard = ast.buildings.some(
        (b) => b.type === 'shipyard' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
      );
      if (hasYard) {
        const item = ast.shipQueue[0];
        item.progress += (dt * powerRatio * buildSpeed) / item.buildTime;
        if (item.progress >= 1) {
          ast.stationedShips[item.shipClass] += 1;
          ast.shipQueue.shift();
          if (ownerId === 'player') {
            state.stats.shipsBuilt += 1;
            sounds.push('complete');
          }
        }
      }
    }

    // Ore extraction (continuous — scaled to match 8s game days)
    const activeMines = ast.buildings.filter(
      (b) => b.type === 'ore_mine' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
    );
    if (activeMines.length > 0) {
      const activeRefineries = ast.buildings.filter(
        (b) => b.type === 'ore_refinery' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
      ).length;
      const refineryMult = Math.min(2.0, 1 + activeRefineries * 0.45);
      const minerMult = ownerId === 'player' ? playerMinerBonus : 1.0;

      for (const mine of activeMines) {
        const tile = ast.tiles[mine.y * ast.gridSize + mine.x];
        const veinOre = tile?.terrain === 'vein' ? tile.veinOre : undefined;
        for (const ore of ORE_LIST) {
          if (ast.oreDeposits[ore] <= 0) continue;
          const veinBonus = veinOre === ore ? 2.15 : 1.0;
          const baseRate = 0.05 * ast.oreRichness[ore] * veinBonus * refineryMult * minerMult * powerRatio;
          const extracted = Math.min(ast.oreDeposits[ore], baseRate * dt);
          if (extracted > 0) {
            ast.oreDeposits[ore] = Number((ast.oreDeposits[ore] - extracted).toFixed(3));
            faction.oreStock[ore] = Number((faction.oreStock[ore] + extracted).toFixed(3));
          }
        }
      }
    }

    // Repair Facility automated gradual repairs across all damaged structures
    const repairRate = getColonyRepairRatePerSec(state, ast);
    if (repairRate > 0) {
      const damaged = ast.buildings.filter((b) => b.buildProgress >= 1 && b.hp < b.maxHp);
      if (damaged.length > 0) {
        const accum = (ast.repairAccum ?? 0) + repairRate * dt;
        const wholeHp = Math.floor(accum);
        ast.repairAccum = accum - wholeHp;
        if (wholeHp > 0) {
          for (const b of damaged) {
            b.hp = Math.min(b.maxHp, b.hp + wholeHp);
          }
        }
      } else {
        ast.repairAccum = 0;
      }
    }

    // Daily economy, population & morale update (scaled cleanly for 2s/day classic calendar)
    if (daysElapsed > 0) {
      const foodOk = ast.foodProduced >= ast.population;
      const powerOk = ast.powerProduced >= ast.powerConsumed;
      const targetMorale =
        (foodOk ? 45 : 15) +
        (powerOk ? 35 : 10) +
        (ast.shieldMax > 0 ? 10 : 0) +
        (ast.buildings.some((b) => b.type === 'hydro_farm' && b.buildProgress >= 1) ? 10 : 0);

      ast.morale = Math.max(
        10,
        Math.min(100, ast.morale + Math.sign(targetMorale - ast.morale) * Math.min(Math.abs(targetMorale - ast.morale), 1.0 * daysElapsed))
      );

      if (foodOk && ast.population < ast.maxPopulation) {
        const growth = (0.22 + ast.morale / 360) * daysElapsed;
        ast.population = Math.min(ast.maxPopulation, Number((ast.population + growth).toFixed(1)));
      } else if (!foodOk && ast.population > 12) {
        ast.population = Math.max(12, Number((ast.population - 0.35 * daysElapsed).toFixed(1)));
      }

      // Tax revenue minus building upkeep
      const moraleFactor = 0.5 + ast.morale / 120;
      const tax = ast.population * 0.22 * moraleFactor;
      let upkeep = 0;
      for (const b of ast.buildings) {
        if (b.buildProgress >= 1) upkeep += BUILDINGS[b.type].upkeepCredits;
      }
      faction.credits = Math.max(0, Number((faction.credits + (tax - upkeep) * daysElapsed).toFixed(2)));
    }
  }

  // Daily advisor upkeep & trade pact dividends for player
  if (daysElapsed > 0) {
    let netBonus = 0;
    for (const adv of state.market.hiredAdvisors) {
      netBonus -= ADVISORS[adv].upkeepPerDay;
    }
    for (const fid of AI_FACTION_IDS) {
      const f = state.factions[fid];
      if (!f.alive) continue;
      if (f.treatyWithPlayer === 'trade') netBonus += 6;
      if (f.treatyWithPlayer === 'alliance') netBonus += 10;
      if (f.treatyCooldownDays > 0) {
        f.treatyCooldownDays = Math.max(0, f.treatyCooldownDays - daysElapsed);
      }
      if (f.giftCooldownDays > 0) {
        f.giftCooldownDays = Math.max(0, f.giftCooldownDays - daysElapsed);
      }
      if (f.proposalCooldownDays > 0) {
        f.proposalCooldownDays = Math.max(0, f.proposalCooldownDays - daysElapsed);
      }
    }
    state.factions.player.credits = Math.max(
      0,
      Number((state.factions.player.credits + netBonus * daysElapsed).toFixed(2))
    );
  }
}

function updatePendingProposals(state: GameState, dt: number, sounds: SoundCue[]): void {
  if (!Array.isArray(state.pendingProposals) || state.pendingProposals.length === 0) return;
  for (let i = state.pendingProposals.length - 1; i >= 0; i--) {
    const prop = state.pendingProposals[i];
    prop.remainingSeconds = Math.max(0, prop.remainingSeconds - dt);
    if (prop.remainingSeconds <= 0) {
      state.pendingProposals.splice(i, 1);
      const outcome = resolvePendingProposal(state, prop);
      sounds.push(outcome.sound);
    }
  }
}

function updateMarket(state: GameState, dt: number, sounds: SoundCue[]): void {
  const m = state.market;
  const relays = countFactionBuildings(state, 'player', 'trade_beacon');
  const brokerSpeed = hasAdvisor(state, 'broker') ? 1.15 : 1.0;
  const convoySpeed = (1 + Math.min(0.45, relays * 0.15)) * brokerSpeed;

  if (m.convoyDockedTimer > 0) {
    m.convoyDockedTimer = Math.max(0, m.convoyDockedTimer - dt);
    if (m.convoyDockedTimer === 0) {
      m.convoyTimer = m.convoyCycleDuration;
      // Rotate market prices when convoy departs
      for (const ore of ORE_LIST) {
        const def = ORES[ore];
        const delta = Math.round((Math.random() - 0.48) * (def.maxPrice - def.minPrice) * 0.35);
        const nextPrice = Math.max(def.minPrice, Math.min(def.maxPrice, m.prices[ore] + delta));
        m.trends[ore] = nextPrice > m.prices[ore] ? 1 : nextPrice < m.prices[ore] ? -1 : 0;
        m.prices[ore] = nextPrice;
      }
    }
  } else {
    m.convoyTimer = Math.max(0, m.convoyTimer - dt * convoySpeed);
    if (m.convoyTimer === 0) {
      m.convoyDockedTimer = m.convoyDockedDuration;
      sounds.push('convoy');
      pushAlert(
        state,
        'info',
        'TetraCorp Ore Freighter Docked',
        `Ore exchange is open for ${Math.round(m.convoyDockedDuration)}s (${Math.round(m.convoyDockedDuration / SECONDS_PER_DAY)} game days) before departure.`,
        { autoPauseKind: 'convoy' }
      );
    }
  }
}

function updateMissiles(state: GameState, dt: number, sounds: SoundCue[]): void {
  for (let i = state.missiles.length - 1; i >= 0; i--) {
    const m = state.missiles[i];
    const target = state.asteroids.find((a) => a.id === m.targetAsteroidId);
    if (!target) {
      state.missiles.splice(i, 1);
      continue;
    }

    const dx = target.x - m.x;
    const dy = target.y - m.y;
    const dist = Math.hypot(dx, dy);

    // Homing update toward drifting target asteroid (no interception in deep space — classic surface defense!)
    if (dist > 1) {
      m.vx = (dx / dist) * m.speed;
      m.vy = (dy / dist) * m.speed;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
    }

    // Enter terminal atmospheric/surface descent above the Colony Surface!
    if (dist <= target.radius + 6) {
      enterSurfaceDescent(state, m, target, sounds);
      state.missiles.splice(i, 1);
    }
  }
}

function enterSurfaceDescent(
  state: GameState,
  m: MissileInFlight,
  target: Asteroid,
  sounds: SoundCue[]
): void {
  // Pick a live surface target tile (prefer non-hub structures first, else Command Hub, else center)
  const nonHub = target.buildings.filter((b) => b.type !== 'command_hub');
  const pool = nonHub.length > 0 ? nonHub : target.buildings;
  const center = (target.gridSize - 1) / 2;
  const pickBld = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
  const targetX = pickBld ? pickBld.x : center;
  const targetY = pickBld ? pickBld.y : center;

  // Approach from high orbital slant angle matching incoming sector vector
  const ang = Math.atan2(m.vy, m.vx);
  const offsetR = 2.6 + (state.surfaceMissiles.length % 3) * 0.65;
  const startX = targetX - Math.cos(ang) * offsetR;
  const startY = targetY - Math.sin(ang) * offsetR;
  const startZ = 178 + (state.surfaceMissiles.length % 4) * 14;
  const descentSpeed =
    m.warhead === 'nuclear' ? 28 : m.warhead === 'cluster' ? 30 : m.warhead === 'emp' ? 32 : 34;

  const alreadyDescendingHere = state.surfaceMissiles.some((sm) => sm.asteroidId === target.id);

  state.surfaceMissiles.push({
    id: m.id,
    owner: m.owner,
    warhead: m.warhead,
    asteroidId: target.id,
    x: startX,
    y: startY,
    z: startZ,
    startX,
    startY,
    startZ,
    targetX,
    targetY,
    descentSpeed,
    hp: m.hp,
    maxHp: Math.max(1, WARHEADS[m.warhead].hp),
  });

  if (m.owner === 'player') {
    target.intelTimer = Math.max(target.intelTimer, 45);
  }

  if (target.owner === 'player' && !alreadyDescendingHere) {
    sounds.push('alert');
    pushAlert(
      state,
      'danger',
      `WARHEADS DESCENDING ON ${target.name.toUpperCase()}!`,
      `Incoming ${WARHEADS[m.warhead].name} entered surface airspace! Open Colony Surface to watch Point-Defense Lasers engage.`,
      { asteroidId: target.id }
    );
  }
}

function updateSurfaceMissiles(state: GameState, dt: number, sounds: SoundCue[]): void {
  // 1. Age & prune surface Point-Defense intercept beams
  for (let i = state.surfaceBeams.length - 1; i >= 0; i--) {
    state.surfaceBeams[i].age += dt;
    if (state.surfaceBeams[i].age >= state.surfaceBeams[i].duration) {
      state.surfaceBeams.splice(i, 1);
    }
  }

  // 2. Advance departing orbital ships flying off-screen when dispatched
  for (let i = state.departingShips.length - 1; i >= 0; i--) {
    const dep = state.departingShips[i];
    dep.age += dt;
    const accel = 1 + dep.age * 1.4;
    dep.x += dep.vx * accel * dt;
    dep.y += dep.vy * accel * dt;
    dep.z += dep.vz * dt;
    if (dep.age >= dep.duration) {
      state.departingShips.splice(i, 1);
    }
  }

  if (state.surfaceMissiles.length === 0) return;

  // 3. Descend all incoming surface missiles along their angled approach paths
  for (let i = state.surfaceMissiles.length - 1; i >= 0; i--) {
    const sm = state.surfaceMissiles[i];
    const target = state.asteroids.find((a) => a.id === sm.asteroidId);
    if (!target) {
      state.surfaceMissiles.splice(i, 1);
      continue;
    }

    sm.z = Math.max(12, sm.z - sm.descentSpeed * dt);
    const totalDrop = Math.max(1, sm.startZ - 12);
    const frac = Math.min(1, Math.max(0, (sm.startZ - sm.z) / totalDrop));
    sm.x = sm.startX + (sm.targetX - sm.startX) * frac;
    sm.y = sm.startY + (sm.targetY - sm.startY) * frac;

    if (sm.owner === 'player') {
      target.intelTimer = Math.max(target.intelTimer, 30);
    }
  }

  // 4. Operational Surface Point-Defense Lasers fire upward at falling enemy missiles!
  const asteroidIds = new Set(state.surfaceMissiles.map((m) => m.asteroidId));
  for (const astId of asteroidIds) {
    const target = state.asteroids.find((a) => a.id === astId);
    if (!target || !target.owner || target.empStormTimer > 0) continue;

    const tacticianBonus = target.owner === 'player' && hasAdvisor(state, 'tactician') ? 1.25 : 1.0;
    const powerRatio =
      target.powerConsumed <= 0
        ? 1
        : target.powerProduced >= target.powerConsumed
          ? 1
          : Math.max(0.35, target.powerProduced / target.powerConsumed);
    const lasers = target.buildings.filter(
      (b) =>
        b.type === 'defense_laser' &&
        b.buildProgress >= 1 &&
        b.enabled &&
        b.cooldown <= 0 &&
        b.empDisabledTimer <= 0
    );

    for (const laser of lasers) {
      // Lock onto the lowest-altitude hostile descending missile inside visible airspace
      const candidates = state.surfaceMissiles
        .filter((m) => m.asteroidId === astId && m.owner !== target.owner && m.hp > 0 && m.z > 15 && m.z <= 145)
        .sort((a, b) => a.z - b.z);
      if (candidates.length === 0) break;

      const victim = candidates[0];
      laser.cooldown = 2.6 / (tacticianBonus * powerRatio);
      victim.hp -= 1;

      state.surfaceBeams.push({
        asteroidId: astId,
        fromX: laser.x,
        fromY: laser.y,
        fromZ: 18,
        toX: victim.x,
        toY: victim.y,
        toZ: victim.z,
        color: '#ff5252',
        age: 0,
        duration: 0.36,
      });
      sounds.push('laser');

      if (victim.hp <= 0) {
        addEffect(state, {
          kind: 'explosion',
          scope: 'colony',
          asteroidId: astId,
          x: victim.x,
          y: victim.y,
          z: victim.z,
          color: '#f0a830',
          radius: 1.25,
          duration: 0.55,
        });
        sounds.push('explosion');
        if (target.owner === 'player') {
          state.stats.missilesIntercepted += 1;
        }
      }
    }
  }

  // 5. Remove intercepted missiles and detonate any missiles reaching surface altitude (z <= 14)
  for (let i = state.surfaceMissiles.length - 1; i >= 0; i--) {
    const sm = state.surfaceMissiles[i];
    if (sm.hp <= 0) {
      state.surfaceMissiles.splice(i, 1);
      continue;
    }
    if (sm.z <= 14) {
      const target = state.asteroids.find((a) => a.id === sm.asteroidId);
      if (target) {
        resolveSurfaceMissileImpact(state, sm, target, sounds);
      }
      state.surfaceMissiles.splice(i, 1);
    }
  }
}

function resolveSurfaceMissileImpact(
  state: GameState,
  m: SurfaceMissileEntity,
  target: Asteroid,
  sounds: SoundCue[]
): void {
  const def = WARHEADS[m.warhead];
  addEffect(state, {
    kind: m.warhead === 'nuclear' ? 'nuke' : m.warhead === 'emp' ? 'emp' : 'explosion',
    scope: 'sector',
    x: target.x,
    y: target.y,
    color: def.color,
    radius: m.warhead === 'nuclear' ? target.radius * 2.5 : target.radius * 1.4,
    duration: m.warhead === 'nuclear' ? 1.15 : 0.65,
  });

  addEffect(state, {
    kind: m.warhead === 'nuclear' ? 'nuke' : m.warhead === 'emp' ? 'emp' : 'explosion',
    scope: 'colony',
    asteroidId: target.id,
    x: m.targetX,
    y: m.targetY,
    z: 14,
    color: def.color,
    radius: m.warhead === 'nuclear' ? 2.4 : 1.5,
    duration: m.warhead === 'nuclear' ? 1.0 : 0.7,
  });

  sounds.push(m.warhead === 'nuclear' ? 'nuke' : m.warhead === 'emp' ? 'emp' : 'explosion');

  applyColonyDamage(
    state,
    target,
    def.damage,
    def.empSeconds,
    def.craterCount,
    m.owner,
    sounds,
    { x: m.targetX, y: m.targetY }
  );
}

function applyColonyDamage(
  state: GameState,
  target: Asteroid,
  rawDamage: number,
  empSeconds: number,
  craterCount: number,
  attacker: FactionId,
  sounds: SoundCue[],
  preferredTile?: { x: number; y: number }
): void {
  if (!target.owner) return;

  if (empSeconds > 0) {
    target.empStormTimer = Math.max(target.empStormTimer, empSeconds);
    if (target.shieldCurrent > 0) {
      target.shieldHitFlash = 1.0;
    }
    target.shieldCurrent = Math.max(0, target.shieldCurrent - rawDamage * 2.5);
  }

  let remaining = rawDamage;
  if (target.shieldCurrent > 0 && remaining > 0) {
    const absorbed = Math.min(target.shieldCurrent, remaining);
    target.shieldCurrent = Math.max(0, Math.round(target.shieldCurrent - absorbed));
    target.shieldHitFlash = 1.0;
    remaining -= absorbed;
  }

  if (remaining > 0 && target.buildings.length > 0) {
    // Prefer hitting the targeted building if present, then non-hub buildings, else Command Hub
    const hits = craterCount > 0 ? 2 : 1;
    for (let h = 0; h < hits && remaining > 0 && target.buildings.length > 0; h++) {
      const preferred =
        h === 0 && preferredTile
          ? target.buildings.find((b) => b.x === Math.round(preferredTile.x) && b.y === Math.round(preferredTile.y))
          : undefined;
      const nonHub = target.buildings.filter((b) => b.type !== 'command_hub');
      const pool = nonHub.length > 0 ? nonHub : target.buildings;
      const victim = preferred ?? pool[Math.floor(Math.random() * pool.length)];
      const dmgShare = h === 0 ? remaining * (hits > 1 ? 0.65 : 1) : remaining;
      victim.hp -= Math.round(dmgShare);
      remaining = Math.max(0, remaining - dmgShare);

      addEffect(state, {
        kind: empSeconds > 0 ? 'emp' : 'explosion',
        scope: 'colony',
        asteroidId: target.id,
        x: victim.x,
        y: victim.y,
        color: empSeconds > 0 ? '#38d6f0' : '#ff6b3d',
        radius: 1.5,
        duration: 0.7,
      });

      if (victim.hp <= 0) {
        const idx = target.buildings.findIndex((b) => b.id === victim.id);
        if (idx !== -1) target.buildings.splice(idx, 1);
        const tile = target.tiles[victim.y * target.gridSize + victim.x];
        if (tile) {
          tile.buildingId = null;
          if (craterCount > 0 && victim.type !== 'command_hub') {
            tile.terrain = 'crater';
          }
        }
        if (victim.type === 'command_hub') {
          // Colony wiped out!
          const lostOwner = target.owner;
          target.owner = null;
          target.buildings = [];
          for (const t of target.tiles) t.buildingId = null;
          target.population = 0;
          target.thrusterTarget = null;
          target.shipQueue = [];
          target.missileQueue = [];
          recomputeColonyStats(target);

          pushAlert(
            state,
            lostOwner === 'player' ? 'danger' : 'success',
            `${target.name} Colony Destroyed!`,
            `${state.factions[attacker].name} annihilated the Command Hub on ${target.name}.`,
            {
              asteroidId: target.id,
              autoPauseKind: lostOwner === 'player' ? 'danger' : undefined,
            }
          );
          sounds.push('nuke');
          checkFactionEliminated(state, lostOwner);
          return;
        }
      }
    }
  }

  // Additional craters on empty tiles for nuclear blasts
  if (craterCount > 0) {
    const emptyRock = target.tiles.filter((t) => t.terrain === 'rock' && !t.buildingId);
    for (let c = 0; c < Math.min(craterCount, emptyRock.length); c++) {
      const pick = emptyRock.splice(Math.floor(Math.random() * emptyRock.length), 1)[0];
      pick.terrain = 'crater';
    }
  }

  target.morale = Math.max(10, target.morale - Math.min(18, Math.round(rawDamage / 20)));
  recomputeColonyStats(target);
}

function updateFleets(state: GameState, dt: number, sounds: SoundCue[]): void {
  for (let i = state.fleets.length - 1; i >= 0; i--) {
    const f = state.fleets[i];
    const target = state.asteroids.find((a) => a.id === f.targetAsteroidId);
    if (!target) {
      state.fleets.splice(i, 1);
      continue;
    }

    const dx = target.x - f.x;
    const dy = target.y - f.y;
    const dist = Math.hypot(dx, dy);

    if (dist > 1) {
      f.x += (dx / dist) * f.speed * dt;
      f.y += (dy / dist) * f.speed * dt;
    }

    if (dist <= target.radius + 8) {
      resolveFleetArrival(state, f, target, sounds);
      state.fleets.splice(i, 1);
    }
  }
}

function resolveFleetArrival(
  state: GameState,
  fleet: FleetInFlight,
  target: Asteroid,
  sounds: SoundCue[]
): void {
  // 1. Scout mission
  if (fleet.mission === 'scout') {
    if (fleet.owner === 'player') {
      target.scannedByPlayer = true;
      target.intelTimer = Math.max(target.intelTimer, 240);
      addEffect(state, {
        kind: 'scan',
        scope: 'sector',
        x: target.x,
        y: target.y,
        color: '#38d6d6',
        radius: target.radius * 2.4,
        duration: 0.9,
      });
      sounds.push('scan');
      pushAlert(
        state,
        'info',
        `Recon Complete: ${target.name}`,
        target.owner
          ? `Intel acquired on ${state.factions[target.owner].name} outpost (${target.buildings.length} structures).`
          : `Ore composition mapped. Ready for colonization.`,
        { asteroidId: target.id }
      );
      // Return scout to nearest player colony if possible
      const home = state.asteroids.find((a) => a.id === fleet.fromAsteroidId && a.owner === 'player')
        ?? getFactionColonies(state, 'player')[0];
      if (home) {
        home.stationedShips.scout += fleet.ships.scout;
      }
    }
    return;
  }

  // 2. Reinforce friendly colony (joins active orbital battle live if colony is under attack!)
  if (fleet.mission === 'reinforce' && target.owner === fleet.owner) {
    const ongoing = state.battles.find((b) => b.asteroidId === target.id && b.defenderFaction === fleet.owner);
    if (ongoing) {
      const combatShips: Record<ShipClass, number> = {
        scout: fleet.ships.scout,
        colony_ship: 0,
        interceptor: fleet.ships.interceptor,
        frigate: fleet.ships.frigate,
      };
      target.stationedShips.colony_ship += fleet.ships.colony_ship;
      spawnBattleShips(state, ongoing, target, fleet.owner, combatShips, false);
      if (fleet.owner === 'player') {
        sounds.push('complete');
        pushAlert(
          state,
          'success',
          `Reinforcements Joined Battle: ${target.name}`,
          'Friendly strike wing entered orbit above the colony surface!',
          { asteroidId: target.id }
        );
      }
      return;
    }

    for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
      target.stationedShips[cls] += fleet.ships[cls];
    }
    if (fleet.owner === 'player') {
      sounds.push('complete');
      pushAlert(state, 'info', `Fleet Docked at ${target.name}`, 'Reinforcements added to colony hangar.', {
        asteroidId: target.id,
      });
    }
    return;
  }

  // 3. Colonize neutral asteroid
  if (fleet.mission === 'colonize') {
    if (target.owner === null && fleet.ships.colony_ship > 0) {
      target.owner = fleet.owner;
      target.population = 32;
      target.morale = 76;
      if (fleet.owner === 'player') {
        target.scannedByPlayer = true;
        target.intelTimer = 99999;
        state.stats.asteroidsColonized += 1;
      }
      placeInitialBuilding(target, 'command_hub', allocId(state, 'bld'));
      placeInitialBuilding(target, 'solar_array', allocId(state, 'bld'));
      placeInitialBuilding(target, 'ore_mine', allocId(state, 'bld'), true);
      recomputeColonyStats(target);
      target.shieldCurrent = target.shieldMax;

      // Remaining escort ships dock at the new colony
      target.stationedShips.scout += fleet.ships.scout;
      target.stationedShips.colony_ship += Math.max(0, fleet.ships.colony_ship - 1);
      target.stationedShips.interceptor += fleet.ships.interceptor;
      target.stationedShips.frigate += fleet.ships.frigate;

      if (fleet.owner === 'player') {
        sounds.push('complete');
        pushAlert(
          state,
          'success',
          `Colony Established: ${target.name}`,
          'Command Hub, Solar Array, and Ore Mine deployed!',
          { asteroidId: target.id }
        );
      }
      return;
    } else if (fleet.owner === 'player') {
      // Bounce back to origin if already claimed
      const home = getFactionColonies(state, 'player')[0];
      if (home) {
        for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
          home.stationedShips[cls] += fleet.ships[cls];
        }
      }
      pushAlert(
        state,
        'warning',
        `Colonization Aborted: ${target.name}`,
        'Asteroid was claimed before your transport arrived. Ships returned to base.',
        { asteroidId: target.id }
      );
      return;
    }
  }

  // 4. Attack / Raid enemy asteroid -> Start or join real-time orbital battle over Colony Surface!
  if (target.owner === null) {
    const home = getFactionColonies(state, fleet.owner)[0];
    if (home) {
      for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
        home.stationedShips[cls] += fleet.ships[cls];
      }
    }
    return;
  }

  if (target.owner === fleet.owner) {
    for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
      target.stationedShips[cls] += fleet.ships[cls];
    }
    return;
  }

  startOrJoinBattle(state, target, fleet, sounds);
}

function spawnBattleShips(
  state: GameState,
  battle: ActiveBattle,
  target: Asteroid,
  owner: FactionId,
  ships: Record<ShipClass, number>,
  isAttacker: boolean
): void {
  const center = (target.gridSize - 1) / 2;
  const ringR = isAttacker ? target.gridSize * 0.56 : target.gridSize * 0.24;
  let spawnedIdx = battle.ships.length;

  for (const cls of ['frigate', 'interceptor', 'scout', 'colony_ship'] as ShipClass[]) {
    const count = ships[cls] ?? 0;
    for (let i = 0; i < count; i++) {
      const theta = ((spawnedIdx * 2.39996) + (isAttacker ? 0.3 : 0.5)) % (Math.PI * 2);
      const x = center + Math.cos(theta) * ringR;
      const y = center + Math.sin(theta) * ringR;
      const def = SHIPS[cls];
      battle.ships.push({
        id: allocId(state, 'bsh'),
        owner,
        shipClass: cls,
        x,
        y,
        z: isAttacker ? 114 : 92,
        targetZ: 54,
        vx: -Math.sin(theta) * 0.8,
        vy: Math.cos(theta) * 0.8,
        angle: theta + Math.PI / 2,
        hp: def.hp,
        maxHp: def.hp,
        fireCooldown: 0.5 + ((spawnedIdx * 37) % 10) * 0.14,
        orbitSeed: (spawnedIdx % 2 === 0 ? 1 : -1) * (0.7 + ((spawnedIdx * 19) % 7) * 0.12),
      });
      spawnedIdx++;
    }
  }
}

function startOrJoinBattle(
  state: GameState,
  target: Asteroid,
  fleet: FleetInFlight,
  sounds: SoundCue[]
): void {
  const defenderId = target.owner!;
  let battle = state.battles.find((b) => b.asteroidId === target.id);

  if (battle && battle.attackerFaction === fleet.owner) {
    // Reinforce ongoing assault wave
    spawnBattleShips(state, battle, target, fleet.owner, fleet.ships, true);
    if (fleet.owner === 'player') {
      target.intelTimer = Math.max(target.intelTimer, 120);
    }
    return;
  }

  if (!battle) {
    battle = {
      id: allocId(state, 'btl'),
      asteroidId: target.id,
      attackerFaction: fleet.owner,
      defenderFaction: defenderId,
      ships: [],
      beams: [],
      startedDay: state.stardateDay,
      elapsedSeconds: 0,
      shieldHitFlash: 0,
    };
    state.battles.push(battle);

    // Scramble defending garrison into orbit over the colony surface
    const garrison: Record<ShipClass, number> = {
      scout: target.stationedShips.scout,
      colony_ship: 0,
      interceptor: target.stationedShips.interceptor,
      frigate: target.stationedShips.frigate,
    };
    target.stationedShips.scout = 0;
    target.stationedShips.interceptor = 0;
    target.stationedShips.frigate = 0;
    spawnBattleShips(state, battle, target, defenderId, garrison, false);
  }

  spawnBattleShips(state, battle, target, fleet.owner, fleet.ships, true);

  if (fleet.owner === 'player') {
    target.scannedByPlayer = true;
    target.intelTimer = Math.max(target.intelTimer, 140);
  }

  sounds.push('alert');
  if (fleet.owner === 'player' || defenderId === 'player') {
    pushAlert(
      state,
      defenderId === 'player' ? 'danger' : 'warning',
      `Orbital Battle Over ${target.name}!`,
      defenderId === 'player'
        ? `${state.factions[fleet.owner].name} ships entered orbit above ${target.name}! Open Colony View to watch live or scramble reinforcements.`
        : `Your strike wing engaged ${state.factions[defenderId].name} defenses over ${target.name}. Open Colony View to watch live!`,
      {
        asteroidId: target.id,
        autoPauseKind: defenderId === 'player' ? 'danger' : undefined,
      }
    );
  }
}

function returnBattleShipsToFaction(
  state: GameState,
  ships: BattleShipEntity[],
  owner: FactionId,
  preferredAst?: Asteroid
): void {
  const dock =
    preferredAst && preferredAst.owner === owner
      ? preferredAst
      : getFactionColonies(state, owner)[0];
  if (!dock) return;
  for (const s of ships) {
    if (s.owner === owner && s.hp > 0) {
      dock.stationedShips[s.shipClass] += 1;
    }
  }
}

function updateBattles(state: GameState, dt: number, sounds: SoundCue[]): void {
  if (!state.battles || state.battles.length === 0) return;

  for (let bi = state.battles.length - 1; bi >= 0; bi--) {
    const battle = state.battles[bi];
    const target = state.asteroids.find((a) => a.id === battle.asteroidId);
    if (!target || target.owner === null) {
      // Colony destroyed mid-battle (e.g. by nuclear missile): return survivors
      returnBattleShipsToFaction(state, battle.ships, battle.attackerFaction);
      returnBattleShipsToFaction(state, battle.ships, battle.defenderFaction);
      state.battles.splice(bi, 1);
      continue;
    }

    battle.elapsedSeconds += dt;
    battle.shieldHitFlash = Math.max(0, battle.shieldHitFlash - dt * 2.4);

    // Keep player intel open while player ships are fighting over an enemy asteroid
    if (battle.attackerFaction === 'player') {
      target.intelTimer = Math.max(target.intelTimer, 40);
    }

    // Age & prune visual laser/plasma beams
    for (let i = battle.beams.length - 1; i >= 0; i--) {
      battle.beams[i].age += dt;
      if (battle.beams[i].age >= battle.beams[i].duration) {
        battle.beams.splice(i, 1);
      }
    }

    const attackers = battle.ships.filter((s) => s.owner === battle.attackerFaction && s.hp > 0);
    const defenders = battle.ships.filter((s) => s.owner === battle.defenderFaction && s.hp > 0);
    const attackerTactician =
      battle.attackerFaction === 'player' && hasAdvisor(state, 'tactician') ? 1.25 : 1.0;
    const defenderTactician =
      battle.defenderFaction === 'player' && hasAdvisor(state, 'tactician') ? 1.25 : 1.0;

    const center = (target.gridSize - 1) / 2;
    let playedLaserSound = false;

    // 1. Move ships in smooth orbital dogfight arcs over the isometric colony surface
    for (const ship of battle.ships) {
      if (ship.hp <= 0) continue;
      const isAtk = ship.owner === battle.attackerFaction;
      const foes = isAtk ? defenders : attackers;

      let goalX = center;
      let goalY = center;
      let orbitRadius = isAtk ? 2.1 : 1.4;

      if (foes.length > 0) {
        // Pick nearest enemy ship to dogfight
        let nearest = foes[0];
        let bestD = Infinity;
        for (const f of foes) {
          const d = Math.hypot(f.x - ship.x, f.y - ship.y);
          if (d < bestD) {
            bestD = d;
            nearest = f;
          }
        }
        goalX = nearest.x;
        goalY = nearest.y;
        orbitRadius = 1.35;
      } else if (isAtk && target.buildings.length > 0) {
        const laser = target.buildings.find((b) => b.type === 'defense_laser' && b.buildProgress >= 1);
        const hub = target.buildings.find((b) => b.type === 'command_hub');
        const bldTarget = laser ?? target.buildings.find((b) => b.type === 'shield_gen') ?? hub ?? target.buildings[0];
        goalX = bldTarget.x;
        goalY = bldTarget.y;
        orbitRadius = 1.6;
      }

      const dx = goalX - ship.x;
      const dy = goalY - ship.y;
      const dist = Math.max(0.05, Math.hypot(dx, dy));
      const nx = dx / dist;
      const ny = dy / dist;
      // Tangent orbital vector so ships swoop around targets rather than stacking
      const dir = ship.orbitSeed >= 0 ? 1 : -1;
      const tx = -ny * dir;
      const ty = nx * dir;
      const radialPull = dist > orbitRadius ? 0.68 : dist < orbitRadius * 0.6 ? -0.55 : 0.08;

      const shipSpeed =
        ship.shipClass === 'scout'
          ? 2.1
          : ship.shipClass === 'interceptor'
            ? 1.75
            : ship.shipClass === 'frigate'
              ? 1.05
              : 0.95;

      const desiredVx = (nx * radialPull + tx * 0.85) * shipSpeed;
      const desiredVy = (ny * radialPull + ty * 0.85) * shipSpeed;
      const steer = Math.min(1, dt * 2.8);
      ship.vx += (desiredVx - ship.vx) * steer;
      ship.vy += (desiredVy - ship.vy) * steer;
      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;

      // Smoothly descend from high orbital station-keeping (z=92/114) down to combat altitude (z=54)
      const curZ = ship.z ?? 54;
      const goalZ = ship.targetZ ?? 54;
      ship.z = curZ + (goalZ - curZ) * Math.min(1, dt * 1.65);

      // Keep ships neatly within visible orbit around the asteroid grid
      const boundMin = -1.2;
      const boundMax = target.gridSize + 0.2;
      ship.x = Math.max(boundMin, Math.min(boundMax, ship.x));
      ship.y = Math.max(boundMin, Math.min(boundMax, ship.y));
      ship.angle = Math.atan2(ship.vy, ship.vx);

      // 2. Ship weapons fire
      ship.fireCooldown = Math.max(0, ship.fireCooldown - dt);
      if (ship.fireCooldown > 0) continue;

      const baseFireDelay =
        ship.shipClass === 'frigate' ? 2.7 : ship.shipClass === 'interceptor' ? 2.1 : 2.6;
      const baseDmg =
        ship.shipClass === 'frigate'
          ? 30
          : ship.shipClass === 'interceptor'
            ? 13
            : ship.shipClass === 'colony_ship'
              ? 5
              : 6;
      const dmg = Math.round(baseDmg * (isAtk ? attackerTactician : defenderTactician));
      const beamColor = state.factions[ship.owner].accent || state.factions[ship.owner].color;

      if (foes.length > 0) {
        // Dogfight nearest enemy ship
        let victim = foes[0];
        let bestD = Infinity;
        for (const f of foes) {
          if (f.hp <= 0) continue;
          const d = Math.hypot(f.x - ship.x, f.y - ship.y);
          if (d < bestD) {
            bestD = d;
            victim = f;
          }
        }
        if (victim && victim.hp > 0) {
          ship.fireCooldown = baseFireDelay;
          victim.hp -= dmg;
          battle.beams.push({
            fromX: ship.x,
            fromY: ship.y,
            fromZ: ship.z ?? 54,
            toX: victim.x,
            toY: victim.y,
            toZ: victim.z ?? 54,
            color: beamColor,
            age: 0,
            duration: 0.34,
          });
          if (!playedLaserSound) {
            sounds.push('laser');
            playedLaserSound = true;
          }
          if (victim.hp <= 0) {
            addEffect(state, {
              kind: 'explosion',
              scope: 'colony',
              asteroidId: target.id,
              x: victim.x,
              y: victim.y,
              z: victim.z ?? 54,
              color: '#ff8a3d',
              radius: victim.shipClass === 'frigate' ? 1.8 : 1.15,
              duration: 0.65,
            });
            sounds.push('explosion');
          }
        }
      } else if (isAtk && target.buildings.length > 0) {
        // Air-to-ground strafing run against lasers -> shield gen -> command hub
        const targetBld =
          target.buildings.find((b) => b.type === 'defense_laser' && b.buildProgress >= 1) ??
          target.buildings.find((b) => b.type === 'shield_gen' && b.buildProgress >= 1) ??
          target.buildings.find((b) => b.type === 'command_hub') ??
          target.buildings[0];

        if (targetBld) {
          ship.fireCooldown = baseFireDelay;
          battle.beams.push({
            fromX: ship.x,
            fromY: ship.y,
            fromZ: ship.z ?? 54,
            toX: targetBld.x,
            toY: targetBld.y,
            toZ: 14,
            color: beamColor,
            age: 0,
            duration: 0.36,
          });
          if (!playedLaserSound) {
            sounds.push('laser');
            playedLaserSound = true;
          }

          let remainingDmg = dmg;
          if (target.shieldCurrent > 0) {
            const absorbed = Math.min(target.shieldCurrent, remainingDmg);
            target.shieldCurrent = Math.max(0, Math.round(target.shieldCurrent - absorbed));
            remainingDmg = Math.max(0, Math.round(remainingDmg - absorbed));
            battle.shieldHitFlash = 1.0;
          }
          if (remainingDmg > 0) {
            // Avoid outright vaporizing Command Hub during fleet boarding — capture happens below 62% HP!
            if (targetBld.type === 'command_hub') {
              targetBld.hp = Math.max(Math.round(targetBld.maxHp * 0.4), targetBld.hp - remainingDmg);
            } else {
              targetBld.hp -= remainingDmg;
              if (targetBld.hp <= 0) {
                const bIdx = target.buildings.findIndex((b) => b.id === targetBld.id);
                if (bIdx !== -1) target.buildings.splice(bIdx, 1);
                const tile = target.tiles[targetBld.y * target.gridSize + targetBld.x];
                if (tile) tile.buildingId = null;
                addEffect(state, {
                  kind: 'explosion',
                  scope: 'colony',
                  asteroidId: target.id,
                  x: targetBld.x,
                  y: targetBld.y,
                  z: 14,
                  color: '#ff6b3d',
                  radius: 1.4,
                  duration: 0.7,
                });
                sounds.push('explosion');
                recomputeColonyStats(target);
              }
            }
          }
        }
      }
    }

    // 3. Surface Point-Defense Lasers fire upward at orbiting attackers!
    if (attackers.length > 0 && target.empStormTimer <= 0) {
      const powerRatio =
        target.powerConsumed <= 0
          ? 1
          : target.powerProduced >= target.powerConsumed
            ? 1
            : Math.max(0.25, target.powerProduced / target.powerConsumed);
      const activeLasers = target.buildings.filter(
        (b) =>
          b.type === 'defense_laser' &&
          b.buildProgress >= 1 &&
          b.enabled &&
          b.cooldown <= 0 &&
          b.empDisabledTimer <= 0
      );
      for (const laser of activeLasers) {
        const liveAtk = battle.ships.filter((s) => s.owner === battle.attackerFaction && s.hp > 0);
        if (liveAtk.length === 0) break;
        let victim = liveAtk[0];
        let bestD = Infinity;
        for (const a of liveAtk) {
          const d = Math.hypot(a.x - laser.x, a.y - laser.y);
          if (d < bestD) {
            bestD = d;
            victim = a;
          }
        }
        laser.cooldown = 3.2 / (defenderTactician * Math.max(0.4, powerRatio));
        victim.hp -= Math.round(22 * defenderTactician);
        battle.beams.push({
          fromX: laser.x,
          fromY: laser.y,
          fromZ: 18,
          toX: victim.x,
          toY: victim.y,
          toZ: victim.z ?? 54,
          color: '#ff5252',
          age: 0,
          duration: 0.34,
        });
        if (!playedLaserSound) {
          sounds.push('laser');
          playedLaserSound = true;
        }
        if (victim.hp <= 0) {
          addEffect(state, {
            kind: 'explosion',
            scope: 'colony',
            asteroidId: target.id,
            x: victim.x,
            y: victim.y,
            z: victim.z ?? 54,
            color: '#f0a830',
            radius: victim.shipClass === 'frigate' ? 1.8 : 1.15,
            duration: 0.65,
          });
          sounds.push('explosion');
        }
      }
    }

    // Prune destroyed ships
    battle.ships = battle.ships.filter((s) => s.hp > 0);

    const remainingAttackers = battle.ships.filter((s) => s.owner === battle.attackerFaction);
    const remainingDefenders = battle.ships.filter((s) => s.owner === battle.defenderFaction);
    const remainingLasers = target.buildings.filter(
      (b) => b.type === 'defense_laser' && b.buildProgress >= 1 && b.enabled
    );
    const hub = target.buildings.find((b) => b.type === 'command_hub');

    // 4. Check Battle End Conditions
    if (remainingAttackers.length === 0) {
      // Defenders held the asteroid!
      returnBattleShipsToFaction(state, remainingDefenders, battle.defenderFaction, target);
      state.battles.splice(bi, 1);

      if (battle.attackerFaction === 'player' || battle.defenderFaction === 'player') {
        sounds.push(battle.defenderFaction === 'player' ? 'complete' : 'alert');
        pushAlert(
          state,
          battle.defenderFaction === 'player' ? 'success' : 'warning',
          `Raid Repelled at ${target.name}`,
          `${state.factions[battle.defenderFaction].name} defenses destroyed the attacking fleet over ${target.name}.`,
          { asteroidId: target.id }
        );
      }
      continue;
    }

    const defensesBroken =
      remainingDefenders.length === 0 &&
      remainingLasers.length === 0 &&
      target.shieldCurrent <= 0 &&
      (!hub || hub.hp <= hub.maxHp * 0.62 || battle.elapsedSeconds >= 18);

    if (defensesBroken) {
      // Attackers overwhelmed defenses & boarded Command Hub — Colony Captured Intact!
      const prevOwner = battle.defenderFaction;
      target.owner = battle.attackerFaction;
      target.shieldCurrent = 0;
      target.morale = 48;
      target.thrusterTarget = null;
      target.shipQueue = [];
      target.missileQueue = [];
      returnBattleShipsToFaction(state, remainingAttackers, battle.attackerFaction, target);

      if (battle.attackerFaction === 'player') {
        target.scannedByPlayer = true;
        target.intelTimer = 99999;
        state.stats.enemyColoniesCaptured += 1;
      }
      recomputeColonyStats(target);
      state.battles.splice(bi, 1);

      addEffect(state, {
        kind: 'explosion',
        scope: 'sector',
        x: target.x,
        y: target.y,
        color: '#ff8a3d',
        radius: target.radius * 1.8,
        duration: 0.9,
      });
      sounds.push(battle.attackerFaction === 'player' ? 'complete' : 'explosion');

      pushAlert(
        state,
        battle.attackerFaction === 'player' ? 'success' : 'danger',
        `${target.name} Captured!`,
        `${state.factions[battle.attackerFaction].name} forces overwhelmed ${state.factions[prevOwner].name} defenses and seized ${target.name}!`,
        {
          asteroidId: target.id,
          autoPauseKind: prevOwner === 'player' ? 'danger' : undefined,
        }
      );
      checkFactionEliminated(state, prevOwner);
    }
  }
}

function checkFactionEliminated(state: GameState, factionId: FactionId): void {
  if (factionId === 'player') return;
  const remaining = getFactionColonies(state, factionId);
  if (remaining.length === 0 && state.factions[factionId].alive) {
    state.factions[factionId].alive = false;
    pushAlert(
      state,
      'success',
      `${state.factions[factionId].name} Eliminated!`,
      'All rival outposts of this faction have been neutralized across the sector.',
      { factionId }
    );
  }
}

function updateAIFactions(
  state: GameState,
  dt: number,
  daysElapsed: number,
  sounds: SoundCue[]
): void {
  if (state.isDemoMode) return;
  const diffAggro = state.difficulty === 'cadet' ? 0.65 : state.difficulty === 'overlord' ? 1.4 : 1.0;

  for (const fid of AI_FACTION_IDS) {
    const f = state.factions[fid];
    if (!f.alive) continue;

    const colonies = getFactionColonies(state, fid);
    if (colonies.length === 0) {
      f.alive = false;
      continue;
    }

    // Periodic ore liquidation for AI so it stays economically active
    if (daysElapsed > 0) {
      for (const ore of ORE_LIST) {
        if (f.oreStock[ore] > 35) {
          const sellAmt = Math.floor(f.oreStock[ore] - 25);
          f.oreStock[ore] -= sellAmt;
          f.credits += Math.round(sellAmt * state.market.prices[ore] * 0.85);
        }
      }
      // Subtle relation drift by personality
      if (f.personality === 'raider' && f.treatyWithPlayer !== 'alliance' && f.treatyWithPlayer !== 'non_aggression') {
        f.relationToPlayer = Math.max(-100, f.relationToPlayer - 0.15 * diffAggro * daysElapsed);
      } else if (f.personality === 'mercantile' && f.treatyWithPlayer !== 'war') {
        f.relationToPlayer = Math.min(100, f.relationToPlayer + 0.08 * daysElapsed);
      }
    }

    f.aiActionTimer -= dt;
    if (f.aiActionTimer > 0) continue;
    f.aiActionTimer = (28 + Math.random() * 18) / diffAggro;

    const primary = colonies[Math.floor(Math.random() * colonies.length)];

    // 1. Unlock a blueprint if rich
    const desiredBps: BlueprintId[] = ['fusion_reactor', 'ore_refinery', 'shield_gen', 'emp_warhead', 'frigate_hull'];
    for (const bp of desiredBps) {
      if (!f.blueprints.includes(bp) && f.credits > BLUEPRINTS[bp].costCredits + 500) {
        f.credits -= BLUEPRINTS[bp].costCredits;
        f.blueprints.push(bp);
        break;
      }
    }

    // 2. Colony infrastructure AI
    aiBuildOnColony(state, primary, fid);

    // 3. Produce ships & missiles
    const wantColonyShip =
      colonies.length < (f.personality === 'hive' ? 5 : 3) &&
      primary.stationedShips.colony_ship === 0 &&
      primary.shipQueue.length === 0;

    if (wantColonyShip) {
      queueShip(state, primary.id, 'colony_ship', fid);
    } else if (primary.shipQueue.length < 2 && f.credits > 420) {
      const cls: ShipClass =
        f.blueprints.includes('frigate_hull') && Math.random() < 0.45 ? 'frigate' : 'interceptor';
      queueShip(state, primary.id, cls, fid);
    }

    if (primary.missileQueue.length < 2 && f.credits > 350) {
      const warhead: WarheadType =
        f.blueprints.includes('emp_warhead') && Math.random() < 0.35
          ? 'emp'
          : f.blueprints.includes('cluster_warhead') && Math.random() < 0.35
            ? 'cluster'
            : 'standard';
      queueMissile(state, primary.id, warhead, fid);
    }

    // 4. Colonize nearby unclaimed rock if colony ship ready
    if (primary.stationedShips.colony_ship > 0) {
      const neutral = state.asteroids
        .filter((a) => a.owner === null)
        .sort((a, b) => Math.hypot(a.x - primary.x, a.y - primary.y) - Math.hypot(b.x - primary.x, b.y - primary.y));
      if (neutral.length > 0) {
        dispatchFleet(
          state,
          primary.id,
          neutral[0].id,
          'colonize',
          { colony_ship: 1, interceptor: Math.min(1, primary.stationedShips.interceptor) },
          fid
        );
      }
    }

    // 5. Diplomatic initiatives & hostilities
    const playerColonies = getFactionColonies(state, 'player');
    if (playerColonies.length === 0) continue;

    if (f.treatyWithPlayer !== 'war' && f.treatyCooldownDays <= 0) {
      if (f.personality === 'mercantile' && f.treatyWithPlayer === 'neutral' && f.relationToPlayer >= 10 && Math.random() < 0.35) {
        f.treatyCooldownDays = 55;
        state.diplomaticInbox.unshift({
          id: allocId(state, 'msg'),
          from: fid,
          day: state.stardateDay,
          kind: 'offer_trade',
          text: `${f.name} proposes a formal Trade Pact. Mutual tariffs drop and credits flow freely.`,
          resolved: false,
        });
        sounds.push('hail');
        pushAlert(state, 'info', `Incoming Hail: ${f.name}`, 'Trade Pact proposal awaiting response in Diplomacy.', {
          factionId: fid,
          autoPauseKind: 'diplomacy',
        });
      } else if (
        (f.personality === 'raider' || (f.personality === 'hive' && f.relationToPlayer < -20)) &&
        f.treatyWithPlayer !== 'alliance' &&
        f.treatyWithPlayer !== 'non_aggression' &&
        state.stardateDay > 12 &&
        Math.random() < 0.28 * diffAggro
      ) {
        f.treatyCooldownDays = 48;
        const amt = 260 + Math.round(state.stardateDay * 3);
        state.diplomaticInbox.unshift({
          id: allocId(state, 'msg'),
          from: fid,
          day: state.stardateDay,
          kind: 'demand_tribute',
          tributeAmount: Math.min(600, amt),
          text: `${f.name} demands ${Math.min(600, amt)} Cr in sector passage fees. Refuse and face missile fire!`,
          resolved: false,
        });
        sounds.push('hail');
        pushAlert(state, 'warning', `Tribute Demand: ${f.name}`, 'Respond in Diplomacy before hostilities erupt.', {
          factionId: fid,
          autoPauseKind: 'diplomacy',
        });
      } else if (f.relationToPlayer <= -50 && Math.random() < 0.35 * diffAggro) {
        f.treatyWithPlayer = 'war';
        state.diplomaticInbox.unshift({
          id: allocId(state, 'msg'),
          from: fid,
          day: state.stardateDay,
          kind: 'war_declared',
          text: `${f.name} has formally declared war on TetraCorp operations in ${state.sectorName}!`,
          resolved: true,
        });
        sounds.push('alert');
        pushAlert(state, 'danger', `${f.name} Declared War!`, 'Prepare colony shields and point-defense lasers!', {
          factionId: fid,
          autoPauseKind: 'danger',
        });
      }
    }

    // 6. Vexari shadow espionage against player
    f.spyCooldown -= dt * 4;
    if (
      f.personality === 'shadow' &&
      f.spyCooldown <= 0 &&
      f.treatyWithPlayer !== 'alliance' &&
      state.stardateDay > 20 &&
      Math.random() < 0.22 * diffAggro
    ) {
      f.spyCooldown = 140;
      const target = playerColonies[Math.floor(Math.random() * playerColonies.length)];
      const hasCounter = target.buildings.some((b) => b.type === 'spy_uplink' && b.buildProgress >= 1 && b.enabled);
      if (hasCounter && Math.random() < 0.55) {
        pushAlert(
          state,
          'success',
          'Enemy Spy Thwarted!',
          `Your Intel Array on ${target.name} neutralized a covert ${f.name} infiltrator.`,
          { asteroidId: target.id, factionId: fid }
        );
      } else {
        target.empStormTimer = Math.max(target.empStormTimer, 24);
        target.shieldCurrent = Math.round(target.shieldCurrent * 0.4);
        sounds.push('alert');
        pushAlert(
          state,
          'warning',
          'Covert Sabotage Detected!',
          `Suspected ${f.name} agents disrupted power & shields on ${target.name} for 24s.`,
          { asteroidId: target.id, factionId: fid }
        );
      }
    }

    // 7. Military strikes when at war
    if (f.treatyWithPlayer === 'war') {
      const target = playerColonies
        .slice()
        .sort((a, b) => Math.hypot(a.x - primary.x, a.y - primary.y) - Math.hypot(b.x - primary.x, b.y - primary.y))[0];

      // Launch missile if stockpiled
      const availableWarhead = (['emp', 'cluster', 'standard'] as WarheadType[]).find(
        (w) => primary.missiles[w] > 0
      );
      if (availableWarhead && Math.random() < 0.55 * diffAggro) {
        const res = launchMissile(state, primary.id, target.id, availableWarhead, fid);
        if (res.ok) sounds.push('alert');
      }

      // Launch attack fleet if enough strike ships
      const strikeCount = primary.stationedShips.interceptor + primary.stationedShips.frigate * 2;
      if (strikeCount >= 4 && Math.random() < 0.45 * diffAggro) {
        const res = dispatchFleet(
          state,
          primary.id,
          target.id,
          'attack',
          {
            interceptor: Math.max(0, primary.stationedShips.interceptor - 1),
            frigate: primary.stationedShips.frigate,
          },
          fid
        );
        if (res.ok) sounds.push('alert');
      }

      // Offer peace occasionally if losing badly
      if (colonies.length === 1 && playerColonies.length >= 3 && f.treatyCooldownDays <= 0 && Math.random() < 0.2) {
        f.treatyCooldownDays = 60;
        state.diplomaticInbox.unshift({
          id: allocId(state, 'msg'),
          from: fid,
          day: state.stardateDay,
          kind: 'offer_peace',
          text: `${f.name} requests an immediate ceasefire to prevent further sector losses.`,
          resolved: false,
        });
        sounds.push('hail');
      }
    }
  }
}

function aiBuildOnColony(state: GameState, ast: Asteroid, fid: FactionId): void {
  const f = state.factions[fid];
  const emptyTiles = ast.tiles.filter(
    (t) => (t.terrain === 'rock' || t.terrain === 'vein') && t.buildingId === null
  );
  if (emptyTiles.length === 0) return;

  let desired: BuildingType | null = null;
  if (ast.powerProduced < ast.powerConsumed + 10) {
    desired = f.blueprints.includes('fusion_reactor') ? 'fusion_reactor' : 'solar_array';
  } else if (ast.foodProduced < ast.maxPopulation) {
    desired = 'hydro_farm';
  } else if (ast.buildings.filter((b) => b.type === 'ore_mine').length < 2) {
    desired = 'ore_mine';
  } else if (ast.buildings.filter((b) => b.type === 'defense_laser').length < 2) {
    desired = 'defense_laser';
  } else if (f.blueprints.includes('shield_gen') && !ast.buildings.some((b) => b.type === 'shield_gen')) {
    desired = 'shield_gen';
  } else if (!ast.buildings.some((b) => b.type === 'missile_silo')) {
    desired = 'missile_silo';
  } else if (!ast.buildings.some((b) => b.type === 'shipyard')) {
    desired = 'shipyard';
  } else if (ast.buildings.filter((b) => b.type === 'habitat_dome').length < 2) {
    desired = 'habitat_dome';
  }

  if (!desired) return;
  const tile =
    desired === 'ore_mine'
      ? emptyTiles.find((t) => t.terrain === 'vein') ?? emptyTiles[0]
      : emptyTiles[Math.floor(Math.random() * emptyTiles.length)];

  placeBuilding(state, ast.id, desired, tile.x, tile.y, fid);
}

function checkOutcome(state: GameState, sounds: SoundCue[]): void {
  if (state.isDemoMode) return;
  const playerColonies = getFactionColonies(state, 'player');
  const playerColonyShipsInFlight = state.fleets.some(
    (f) => f.owner === 'player' && f.mission === 'colonize' && f.ships.colony_ship > 0
  );

  if (playerColonies.length === 0 && !playerColonyShipsInFlight) {
    state.outcome = {
      status: 'defeat',
      reason: 'All TetraCorp colonies under your command have been lost.',
      day: state.stardateDay,
    };
    state.speed = 0;
    sounds.push('alert');
    return;
  }

  // Hegemony victory: every surviving alien faction is eliminated or allied
  const hostilesOrUnallied = AI_FACTION_IDS.filter((fid) => {
    const f = state.factions[fid];
    return f.alive && f.treatyWithPlayer !== 'alliance';
  });
  if (hostilesOrUnallied.length === 0) {
    state.outcome = {
      status: 'victory_hegemony',
      reason: `You secured total sector hegemony over ${state.sectorName} through conquest and alliances!`,
      day: state.stardateDay,
    };
    state.speed = 0;
    sounds.push('complete');
    return;
  }

  // Corporate quota victory: cumulative TetraCorp ore sales + treasury reaches quota target
  const corporateValue = state.market.totalSales + state.factions.player.credits;
  if (corporateValue >= state.market.quotaTarget) {
    state.outcome = {
      status: 'victory_corporate',
      reason: `You surpassed TetraCorp's ${state.market.quotaTarget.toLocaleString()} Cr sector charter quota!`,
      day: state.stardateDay,
    };
    state.speed = 0;
    sounds.push('complete');
  }
}
