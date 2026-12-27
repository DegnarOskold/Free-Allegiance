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
  Asteroid,
  BlueprintId,
  BuildingType,
  FactionId,
  FleetInFlight,
  GameState,
  MissileInFlight,
  ShipClass,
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

  const dt = Math.min(0.15, rawDtSeconds) * state.speed;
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

  // 2. Colonies (construction, production, shields, economy)
  updateColonies(state, dt, daysElapsed, result.sounds);

  // 3. TetraCorp supply convoy & market
  updateMarket(state, dt, result.sounds);

  // 4. Missiles in flight & point-defense interception
  updateMissiles(state, dt, result.sounds);

  // 5. Fleets in flight & arrivals / combat / colonization
  updateFleets(state, dt, result.sounds);

  // 6. Alien AI brains & diplomatic deliberations
  updatePendingProposals(state, dt, result.sounds);
  updateAIFactions(state, dt, daysElapsed, result.sounds);

  // 7. Check victory & defeat conditions
  checkOutcome(state, result.sounds);

  // 8. Autosave trigger every 40 game days (never during isolated training demos)
  if (!state.isDemoMode && state.stardateDay - state.lastAutosaveDay >= 40) {
    state.lastAutosaveDay = state.stardateDay;
    result.autosaveDue = true;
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

    // Shield recharge
    if (ast.shieldMax > 0 && ast.empStormTimer <= 0 && powerRatio >= 0.8) {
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

    // Daily economy, population & morale update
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
        Math.min(100, ast.morale + Math.sign(targetMorale - ast.morale) * Math.min(Math.abs(targetMorale - ast.morale), 3.5 * daysElapsed))
      );

      if (foodOk && ast.population < ast.maxPopulation) {
        const growth = (0.8 + ast.morale / 90) * daysElapsed;
        ast.population = Math.min(ast.maxPopulation, Number((ast.population + growth).toFixed(1)));
      } else if (!foodOk && ast.population > 12) {
        ast.population = Math.max(12, Number((ast.population - 1.2 * daysElapsed).toFixed(1)));
      }

      // Tax revenue minus building upkeep
      const moraleFactor = 0.5 + ast.morale / 120;
      const tax = ast.population * 0.85 * moraleFactor;
      let upkeep = 0;
      for (const b of ast.buildings) {
        if (b.buildProgress >= 1) upkeep += BUILDINGS[b.type].upkeepCredits;
      }
      faction.credits = Math.max(0, Math.round(faction.credits + (tax - upkeep) * daysElapsed));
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
      if (f.treatyWithPlayer === 'trade') netBonus += 22;
      if (f.treatyWithPlayer === 'alliance') netBonus += 35;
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
      Math.round(state.factions.player.credits + netBonus * daysElapsed)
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

    // Homing update toward drifting target asteroid
    if (dist > 1) {
      m.vx = (dx / dist) * m.speed;
      m.vy = (dy / dist) * m.speed;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
    }

    // Point-Defense Laser intercept window (within 78 units of target)
    if (target.owner && target.owner !== m.owner && dist < target.radius + 78 && target.empStormTimer <= 0) {
      const tacticianBonus = target.owner === 'player' && hasAdvisor(state, 'tactician') ? 1.25 : 1.0;
      const lasers = target.buildings.filter(
        (b) =>
          b.type === 'defense_laser' &&
          b.buildProgress >= 1 &&
          b.enabled &&
          b.cooldown <= 0 &&
          b.empDisabledTimer <= 0
      );
      for (const laser of lasers) {
        if (m.hp <= 0) break;
        laser.cooldown = 4.5 / tacticianBonus;
        m.hp -= 1;
        addEffect(state, {
          kind: 'laser',
          scope: 'sector',
          x: target.x,
          y: target.y,
          tx: m.x,
          ty: m.y,
          color: '#ff5252',
          radius: 2,
          duration: 0.25,
        });
        sounds.push('laser');
        if (m.hp <= 0) {
          addEffect(state, {
            kind: 'explosion',
            scope: 'sector',
            x: m.x,
            y: m.y,
            color: '#f0a830',
            radius: 14,
            duration: 0.45,
          });
          if (target.owner === 'player') {
            state.stats.missilesIntercepted += 1;
          }
          break;
        }
      }
      if (m.hp <= 0) {
        state.missiles.splice(i, 1);
        continue;
      }
    }

    // Impact check
    if (dist <= target.radius + 4) {
      resolveMissileImpact(state, m, target, sounds);
      state.missiles.splice(i, 1);
    }
  }
}

function resolveMissileImpact(
  state: GameState,
  m: MissileInFlight,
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

  sounds.push(m.warhead === 'nuclear' ? 'nuke' : m.warhead === 'emp' ? 'emp' : 'explosion');

  applyColonyDamage(
    state,
    target,
    def.damage,
    def.empSeconds,
    def.craterCount,
    m.owner,
    sounds
  );
}

function applyColonyDamage(
  state: GameState,
  target: Asteroid,
  rawDamage: number,
  empSeconds: number,
  craterCount: number,
  attacker: FactionId,
  sounds: SoundCue[]
): void {
  if (!target.owner) return;

  if (empSeconds > 0) {
    target.empStormTimer = Math.max(target.empStormTimer, empSeconds);
    target.shieldCurrent = Math.max(0, target.shieldCurrent - rawDamage * 2.5);
  }

  let remaining = rawDamage;
  if (target.shieldCurrent > 0 && remaining > 0) {
    const absorbed = Math.min(target.shieldCurrent, remaining);
    target.shieldCurrent = Math.max(0, Math.round(target.shieldCurrent - absorbed));
    remaining -= absorbed;
  }

  if (remaining > 0 && target.buildings.length > 0) {
    // Prefer hitting non-hub buildings first unless only hub remains
    const hits = craterCount > 0 ? 2 : 1;
    for (let h = 0; h < hits && remaining > 0 && target.buildings.length > 0; h++) {
      const nonHub = target.buildings.filter((b) => b.type !== 'command_hub');
      const pool = nonHub.length > 0 ? nonHub : target.buildings;
      const victim = pool[Math.floor(Math.random() * pool.length)];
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

  // 2. Reinforce friendly colony
  if (fleet.mission === 'reinforce' && target.owner === fleet.owner) {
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

  // 4. Attack / Raid enemy asteroid
  if (target.owner === null) {
    // Nothing to fight; return ships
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

  const defenderId = target.owner;
  const attackerBonus = fleet.owner === 'player' && hasAdvisor(state, 'tactician') ? 1.25 : 1.0;
  const defenderBonus = defenderId === 'player' && hasAdvisor(state, 'tactician') ? 1.25 : 1.0;

  let attackPower = 0;
  for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
    attackPower += fleet.ships[cls] * SHIPS[cls].attack;
  }
  attackPower *= attackerBonus;

  let defensePower = 0;
  for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
    defensePower += target.stationedShips[cls] * SHIPS[cls].attack;
  }
  const activeLasers = target.buildings.filter(
    (b) =>
      b.type === 'defense_laser' &&
      b.buildProgress >= 1 &&
      b.enabled &&
      b.empDisabledTimer <= 0 &&
      target.empStormTimer <= 0
  ).length;
  defensePower += activeLasers * 38;
  defensePower += target.shieldCurrent * 0.45;
  defensePower *= defenderBonus;

  addEffect(state, {
    kind: 'explosion',
    scope: 'sector',
    x: target.x,
    y: target.y,
    color: '#ff6b3d',
    radius: target.radius * 1.9,
    duration: 0.9,
  });
  sounds.push('explosion');

  // Resolve battle outcome
  if (attackPower > defensePower * 1.15) {
    // Attacker wins and captures the colony!
    const survivalRatio = Math.max(0.25, Math.min(0.85, (attackPower - defensePower) / Math.max(1, attackPower)));
    target.owner = fleet.owner;
    target.stationedShips = {
      scout: Math.floor(fleet.ships.scout * survivalRatio),
      colony_ship: Math.floor(fleet.ships.colony_ship * survivalRatio),
      interceptor: Math.floor(fleet.ships.interceptor * survivalRatio),
      frigate: Math.ceil(fleet.ships.frigate * survivalRatio),
    };
    target.shieldCurrent = 0;
    target.morale = 48;
    target.thrusterTarget = null;
    if (fleet.owner === 'player') {
      target.scannedByPlayer = true;
      target.intelTimer = 99999;
      state.stats.enemyColoniesCaptured += 1;
    }
    // Damage buildings slightly from boarding combat
    for (const b of target.buildings) {
      b.hp = Math.max(Math.round(b.maxHp * 0.35), Math.round(b.hp * 0.7));
    }
    recomputeColonyStats(target);

    pushAlert(
      state,
      fleet.owner === 'player' ? 'success' : 'danger',
      `${target.name} Captured!`,
      `${state.factions[fleet.owner].name} fleet overwhelmed ${state.factions[defenderId].name} defenses and seized ${target.name}!`,
      {
        asteroidId: target.id,
        autoPauseKind: defenderId === 'player' ? 'danger' : undefined,
      }
    );
    checkFactionEliminated(state, defenderId);
  } else {
    // Defender holds, but takes proportional damage & ship losses
    const lossRatio = Math.min(0.85, attackPower / Math.max(1, defensePower * 1.2));
    for (const cls of ['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[]) {
      target.stationedShips[cls] = Math.max(
        0,
        Math.floor(target.stationedShips[cls] * (1 - lossRatio * 0.7))
      );
    }
    applyColonyDamage(
      state,
      target,
      Math.round(attackPower * 0.65),
      0,
      0,
      fleet.owner,
      sounds
    );

    if (fleet.owner === 'player' || defenderId === 'player') {
      pushAlert(
        state,
        defenderId === 'player' ? 'success' : 'warning',
        `Raid Repelled at ${target.name}`,
        `${state.factions[defenderId].name} defenses held against ${state.factions[fleet.owner].name} strike wing.`,
        { asteroidId: target.id }
      );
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
