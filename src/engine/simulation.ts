import {
  ADVISORS,
  AI_FACTION_IDS,
  BLUEPRINTS,
  BUILDINGS,
  ORE_LIST,
  SECONDS_PER_DAY,
  SHIP_CLASS_LIST,
  SHIPS,
  WARHEAD_LIST,
  WARHEADS,
  emptyShipBag,
  totalOreInBag,
  totalShipsInBag,
} from '../data/catalog';
import {
  addEffect,
  allocId,
  countFactionBuildings,
  dispatchCargoShuttle,
  dispatchFleet,
  getBuildSpeedMultiplier,
  getColonyAgentBonuses,
  getColonyRepairRatePerSec,
  getFactionColonies,
  getFactionRelation,
  getFactionTreaty,
  hasAdvisor,
  launchMissile,
  placeBuilding,
  pushAlert,
  queueMissile,
  queueShip,
  resolvePendingProposal,
  setFactionRelation,
  setFactionTreaty,
  type SoundCue,
} from './commands';
import {
  placeInitialBuilding,
  recomputeColonyStats,
  syncAllFactionOreStocks,
  syncFactionOreStock,
} from './generator';
import type {
  ActiveBattle,
  Asteroid,
  BattleShipEntity,
  BlueprintId,
  BuildingType,
  FactionId,
  FleetInFlight,
  GameState,
  MissileChassis,
  MissileInFlight,
  OreBag,
  OreType,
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

  if (!Array.isArray(state.battles)) state.battles = [];
  if (!Array.isArray(state.surfaceMissiles)) state.surfaceMissiles = [];
  if (!Array.isArray(state.surfaceBeams)) state.surfaceBeams = [];
  if (!Array.isArray(state.departingShips)) state.departingShips = [];
  if (!Array.isArray(state.agents)) state.agents = [];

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
  // Crisp sub-stepping up to 16x speed so missiles, flak/lasers, collisions, and battles never skip
  const steps = Math.max(1, Math.ceil(totalDt / 0.16));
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

    // 2. Colonies (construction, auto-repairs, mining, tax/crime/plague, shields, queues)
    updateColonies(state, dt, daysElapsed, result.sounds);

    // 3. Automated Cargo Shuttles between Exporter rocks & Depots
    updateAutoShuttles(state, dt);

    // 4. Physical Agent transit, undercover intel, and cooldowns
    updateAgents(state, dt, result.sounds);

    // 5. TetraCorp supply convoy & market
    updateMarket(state, dt, result.sounds);

    // 6. Missiles in space & descending surface missiles (intercepted live over Colony Surface!)
    updateMissiles(state, dt, result.sounds);
    updateSurfaceMissiles(state, dt, result.sounds);

    // 7. Fleets in flight, deep-space fleet skirmishes & arrivals
    updateFleets(state, dt, result.sounds);
    updateDeepSpaceSkirmishes(state, dt, result.sounds);

    // 8. Real-time orbital/surface battles over contested colonies
    updateBattles(state, dt, result.sounds);

    // 9. Dynamic Sector Hazards (campaign only)
    updateHazards(state, dt, result.sounds);

    // 10. Alien AI brains (including AI-vs-AI diplomacy & wars) & diplomatic deliberations
    updatePendingProposals(state, dt, result.sounds);
    updateAIFactions(state, dt, daysElapsed, result.sounds);

    // 11. Check victory & defeat conditions
    checkOutcome(state, result.sounds);

    // 12. Autosave trigger every 120 game days (never during isolated training demos)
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
    if (ast.thrusterTarget && ast.owner) {
      const hasEngine = ast.buildings.some(
        (b) => b.type === 'asteroid_engine' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
      );
      if (!hasEngine || ast.empStormTimer > 0) {
        ast.thrusterTarget = null;
      } else {
        const dx = ast.thrusterTarget.x - ast.x;
        const dy = ast.thrusterTarget.y - ast.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 10) {
          ast.thrusterTarget = null;
          ast.vx *= 0.25;
          ast.vy *= 0.25;
        } else {
          const desiredSpeed = Math.min(26, 11 + dist * 0.11);
          const ax = (dx / dist) * desiredSpeed;
          const ay = (dy / dist) * desiredSpeed;
          const accel = Math.min(1, dt * 1.45);
          ast.vx += (ax - ast.vx) * accel;
          ast.vy += (ay - ast.vy) * accel;
        }
      }
    }

    ast.x += ast.vx * dt;
    ast.y += ast.vy * dt;

    if (ast.x < margin + ast.radius) {
      ast.x = margin + ast.radius;
      ast.vx = Math.abs(ast.vx) * 0.85;
    } else if (ast.x > state.sectorWidth - margin - ast.radius) {
      ast.x = state.sectorWidth - margin - ast.radius;
      ast.vx = -Math.abs(ast.vx) * 0.85;
    }
    if (ast.y < margin + ast.radius) {
      ast.y = margin + ast.radius;
      ast.vy = Math.abs(ast.vy) * 0.85;
    } else if (ast.y > state.sectorHeight - margin - ast.radius) {
      ast.y = state.sectorHeight - margin - ast.radius;
      ast.vy = -Math.abs(ast.vy) * 0.85;
    }
  }

  // Pairwise asteroid collision detection & elastic/kinetic impact resolution
  for (let i = 0; i < state.asteroids.length; i++) {
    for (let j = i + 1; j < state.asteroids.length; j++) {
      const a = state.asteroids[i];
      const b = state.asteroids[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = a.radius + b.radius + 3;

      if (dist < minDist && dist > 0.001) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        const totalMass = a.mass + b.mass;

        a.x -= nx * overlap * (b.mass / totalMass);
        a.y -= ny * overlap * (b.mass / totalMass);
        b.x += nx * overlap * (a.mass / totalMass);
        b.y += ny * overlap * (a.mass / totalMass);

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const relVelNormal = rvx * nx + rvy * ny;

        if (relVelNormal < 0) {
          const restitution = 0.72;
          const impulse = (-(1 + restitution) * relVelNormal) / (1 / a.mass + 1 / b.mass);
          a.vx -= (impulse / a.mass) * nx;
          a.vy -= (impulse / a.mass) * ny;
          b.vx += (impulse / b.mass) * nx;
          b.vy += (impulse / b.mass) * ny;

          const impactSpeed = Math.abs(relVelNormal);
          if (impactSpeed > 7.5 || a.thrusterTarget || b.thrusterTarget) {
            const kineticDmg = Math.min(480, Math.round(impactSpeed * 22));
            addEffect(state, {
              kind: 'collision',
              scope: 'sector',
              x: (a.x + b.x) / 2,
              y: (a.y + b.y) / 2,
              color: '#f59e0b',
              radius: (a.radius + b.radius) * 1.15,
              duration: 0.9,
            });
            sounds.push('explosion');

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
  for (const ast of state.asteroids) {
    if (ast.intelTimer > 0 && ast.owner !== 'player') {
      ast.intelTimer = Math.max(0, ast.intelTimer - dt);
    }

    if (!ast.owner) continue;
    const ownerId = ast.owner;
    const faction = state.factions[ownerId];
    const agBonus = getColonyAgentBonuses(state, ast);
    const buildSpeed = getBuildSpeedMultiplier(state, ownerId, ast);

    if (ast.empStormTimer > 0) {
      ast.empStormTimer = Math.max(0, ast.empStormTimer - dt);
    }

    // Plague outbreak progression (Medical Center cures 7x faster!)
    if ((ast.plagueTimer ?? 0) > 0) {
      const medBays = ast.buildings.filter(
        (b) => b.type === 'medical_bay' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
      ).length;
      const cureRate = medBays > 0 ? 1 + medBays * 6.5 : 1;
      ast.plagueTimer = Math.max(0, ast.plagueTimer - dt * cureRate);
      if (ast.plagueTimer === 0 && ownerId === 'player') {
        pushAlert(state, 'success', `Plague Contained: ${ast.name}`, 'Medical teams eradicated the Xenophage outbreak.', {
          asteroidId: ast.id,
        });
      }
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

    // Shield recharge (paused while under active orbital battle or Solar Flare)
    const underOrbitalAttack = (state.battles ?? []).some((b) => b.asteroidId === ast.id);
    if (ast.shieldMax > 0 && ast.empStormTimer <= 0 && powerRatio >= 0.8 && !underOrbitalAttack) {
      const flareDrain = state.activeHazard?.kind === 'solar_flare' ? -1.4 : 1.0;
      const delta = flareDrain < 0 ? flareDrain * dt : dt * (1.5 + ast.shieldMax * 0.006);
      ast.shieldCurrent = Math.max(0, Math.min(ast.shieldMax, ast.shieldCurrent + delta));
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
          ast.missiles[item.warhead] = (ast.missiles[item.warhead] ?? 0) + 1;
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
          ast.stationedShips[item.shipClass] = (ast.stationedShips[item.shipClass] ?? 0) + 1;
          ast.shipQueue.shift();
          if (ownerId === 'player') {
            state.stats.shipsBuilt += 1;
            sounds.push('complete');
          }
        }
      }
    }

    // Per-Asteroid Ore Extraction (capped at ast.oreCapacity!)
    const activeMines = ast.buildings.filter(
      (b) =>
        (b.type === 'ore_mine' || b.type === 'deep_drill') &&
        b.buildProgress >= 1 &&
        b.enabled &&
        b.empDisabledTimer <= 0
    );
    if (activeMines.length > 0) {
      let currentStored = totalOreInBag(ast.oreStock);
      const room = Math.max(0, ast.oreCapacity - currentStored);
      if (room > 0.01) {
        const activeRefineries = ast.buildings.filter(
          (b) => b.type === 'ore_refinery' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0
        ).length;
        const refineryMult = Math.min(2.2, 1 + activeRefineries * 0.45);
        const minerMult = agBonus.miningMult;

        for (const mine of activeMines) {
          const tile = ast.tiles[mine.y * ast.gridSize + mine.x];
          const veinOre = tile?.terrain === 'vein' ? tile.veinOre : undefined;
          const drillMult = mine.type === 'deep_drill' ? 2.2 : 1.0;

          for (const ore of ORE_LIST) {
            if (ast.oreDeposits[ore] <= 0) continue;
            const remainingRoom = Math.max(0, ast.oreCapacity - currentStored);
            if (remainingRoom <= 0.005) break;
            const veinBonus = veinOre === ore ? 2.15 : 1.0;
            const baseRate = 0.036 * ast.oreRichness[ore] * veinBonus * drillMult * refineryMult * minerMult * powerRatio;
            const extracted = Math.min(ast.oreDeposits[ore], remainingRoom, baseRate * dt);
            if (extracted > 0) {
              ast.oreDeposits[ore] = Number((ast.oreDeposits[ore] - extracted).toFixed(3));
              ast.oreStock[ore] = Number((ast.oreStock[ore] + extracted).toFixed(3));
              currentStored += extracted;
            }
          }
        }
      }
    }

    // Automated Repair Facility gradual repairs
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

    // Daily economy, population, tax, crime & plague update
    if (daysElapsed > 0) {
      const foodOk = ast.foodProduced >= ast.population;
      const powerOk = ast.powerProduced >= ast.powerConsumed;
      const hasMed = ast.buildings.some((b) => b.type === 'medical_bay' && b.buildProgress >= 1 && b.enabled);
      const secPower = ast.buildings
        .filter((b) => b.type === 'security_hq' && b.buildProgress >= 1 && b.enabled)
        .reduce((acc, b) => acc + (BUILDINGS[b.type].securityPower ?? 35), 0);

      const taxRate = ast.taxRate ?? 10;
      const taxMoraleDelta = (10 - taxRate) * 1.4; // 0% -> +14, 20% -> -14
      const plagueActive = (ast.plagueTimer ?? 0) > 0;

      // Crime rises with high taxes & population, suppressed by Security Centers + Governor
      const rawCrimeTarget = Math.max(
        0,
        (taxRate - 5) * 2.1 + Math.max(0, ast.population - 55) * 0.25 - secPower - agBonus.crimeReduction
      );
      const curCrime = ast.crimeLevel ?? 0;
      const crimeStep = Math.sign(rawCrimeTarget - curCrime) * Math.min(Math.abs(rawCrimeTarget - curCrime), 2.2 * daysElapsed);
      ast.crimeLevel = Math.max(0, Math.min(100, Number((curCrime + crimeStep).toFixed(1))));

      const targetMorale = Math.max(
        10,
        Math.min(
          100,
          (foodOk ? 42 : 12) +
            (powerOk ? 32 : 8) +
            (ast.shieldMax > 0 ? 8 : 0) +
            (hasMed ? 8 : 0) +
            (ast.buildings.some((b) => b.type === 'hydro_farm' && b.buildProgress >= 1) ? 8 : 0) +
            taxMoraleDelta +
            agBonus.moraleBonus -
            ast.crimeLevel * 0.28 -
            (plagueActive ? 28 : 0)
        )
      );

      ast.morale = Math.max(
        10,
        Math.min(
          100,
          ast.morale +
            Math.sign(targetMorale - ast.morale) * Math.min(Math.abs(targetMorale - ast.morale), 1.4 * daysElapsed)
        )
      );

      // Population growth / starvation / plague mortality
      if (plagueActive) {
        const deathRate = hasMed ? 0.3 : 1.15;
        ast.population = Math.max(8, Number((ast.population - deathRate * daysElapsed).toFixed(1)));
      } else if (foodOk && ast.population < ast.maxPopulation) {
        const growth = (0.24 + ast.morale / 340 + (hasMed ? 0.14 : 0)) * daysElapsed;
        ast.population = Math.min(ast.maxPopulation, Number((ast.population + growth).toFixed(1)));
      } else if (!foodOk && ast.population > 12) {
        ast.population = Math.max(12, Number((ast.population - 0.38 * daysElapsed).toFixed(1)));
      }

      // High crime riot risk (campaign only)
      if (!state.isDemoMode && ast.crimeLevel >= 68 && Math.random() < 0.06 * daysElapsed) {
        const nonHub = ast.buildings.filter((b) => b.type !== 'command_hub' && b.buildProgress >= 1);
        if (nonHub.length > 0) {
          const victim = nonHub[Math.floor(Math.random() * nonHub.length)];
          victim.hp = Math.max(15, victim.hp - Math.round(victim.maxHp * 0.25));
          if (ownerId === 'player') {
            pushAlert(
              state,
              'warning',
              `Colony Riot on ${ast.name}!`,
              `Crime (${Math.round(ast.crimeLevel)}%) sparked unrest, damaging ${BUILDINGS[victim.type].name}. Lower taxes or build a Security Center!`,
              { asteroidId: ast.id }
            );
          }
        }
      }

      // Tax revenue minus building upkeep
      const moraleFactor = 0.5 + ast.morale / 120;
      const taxFactor = taxRate / 10;
      const crimeDrain = 1 - Math.min(0.6, ast.crimeLevel / 140);
      const tax = ast.population * 0.24 * moraleFactor * taxFactor * crimeDrain * agBonus.taxMult;
      let upkeep = 0;
      for (const b of ast.buildings) {
        if (b.buildProgress >= 1) upkeep += BUILDINGS[b.type].upkeepCredits;
      }
      faction.credits = Math.max(0, Number((faction.credits + (tax - upkeep) * daysElapsed).toFixed(2)));
    }
  }

  syncAllFactionOreStocks(state);

  // Daily agent/advisor upkeep & trade pact dividends for player
  if (daysElapsed > 0) {
    let netBonus = 0;
    const activeAgents = (state.agents ?? []).filter(
      (a) => a.status === 'stationed' || a.status === 'in_transit' || a.status === 'undercover'
    );
    if (activeAgents.length > 0) {
      for (const ag of activeAgents) netBonus -= ag.upkeepPerDay;
    } else {
      for (const adv of state.market.hiredAdvisors) {
        netBonus -= ADVISORS[adv].upkeepPerDay;
      }
    }
    for (const fid of AI_FACTION_IDS) {
      const f = state.factions[fid];
      if (!f?.alive) continue;
      if (f.treatyWithPlayer === 'trade') netBonus += 6;
      if (f.treatyWithPlayer === 'alliance') netBonus += 10;
      if (f.treatyCooldownDays > 0) f.treatyCooldownDays = Math.max(0, f.treatyCooldownDays - daysElapsed);
      if (f.giftCooldownDays > 0) f.giftCooldownDays = Math.max(0, f.giftCooldownDays - daysElapsed);
      if (f.proposalCooldownDays > 0) f.proposalCooldownDays = Math.max(0, f.proposalCooldownDays - daysElapsed);
    }
    state.factions.player.credits = Math.max(
      0,
      Number((state.factions.player.credits + netBonus * daysElapsed).toFixed(2))
    );
  }
}

function updateAutoShuttles(state: GameState, dt: number): void {
  const playerCols = getFactionColonies(state, 'player');
  if (playerCols.length < 2) return;

  const depots = playerCols.filter((c) => c.logisticsRole === 'depot');

  for (const col of playerCols) {
    if ((col.autoShuttleCooldown ?? 0) > 0) {
      col.autoShuttleCooldown = Math.max(0, (col.autoShuttleCooldown ?? 0) - dt);
      continue;
    }
    if ((col.stationedShips.freighter ?? 0) <= 0) continue;

    const stored = totalOreInBag(col.oreStock);
    const shouldExport =
      (col.logisticsRole === 'exporter' && stored >= 18) ||
      (col.logisticsRole === 'balanced' && stored >= col.oreCapacity * 0.8);
    if (!shouldExport) continue;

    // Pick nearest depot (or another player colony with free space)
    const candidates = (depots.length > 0 ? depots : playerCols)
      .filter((d) => d.id !== col.id && totalOreInBag(d.oreStock) < d.oreCapacity - 12)
      .sort((a, b) => Math.hypot(a.x - col.x, a.y - col.y) - Math.hypot(b.x - col.x, b.y - col.y));

    const dest = candidates[0];
    if (!dest) continue;

    const cap = SHIPS.freighter.cargoCapacity ?? 80;
    const freeRoom = Math.max(10, Math.floor(dest.oreCapacity - totalOreInBag(dest.oreStock)));
    let budget = Math.min(cap, freeRoom);
    const cargo: Partial<OreBag> = {};
    let loaded = 0;

    // Prioritize highest-value ores first, keeping a small local reserve (6u Fe/Si) on balanced rocks
    const order = [...ORE_LIST].reverse();
    for (const ore of order) {
      if (budget <= 0) break;
      const keep = col.logisticsRole === 'exporter' ? 0 : ore === 'ferrite' || ore === 'silicate' ? 6 : 0;
      const avail = Math.max(0, Math.floor((col.oreStock[ore] ?? 0) - keep));
      const take = Math.min(avail, budget);
      if (take > 0) {
        cargo[ore] = take;
        budget -= take;
        loaded += take;
      }
    }

    if (loaded >= 8) {
      col.autoShuttleCooldown = 8;
      dispatchCargoShuttle(state, col.id, dest.id, cargo, 'player', col.id);
    }
  }
}

function updateAgents(state: GameState, dt: number, sounds: SoundCue[]): void {
  for (const ag of state.agents ?? []) {
    if (ag.cooldown > 0) {
      ag.cooldown = Math.max(0, ag.cooldown - dt);
    }
    if (ag.status === 'in_transit') {
      ag.transitTimer = Math.max(0, ag.transitTimer - dt);
      if (ag.transitTimer === 0) {
        const dest = state.asteroids.find((a) => a.id === ag.targetAsteroidId);
        if (!dest || !dest.owner) {
          const home = getFactionColonies(state, 'player')[0];
          ag.status = home ? 'stationed' : 'available';
          ag.asteroidId = home?.id ?? null;
          ag.targetAsteroidId = null;
        } else if (dest.owner === 'player') {
          ag.status = 'stationed';
          ag.asteroidId = dest.id;
          ag.targetAsteroidId = null;
          sounds.push('complete');
          pushAlert(state, 'info', `Agent Arrived: ${ag.name}`, `${ag.name} is now active on ${dest.name}.`, {
            asteroidId: dest.id,
          });
        } else {
          ag.status = 'undercover';
          ag.asteroidId = dest.id;
          ag.targetAsteroidId = null;
          dest.scannedByPlayer = true;
          dest.intelTimer = Math.max(dest.intelTimer, 60);
          sounds.push('spy');
          pushAlert(
            state,
            'success',
            `Agent Embedded: ${ag.name}`,
            `${ag.name} infiltrated ${dest.name} undercover! Live surface telemetry & covert ops unlocked.`,
            { asteroidId: dest.id }
          );
        }
      }
    } else if (ag.status === 'undercover' && ag.asteroidId) {
      const host = state.asteroids.find((a) => a.id === ag.asteroidId);
      if (!host || !host.owner) {
        const home = getFactionColonies(state, 'player')[0];
        ag.status = home ? 'stationed' : 'available';
        ag.asteroidId = home?.id ?? null;
      } else if (host.owner === 'player') {
        ag.status = 'stationed';
      } else {
        // Undercover spy continuously streams live intel on the host asteroid!
        host.scannedByPlayer = true;
        host.intelTimer = Math.max(host.intelTimer, 20);
      }
    } else if (ag.status === 'stationed' && ag.asteroidId) {
      const host = state.asteroids.find((a) => a.id === ag.asteroidId);
      if (!host || host.owner !== 'player') {
        const home = getFactionColonies(state, 'player')[0];
        ag.status = home ? 'stationed' : 'available';
        ag.asteroidId = home?.id ?? null;
      }
    }
  }
}

function updateHazards(state: GameState, dt: number, sounds: SoundCue[]): void {
  if (state.isDemoMode) return;

  if (state.activeHazard) {
    state.activeHazard.remainingSeconds = Math.max(0, state.activeHazard.remainingSeconds - dt);
    if (state.activeHazard.remainingSeconds === 0) {
      state.activeHazard = null;
    }
    return;
  }

  state.nextHazardTimer = (state.nextHazardTimer ?? 180) - dt;
  if (state.nextHazardTimer > 0) return;

  state.nextHazardTimer = 180 + Math.random() * 110;
  const playerCols = getFactionColonies(state, 'player');
  if (playerCols.length === 0) return;

  const roll = Math.random();
  if (roll < 0.28) {
    // Solar Flare
    state.activeHazard = {
      kind: 'solar_flare',
      label: 'SOLAR FLARE — Sensors -45% & Shield Drain',
      remainingSeconds: 45,
    };
    sounds.push('alert');
    pushAlert(
      state,
      'warning',
      'SECTOR HAZARD: SOLAR FLARE!',
      'Ionized solar radiation reduced Sensor Array coverage by 45% and is draining planetary shields for 45s.'
    );
  } else if (roll < 0.52) {
    // Meteor Shower on random player colony
    const victim = playerCols[Math.floor(Math.random() * playerCols.length)];
    state.activeHazard = {
      kind: 'meteor_shower',
      label: `METEOR SHOWER — ${victim.name}`,
      remainingSeconds: 18,
      asteroidId: victim.id,
    };
    applyColonyDamage(state, victim, 55, 0, 0, 'brak', sounds);
    pushAlert(
      state,
      'warning',
      `Meteor Shower Over ${victim.name}!`,
      victim.shieldMax > 0
        ? `Aegis Shields absorbed the micrometeorite barrage over ${victim.name}.`
        : `Unshielded micrometeorites struck surface infrastructure on ${victim.name}!`,
      { asteroidId: victim.id }
    );
  } else if (roll < 0.74) {
    // Colony Bio-Outbreak (cured rapidly by Medical Center!)
    const victim = playerCols[Math.floor(Math.random() * playerCols.length)];
    victim.plagueTimer = Math.max(victim.plagueTimer ?? 0, 120);
    sounds.push('alert');
    pushAlert(
      state,
      'warning',
      `Medical Outbreak on ${victim.name}!`,
      'A space-borne pathogen is spreading through habitats. Build a Medical Center (MED) to cure it quickly!',
      { asteroidId: victim.id }
    );
  } else {
    // Positive event: Rich Mineral Vein Exposed!
    const lucky = playerCols[Math.floor(Math.random() * playerCols.length)];
    const rockTile = lucky.tiles.find((t) => t.terrain === 'rock' && !t.buildingId);
    if (rockTile) {
      const rareOres: OreType[] = ['titanium', 'beryl', 'helium3', 'tantalum', 'xenoCrystal'];
      const ore = rareOres[Math.floor(Math.random() * rareOres.length)];
      rockTile.terrain = 'vein';
      rockTile.veinOre = ore;
      lucky.oreDeposits[ore] += 180;
      sounds.push('complete');
      pushAlert(
        state,
        'success',
        `New Mineral Vein Exposed: ${lucky.name}!`,
        `Seismic settling revealed a rich ${ore.toUpperCase()} vein (+180u deposit) on ${lucky.name}.`,
        { asteroidId: lucky.id }
      );
    }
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
      for (const ore of ORE_LIST) {
        const delta = Math.round((Math.random() - 0.48) * 14);
        const cur = m.prices[ore] ?? 20;
        const nextPrice = Math.max(6, Math.min(240, cur + delta));
        m.trends[ore] = nextPrice > cur ? 1 : nextPrice < cur ? -1 : 0;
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

    if (dist > 1) {
      const stepDist = m.speed * dt;
      m.vx = (dx / dist) * m.speed;
      m.vy = (dy / dist) * m.speed;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.distanceTraveled = (m.distanceTraveled ?? 0) + stepDist;
    }

    // Fuel exhaustion check for finite-range chassis
    if (m.maxRange && m.maxRange > 0 && (m.distanceTraveled ?? 0) > m.maxRange + 140) {
      addEffect(state, {
        kind: 'explosion',
        scope: 'sector',
        x: m.x,
        y: m.y,
        color: '#94a3b8',
        radius: 8,
        duration: 0.4,
      });
      state.missiles.splice(i, 1);
      continue;
    }

    // Enter terminal atmospheric/surface descent above the Colony Surface (NO space interception!)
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
  const nonHub = target.buildings.filter((b) => b.type !== 'command_hub');
  const pool = nonHub.length > 0 ? nonHub : target.buildings;
  const center = (target.gridSize - 1) / 2;
  const pickBld = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
  const targetX = pickBld ? pickBld.x : center;
  const targetY = pickBld ? pickBld.y : center;

  const ang = Math.atan2(m.vy, m.vx);
  const offsetR = 2.6 + (state.surfaceMissiles.length % 3) * 0.65;
  const startX = targetX - Math.cos(ang) * offsetR;
  const startY = targetY - Math.sin(ang) * offsetR;
  const startZ = 178 + (state.surfaceMissiles.length % 4) * 14;
  const descentSpeed =
    m.warhead === 'nuclear' || m.warhead === 'seismic'
      ? 26
      : m.warhead === 'cluster'
        ? 29
        : m.warhead === 'emp' || m.warhead === 'bio_plague'
          ? 31
          : 33;

  const alreadyDescendingHere = state.surfaceMissiles.some((sm) => sm.asteroidId === target.id);

  state.surfaceMissiles.push({
    id: m.id,
    owner: m.owner,
    warhead: m.warhead,
    chassis: m.chassis,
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
    maxHp: Math.max(m.hp, WARHEADS[m.warhead].hp),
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
      `Incoming ${WARHEADS[m.warhead].name} entered surface airspace! Open Colony Surface to watch Point-Defense engage.`,
      { asteroidId: target.id }
    );
  }
}

function updateSurfaceMissiles(state: GameState, dt: number, sounds: SoundCue[]): void {
  for (let i = state.surfaceBeams.length - 1; i >= 0; i--) {
    state.surfaceBeams[i].age += dt;
    if (state.surfaceBeams[i].age >= state.surfaceBeams[i].duration) {
      state.surfaceBeams.splice(i, 1);
    }
  }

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

  // Operational Point-Defense Lasers & Heavy Flak Batteries engage descending missiles!
  const asteroidIds = new Set(state.surfaceMissiles.map((m) => m.asteroidId));
  for (const astId of asteroidIds) {
    const target = state.asteroids.find((a) => a.id === astId);
    if (!target || !target.owner || target.empStormTimer > 0) continue;

    const agBonus = getColonyAgentBonuses(state, target);
    const powerRatio =
      target.powerConsumed <= 0
        ? 1
        : target.powerProduced >= target.powerConsumed
          ? 1
          : Math.max(0.35, target.powerProduced / target.powerConsumed);
    const turrets = target.buildings.filter(
      (b) =>
        (b.type === 'defense_laser' || b.type === 'flak_battery') &&
        b.buildProgress >= 1 &&
        b.enabled &&
        b.cooldown <= 0 &&
        b.empDisabledTimer <= 0
    );

    for (const turret of turrets) {
      const candidates = state.surfaceMissiles
        .filter((m) => m.asteroidId === astId && m.owner !== target.owner && m.hp > 0 && m.z > 15 && m.z <= 145)
        .sort((a, b) => a.z - b.z);
      if (candidates.length === 0) break;

      const isFlak = turret.type === 'flak_battery';
      const maxTargets = isFlak ? 2 : 1;
      turret.cooldown = (isFlak ? 1.9 : 2.6) / (agBonus.combatMult * powerRatio);

      for (let tIdx = 0; tIdx < Math.min(maxTargets, candidates.length); tIdx++) {
        const victim = candidates[tIdx];
        victim.hp -= 1;

        state.surfaceBeams.push({
          asteroidId: astId,
          fromX: turret.x,
          fromY: turret.y,
          fromZ: 18,
          toX: victim.x,
          toY: victim.y,
          toZ: victim.z,
          color: isFlak ? '#fb923c' : '#ff5252',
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
          addEffect(state, {
            kind: 'explosion',
            scope: 'sector',
            x: target.x + (Math.random() - 0.5) * 14,
            y: target.y + (Math.random() - 0.5) * 14,
            color: '#f0a830',
            radius: 10,
            duration: 0.4,
          });
          sounds.push('explosion');
          if (target.owner === 'player') {
            state.stats.missilesIntercepted += 1;
          }
        }
      }
    }
  }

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
    radius: m.warhead === 'nuclear' || m.warhead === 'seismic' ? target.radius * 2.4 : target.radius * 1.4,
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
    radius: m.warhead === 'nuclear' || m.warhead === 'seismic' ? 2.4 : 1.5,
    duration: m.warhead === 'nuclear' ? 1.0 : 0.7,
  });

  sounds.push(m.warhead === 'nuclear' ? 'nuke' : m.warhead === 'emp' ? 'emp' : 'explosion');

  // Special modular warhead payloads (bypass shield barriers!)
  if (def.plagueSeconds && def.plagueSeconds > 0 && target.owner) {
    target.plagueTimer = Math.max(target.plagueTimer ?? 0, def.plagueSeconds);
    if (target.owner === 'player') {
      pushAlert(
        state,
        'danger',
        `XENOPHAGE BIO-STRIKE ON ${target.name.toUpperCase()}!`,
        'Bio-warhead released lethal plague! Build a Medical Center (MED) immediately to cure colonists.',
        { asteroidId: target.id, autoPauseKind: 'danger' }
      );
    }
  }
  if (def.unrestSpike && def.unrestSpike > 0 && target.owner) {
    target.crimeLevel = Math.min(100, (target.crimeLevel ?? 0) + def.unrestSpike);
    target.morale = Math.max(10, target.morale - 40);
    if (target.owner === 'player') {
      pushAlert(
        state,
        'warning',
        `Subverter Psy-Pod Hit ${target.name}!`,
        'Propaganda broadcasts spiked crime and crushed morale. Build a Security Center (SEC) or lower taxes.',
        { asteroidId: target.id }
      );
    }
  }
  if (def.veinDamage && target.owner) {
    // Seismic Core-Buster fractures mines/drills and halves one rich ore deposit
    const mines = target.buildings.filter((b) => b.type === 'ore_mine' || b.type === 'deep_drill');
    for (const mine of mines) {
      mine.hp = Math.max(10, mine.hp - Math.round(mine.maxHp * 0.55));
    }
    const richestOre = [...ORE_LIST].sort((a, b) => target.oreDeposits[b] - target.oreDeposits[a])[0];
    if (richestOre) {
      target.oreDeposits[richestOre] = Math.round(target.oreDeposits[richestOre] * 0.6);
    }
  }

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
          destroyColony(state, target, attacker, sounds);
          return;
        }
      }
    }
  }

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

function destroyColony(
  state: GameState,
  target: Asteroid,
  attacker: FactionId,
  sounds: SoundCue[]
): void {
  const lostOwner = target.owner;
  if (!lostOwner) return;
  target.owner = null;
  target.buildings = [];
  for (const t of target.tiles) t.buildingId = null;
  target.population = 0;
  target.thrusterTarget = null;
  target.shipQueue = [];
  target.missileQueue = [];
  recomputeColonyStats(target);
  syncFactionOreStock(state, lostOwner);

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
}

function updateFleets(state: GameState, dt: number, sounds: SoundCue[]): void {
  for (let i = state.fleets.length - 1; i >= 0; i--) {
    const f = state.fleets[i];
    if (f.skirmishCooldown && f.skirmishCooldown > 0) {
      f.skirmishCooldown = Math.max(0, f.skirmishCooldown - dt);
    }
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

function updateDeepSpaceSkirmishes(state: GameState, _dt: number, sounds: SoundCue[]): void {
  if (state.fleets.length < 2) return;

  for (let i = 0; i < state.fleets.length; i++) {
    const a = state.fleets[i];
    if (a.hp <= 0 || (a.skirmishCooldown ?? 0) > 0) continue;
    for (let j = i + 1; j < state.fleets.length; j++) {
      const b = state.fleets[j];
      if (b.hp <= 0 || a.owner === b.owner || (b.skirmishCooldown ?? 0) > 0) continue;

      const treaty = getFactionTreaty(state, a.owner, b.owner);
      if (treaty !== 'war' && treaty !== 'hostile') continue;

      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (dist > 28) continue;

      // Cloaked fleets avoid accidental deep-space detection unless very close (<12u)
      if ((a.cloaked || b.cloaked) && dist > 12) continue;

      const atkA = SHIP_CLASS_LIST.reduce((acc, cls) => acc + (a.ships[cls] ?? 0) * SHIPS[cls].attack, 0);
      const atkB = SHIP_CLASS_LIST.reduce((acc, cls) => acc + (b.ships[cls] ?? 0) * SHIPS[cls].attack, 0);
      if (atkA <= 0 && atkB <= 0) continue;

      a.skirmishCooldown = 1.4;
      b.skirmishCooldown = 1.4;
      state.stats.deepSpaceSkirmishes = (state.stats.deepSpaceSkirmishes ?? 0) + 1;

      const dmgToB = Math.max(8, Math.round(atkA * 0.45));
      const dmgToA = Math.max(8, Math.round(atkB * 0.45));
      b.hp -= dmgToB;
      a.hp -= dmgToA;
      applyFleetHullAttrition(a);
      applyFleetHullAttrition(b);

      addEffect(state, {
        kind: 'laser',
        scope: 'sector',
        x: a.x,
        y: a.y,
        tx: b.x,
        ty: b.y,
        color: state.factions[a.owner].accent,
        radius: 6,
        duration: 0.35,
      });
      addEffect(state, {
        kind: 'laser',
        scope: 'sector',
        x: b.x,
        y: b.y,
        tx: a.x,
        ty: a.y,
        color: state.factions[b.owner].accent,
        radius: 6,
        duration: 0.35,
      });
      sounds.push('laser');

      if (a.hp <= 0 || totalShipsInBag(a.ships) <= 0) {
        addEffect(state, { kind: 'explosion', scope: 'sector', x: a.x, y: a.y, color: '#ff8a3d', radius: 14, duration: 0.6 });
        sounds.push('explosion');
      }
      if (b.hp <= 0 || totalShipsInBag(b.ships) <= 0) {
        addEffect(state, { kind: 'explosion', scope: 'sector', x: b.x, y: b.y, color: '#ff8a3d', radius: 14, duration: 0.6 });
        sounds.push('explosion');
      }
    }
  }

  for (let i = state.fleets.length - 1; i >= 0; i--) {
    if (state.fleets[i].hp <= 0 || totalShipsInBag(state.fleets[i].ships) <= 0) {
      state.fleets.splice(i, 1);
    }
  }
}

function applyFleetHullAttrition(flt: FleetInFlight): void {
  const maxHp = Math.max(1, flt.maxHp);
  const targetRatio = Math.max(0, flt.hp / maxHp);
  const currentShipHp = SHIP_CLASS_LIST.reduce((acc, cls) => acc + (flt.ships[cls] ?? 0) * SHIPS[cls].hp, 0);
  if (currentShipHp <= flt.hp + 25) return;

  // Destroy lightest escort ships first when hull ratio drops
  const lossOrder: ShipClass[] = ['scout', 'interceptor', 'bomber', 'assault_pod', 'freighter', 'colony_ship', 'frigate', 'cruiser'];
  let curHp = currentShipHp;
  for (const cls of lossOrder) {
    while ((flt.ships[cls] ?? 0) > 0 && curHp - SHIPS[cls].hp >= maxHp * targetRatio) {
      flt.ships[cls] -= 1;
      curHp -= SHIPS[cls].hp;
    }
  }
}

function resolveFleetArrival(
  state: GameState,
  fleet: FleetInFlight,
  target: Asteroid,
  sounds: SoundCue[]
): void {
  // 0. Cargo Shuttle delivery (and optional auto-return!)
  if (fleet.mission === 'cargo') {
    if (target.owner === fleet.owner) {
      let unloaded = 0;
      if (fleet.cargo) {
        for (const ore of ORE_LIST) {
          const amt = fleet.cargo[ore] ?? 0;
          if (amt > 0) {
            target.oreStock[ore] = Number((target.oreStock[ore] + amt).toFixed(2));
            unloaded += amt;
          }
        }
        syncFactionOreStock(state, fleet.owner);
      }
      for (const cls of SHIP_CLASS_LIST) {
        target.stationedShips[cls] = (target.stationedShips[cls] ?? 0) + (fleet.ships[cls] ?? 0);
      }
      if (fleet.owner === 'player' && unloaded > 0) {
        state.stats.oreShuttled = (state.stats.oreShuttled ?? 0) + Math.round(unloaded);
        sounds.push('complete');
      }

      // Auto-return empty freighter to its Exporter home rock
      if (fleet.returnAsteroidId && fleet.returnAsteroidId !== target.id) {
        const retAst = state.asteroids.find(
          (a) => a.id === fleet.returnAsteroidId && a.owner === fleet.owner
        );
        if (retAst && target.stationedShips.freighter >= fleet.ships.freighter && fleet.ships.freighter > 0) {
          dispatchFleet(state, target.id, retAst.id, 'reinforce', { freighter: fleet.ships.freighter }, fleet.owner);
        }
      }
      return;
    }
    // Destination lost — return to any owned colony
    const fallback = getFactionColonies(state, fleet.owner)[0];
    if (fallback) {
      for (const cls of SHIP_CLASS_LIST) {
        fallback.stationedShips[cls] += fleet.ships[cls] ?? 0;
      }
      if (fleet.cargo) {
        for (const ore of ORE_LIST) {
          fallback.oreStock[ore] += fleet.cargo[ore] ?? 0;
        }
        syncFactionOreStock(state, fleet.owner);
      }
    }
    return;
  }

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
      const home =
        state.asteroids.find((a) => a.id === fleet.fromAsteroidId && a.owner === 'player') ??
        getFactionColonies(state, 'player')[0];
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
      const combatShips = emptyShipBag();
      for (const cls of SHIP_CLASS_LIST) {
        if (cls === 'colony_ship' || cls === 'freighter') {
          target.stationedShips[cls] += fleet.ships[cls] ?? 0;
        } else {
          combatShips[cls] = fleet.ships[cls] ?? 0;
        }
      }
      if (totalShipsInBag(combatShips) > 0) {
        spawnBattleShips(state, ongoing, target, fleet.owner, combatShips, false);
      }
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

    for (const cls of SHIP_CLASS_LIST) {
      target.stationedShips[cls] = (target.stationedShips[cls] ?? 0) + (fleet.ships[cls] ?? 0);
    }
    if (fleet.owner === 'player' && !(fleet.ships.freighter > 0 && totalShipsInBag(fleet.ships) === fleet.ships.freighter)) {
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
      target.taxRate = 10;
      target.crimeLevel = 3;
      target.plagueTimer = 0;
      target.logisticsRole = 'exporter';
      // Starter construction kit delivered by Colony Transport
      target.oreStock.ferrite = Number((target.oreStock.ferrite + 16).toFixed(2));
      target.oreStock.silicate = Number((target.oreStock.silicate + 12).toFixed(2));
      target.oreStock.titanium = Number((target.oreStock.titanium + 6).toFixed(2));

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
      syncFactionOreStock(state, fleet.owner);

      for (const cls of SHIP_CLASS_LIST) {
        const qty = cls === 'colony_ship' ? Math.max(0, fleet.ships.colony_ship - 1) : fleet.ships[cls] ?? 0;
        target.stationedShips[cls] = (target.stationedShips[cls] ?? 0) + qty;
      }

      if (fleet.owner === 'player') {
        sounds.push('complete');
        pushAlert(
          state,
          'success',
          `Colony Established: ${target.name}`,
          'Command Hub, Solar Array, and Ore Mine deployed! Role set to Mining Exporter (station a Freighter to auto-haul ore).',
          { asteroidId: target.id }
        );
      }
      return;
    } else if (fleet.owner === 'player') {
      const home = getFactionColonies(state, 'player')[0];
      if (home) {
        for (const cls of SHIP_CLASS_LIST) {
          home.stationedShips[cls] += fleet.ships[cls] ?? 0;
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
      for (const cls of SHIP_CLASS_LIST) home.stationedShips[cls] += fleet.ships[cls] ?? 0;
    }
    return;
  }

  if (target.owner === fleet.owner) {
    for (const cls of SHIP_CLASS_LIST) target.stationedShips[cls] += fleet.ships[cls] ?? 0;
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

  const order: ShipClass[] = ['cruiser', 'frigate', 'bomber', 'assault_pod', 'interceptor', 'scout', 'colony_ship', 'freighter'];
  for (const cls of order) {
    const count = ships[cls] ?? 0;
    for (let i = 0; i < count; i++) {
      const theta = (spawnedIdx * 2.39996 + (isAttacker ? 0.3 : 0.5)) % (Math.PI * 2);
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
    spawnBattleShips(state, battle, target, fleet.owner, fleet.ships, true);
    if (fleet.owner === 'player') target.intelTimer = Math.max(target.intelTimer, 120);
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

    // Scramble defending warships into combat orbit (keep non-combat freighters/colony ships docked)
    const garrison = emptyShipBag();
    for (const cls of ['scout', 'interceptor', 'bomber', 'frigate', 'cruiser', 'assault_pod'] as ShipClass[]) {
      garrison[cls] = target.stationedShips[cls] ?? 0;
      target.stationedShips[cls] = 0;
    }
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
      dock.stationedShips[s.shipClass] = (dock.stationedShips[s.shipClass] ?? 0) + 1;
    }
  }
}

function updateBattles(state: GameState, dt: number, sounds: SoundCue[]): void {
  if (!state.battles || state.battles.length === 0) return;

  for (let bi = state.battles.length - 1; bi >= 0; bi--) {
    const battle = state.battles[bi];
    const target = state.asteroids.find((a) => a.id === battle.asteroidId);
    if (!target || target.owner === null) {
      returnBattleShipsToFaction(state, battle.ships, battle.attackerFaction);
      returnBattleShipsToFaction(state, battle.ships, battle.defenderFaction);
      state.battles.splice(bi, 1);
      continue;
    }

    battle.elapsedSeconds += dt;
    battle.shieldHitFlash = Math.max(0, battle.shieldHitFlash - dt * 2.4);

    if (battle.attackerFaction === 'player') {
      target.intelTimer = Math.max(target.intelTimer, 40);
    }

    for (let i = battle.beams.length - 1; i >= 0; i--) {
      battle.beams[i].age += dt;
      if (battle.beams[i].age >= battle.beams[i].duration) {
        battle.beams.splice(i, 1);
      }
    }

    const attackers = battle.ships.filter((s) => s.owner === battle.attackerFaction && s.hp > 0);
    const defenders = battle.ships.filter((s) => s.owner === battle.defenderFaction && s.hp > 0);
    const defenderBonus = getColonyAgentBonuses(state, target).combatMult;
    const attackerBonus = battle.attackerFaction === 'player' && hasAdvisor(state, 'tactician') ? 1.2 : 1.0;

    const center = (target.gridSize - 1) / 2;
    let playedLaserSound = false;

    // 1. Move ships in smooth orbital dogfight arcs
    for (const ship of battle.ships) {
      if (ship.hp <= 0) continue;
      const isAtk = ship.owner === battle.attackerFaction;
      const foes = isAtk ? defenders : attackers;

      let goalX = center;
      let goalY = center;
      let orbitRadius = isAtk ? 2.1 : 1.4;

      if (foes.length > 0) {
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
        const turret = target.buildings.find(
          (b) => (b.type === 'defense_laser' || b.type === 'flak_battery') && b.buildProgress >= 1
        );
        const hub = target.buildings.find((b) => b.type === 'command_hub');
        const bldTarget = turret ?? target.buildings.find((b) => b.type === 'shield_gen') ?? hub ?? target.buildings[0];
        goalX = bldTarget.x;
        goalY = bldTarget.y;
        orbitRadius = 1.6;
      }

      const dx = goalX - ship.x;
      const dy = goalY - ship.y;
      const dist = Math.max(0.05, Math.hypot(dx, dy));
      const nx = dx / dist;
      const ny = dy / dist;
      const dir = ship.orbitSeed >= 0 ? 1 : -1;
      const tx = -ny * dir;
      const ty = nx * dir;
      const radialPull = dist > orbitRadius ? 0.68 : dist < orbitRadius * 0.6 ? -0.55 : 0.08;

      const shipSpeed =
        ship.shipClass === 'scout'
          ? 2.1
          : ship.shipClass === 'interceptor'
            ? 1.75
            : ship.shipClass === 'bomber' || ship.shipClass === 'assault_pod'
              ? 1.25
              : ship.shipClass === 'frigate'
                ? 1.05
                : ship.shipClass === 'cruiser'
                  ? 0.82
                  : 0.95;

      const desiredVx = (nx * radialPull + tx * 0.85) * shipSpeed;
      const desiredVy = (ny * radialPull + ty * 0.85) * shipSpeed;
      const steer = Math.min(1, dt * 2.8);
      ship.vx += (desiredVx - ship.vx) * steer;
      ship.vy += (desiredVy - ship.vy) * steer;
      ship.x += ship.vx * dt;
      ship.y += ship.vy * dt;

      const curZ = ship.z ?? 54;
      const goalZ = ship.targetZ ?? 54;
      ship.z = curZ + (goalZ - curZ) * Math.min(1, dt * 1.65);

      const boundMin = -1.2;
      const boundMax = target.gridSize + 0.2;
      ship.x = Math.max(boundMin, Math.min(boundMax, ship.x));
      ship.y = Math.max(boundMin, Math.min(boundMax, ship.y));
      ship.angle = Math.atan2(ship.vy, ship.vx);

      // 2. Ship weapons fire
      ship.fireCooldown = Math.max(0, ship.fireCooldown - dt);
      if (ship.fireCooldown > 0) continue;

      const def = SHIPS[ship.shipClass];
      const baseFireDelay =
        ship.shipClass === 'cruiser'
          ? 2.8
          : ship.shipClass === 'frigate'
            ? 2.6
            : ship.shipClass === 'bomber'
              ? 2.5
              : ship.shipClass === 'interceptor'
                ? 2.0
                : 2.5;
      const baseDmg = Math.max(5, Math.round(def.attack * 0.46));
      const dmg = Math.round(baseDmg * (isAtk ? attackerBonus : defenderBonus));
      const beamColor = state.factions[ship.owner].accent || state.factions[ship.owner].color;

      if (foes.length > 0) {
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
          // Bombers are less accurate in ship-to-ship dogfights
          const airDmg = ship.shipClass === 'bomber' ? Math.round(dmg * 0.65) : dmg;
          victim.hp -= airDmg;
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
              radius: victim.shipClass === 'cruiser' ? 2.2 : victim.shipClass === 'frigate' ? 1.8 : 1.15,
              duration: 0.65,
            });
            sounds.push('explosion');
          }
        }
      } else if (isAtk && target.buildings.length > 0) {
        const targetBld =
          target.buildings.find((b) => (b.type === 'defense_laser' || b.type === 'flak_battery') && b.buildProgress >= 1) ??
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

          let remainingDmg = Math.round(dmg * (def.antiSurfaceBonus ?? 1.0));
          if (target.shieldCurrent > 0) {
            const absorbed = Math.min(target.shieldCurrent, remainingDmg);
            target.shieldCurrent = Math.max(0, Math.round(target.shieldCurrent - absorbed));
            remainingDmg = Math.max(0, Math.round(remainingDmg - absorbed));
            battle.shieldHitFlash = 1.0;
          }
          if (remainingDmg > 0) {
            if (targetBld.type === 'command_hub') {
              targetBld.hp = Math.max(Math.round(targetBld.maxHp * 0.35), targetBld.hp - remainingDmg);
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

    // 3. Surface Point-Defense Lasers & Flak Batteries fire upward at orbiting attackers!
    if (attackers.length > 0 && target.empStormTimer <= 0) {
      const powerRatio =
        target.powerConsumed <= 0
          ? 1
          : target.powerProduced >= target.powerConsumed
            ? 1
            : Math.max(0.25, target.powerProduced / target.powerConsumed);
      const activeTurrets = target.buildings.filter(
        (b) =>
          (b.type === 'defense_laser' || b.type === 'flak_battery') &&
          b.buildProgress >= 1 &&
          b.enabled &&
          b.cooldown <= 0 &&
          b.empDisabledTimer <= 0
      );
      for (const turret of activeTurrets) {
        const liveAtk = battle.ships.filter((s) => s.owner === battle.attackerFaction && s.hp > 0);
        if (liveAtk.length === 0) break;
        const isFlak = turret.type === 'flak_battery';
        liveAtk.sort((a, b) => Math.hypot(a.x - turret.x, a.y - turret.y) - Math.hypot(b.x - turret.x, b.y - turret.y));
        turret.cooldown = (isFlak ? 2.4 : 3.2) / (defenderBonus * Math.max(0.4, powerRatio));

        const hits = isFlak ? Math.min(2, liveAtk.length) : 1;
        for (let k = 0; k < hits; k++) {
          const victim = liveAtk[k];
          victim.hp -= Math.round((isFlak ? 20 : 22) * defenderBonus);
          battle.beams.push({
            fromX: turret.x,
            fromY: turret.y,
            fromZ: 18,
            toX: victim.x,
            toY: victim.y,
            toZ: victim.z ?? 54,
            color: isFlak ? '#fb923c' : '#ff5252',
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
              radius: victim.shipClass === 'cruiser' ? 2.2 : victim.shipClass === 'frigate' ? 1.8 : 1.15,
              duration: 0.65,
            });
            sounds.push('explosion');
          }
        }
      }
    }

    battle.ships = battle.ships.filter((s) => s.hp > 0);

    const remainingAttackers = battle.ships.filter((s) => s.owner === battle.attackerFaction);
    const remainingDefenders = battle.ships.filter((s) => s.owner === battle.defenderFaction);
    const remainingTurrets = target.buildings.filter(
      (b) => (b.type === 'defense_laser' || b.type === 'flak_battery') && b.buildProgress >= 1 && b.enabled
    );
    const hub = target.buildings.find((b) => b.type === 'command_hub');

    // 4. Battle End Conditions
    if (remainingAttackers.length === 0) {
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
      remainingTurrets.length === 0 &&
      target.shieldCurrent <= 0 &&
      (!hub || hub.hp <= hub.maxHp * 0.62 || battle.elapsedSeconds >= 18);

    if (defensesBroken) {
      const hasBarracks = target.buildings.some(
        (b) => b.type === 'troop_barracks' && b.buildProgress >= 1 && b.enabled
      );
      const hasMarines = remainingAttackers.some((s) => s.shipClass === 'assault_pod');
      const canCaptureIntact = hasMarines || !hasBarracks;

      if (!canCaptureIntact) {
        // Fortified by Marine Barracks without Assault Pods -> orbital victory destroys colony instead of capturing!
        returnBattleShipsToFaction(state, remainingAttackers, battle.attackerFaction);
        state.battles.splice(bi, 1);
        destroyColony(state, target, battle.attackerFaction, sounds);
        if (battle.attackerFaction === 'player') {
          pushAlert(
            state,
            'warning',
            `${target.name} Razed (No Marines)`,
            'Enemy Marine Barracks prevented boarding — bring Marine Assault Pods (MAR) to capture fortified colonies intact!',
            { asteroidId: target.id }
          );
        }
        continue;
      }

      const prevOwner = battle.defenderFaction;
      target.owner = battle.attackerFaction;
      target.shieldCurrent = 0;
      target.morale = 48;
      target.crimeLevel = 18;
      target.thrusterTarget = null;
      target.shipQueue = [];
      target.missileQueue = [];
      target.logisticsRole = 'exporter';
      returnBattleShipsToFaction(state, remainingAttackers, battle.attackerFaction, target);

      if (battle.attackerFaction === 'player') {
        target.scannedByPlayer = true;
        target.intelTimer = 99999;
        state.stats.enemyColoniesCaptured += 1;
      }
      recomputeColonyStats(target);
      syncFactionOreStock(state, prevOwner);
      syncFactionOreStock(state, battle.attackerFaction);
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

      if (battle.attackerFaction === 'player' || prevOwner === 'player') {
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
      } else {
        pushAlert(
          state,
          'info',
          `Sector News: ${target.name} Falls`,
          `${state.factions[battle.attackerFaction].name} captured ${target.name} from ${state.factions[prevOwner].name}!`,
          { asteroidId: target.id }
        );
      }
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
    if (!f || !f.alive) continue;

    const colonies = getFactionColonies(state, fid);
    if (colonies.length === 0) {
      f.alive = false;
      continue;
    }

    // Periodic ore liquidation on AI colonies so AI stays solvent
    if (daysElapsed > 0) {
      for (const col of colonies) {
        for (const ore of ORE_LIST) {
          if ((col.oreStock[ore] ?? 0) > 36) {
            const sellAmt = Math.floor(col.oreStock[ore] - 24);
            col.oreStock[ore] -= sellAmt;
            f.credits += Math.round(sellAmt * state.market.prices[ore] * 0.85);
          }
        }
      }
      syncFactionOreStock(state, fid);

      if (f.personality === 'raider' && f.treatyWithPlayer !== 'alliance' && f.treatyWithPlayer !== 'non_aggression') {
        setFactionRelation(state, 'player', fid, -0.15 * diffAggro * daysElapsed);
      } else if (f.personality === 'mercantile' && f.treatyWithPlayer !== 'war') {
        setFactionRelation(state, 'player', fid, 0.08 * daysElapsed);
      }
    }

    f.aiActionTimer -= dt;
    if (f.aiActionTimer > 0) continue;
    f.aiActionTimer = (48 + Math.random() * 32) / diffAggro;

    const primary = colonies[Math.floor(Math.random() * colonies.length)];

    // 1. Unlock a blueprint if rich
    const desiredBps: BlueprintId[] = [
      'fusion_reactor',
      'ore_refinery',
      'shield_gen',
      'sensor_array',
      'emp_warhead',
      'frigate_hull',
      'bomber_hull',
      'troop_barracks',
      'flak_battery',
      'cruiser_hull',
      'heavy_chassis',
    ];
    for (const bp of desiredBps) {
      if (!f.blueprints.includes(bp) && f.credits > BLUEPRINTS[bp].costCredits + 550) {
        f.credits -= BLUEPRINTS[bp].costCredits;
        f.blueprints.push(bp);
        break;
      }
    }

    // 2. Colony infrastructure AI
    aiBuildOnColony(state, primary, fid);

    // 3. Produce ships & missiles
    const wantColonyShip =
      colonies.length < (f.personality === 'hive' ? 6 : 4) &&
      primary.stationedShips.colony_ship === 0 &&
      primary.shipQueue.length === 0;

    if (wantColonyShip) {
      queueShip(state, primary.id, 'colony_ship', fid);
    } else if (primary.shipQueue.length < 2 && f.credits > 420) {
      let cls: ShipClass = 'interceptor';
      const hasBarracks = primary.buildings.some((b) => b.type === 'troop_barracks' && b.buildProgress >= 1);
      if (hasBarracks && primary.stationedShips.assault_pod < 1 && Math.random() < 0.35) {
        cls = 'assault_pod';
      } else if (f.blueprints.includes('cruiser_hull') && Math.random() < 0.25) {
        cls = 'cruiser';
      } else if (f.blueprints.includes('frigate_hull') && Math.random() < 0.4) {
        cls = 'frigate';
      } else if (f.blueprints.includes('bomber_hull') && Math.random() < 0.35) {
        cls = 'bomber';
      }
      queueShip(state, primary.id, cls, fid);
    }

    if (primary.missileQueue.length < 2 && f.credits > 360) {
      let warhead: WarheadType = 'standard';
      if (f.personality === 'xenobio' && f.blueprints.includes('bio_warhead') && Math.random() < 0.4) {
        warhead = 'bio_plague';
      } else if (f.personality === 'industrial' && f.blueprints.includes('seismic_warhead') && Math.random() < 0.4) {
        warhead = 'seismic';
      } else if (f.blueprints.includes('emp_warhead') && Math.random() < 0.35) {
        warhead = 'emp';
      } else if (f.blueprints.includes('cluster_warhead') && Math.random() < 0.35) {
        warhead = 'cluster';
      }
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

    // 5. AI-vs-AI Diplomacy & Wars (living sector politics!)
    const otherAis = AI_FACTION_IDS.filter((other) => other !== fid && state.factions[other]?.alive);
    if (otherAis.length > 0 && state.stardateDay > 16 && Math.random() < 0.25) {
      const peer = otherAis[Math.floor(Math.random() * otherAis.length)];
      const rel = getFactionRelation(state, fid, peer);
      const treaty = getFactionTreaty(state, fid, peer);

      if (treaty !== 'war' && rel <= -35 && (f.personality === 'raider' || f.personality === 'industrial' || Math.random() < 0.35)) {
        setFactionTreaty(state, fid, peer, 'war');
        pushAlert(
          state,
          'info',
          `Sector News: Alien War!`,
          `${f.name} declared war on ${state.factions[peer].name}!`,
          { factionId: fid }
        );
      } else if (treaty === 'neutral' && rel >= 20 && Math.random() < 0.3) {
        setFactionTreaty(state, fid, peer, 'trade');
        pushAlert(
          state,
          'info',
          `Sector News: Alien Trade Pact`,
          `${f.name} and ${state.factions[peer].name} signed a Trade Pact.`,
          { factionId: fid }
        );
      } else if (treaty === 'war') {
        const peerCols = getFactionColonies(state, peer);
        if (peerCols.length > 0) {
          const target = peerCols.sort(
            (a, b) => Math.hypot(a.x - primary.x, a.y - primary.y) - Math.hypot(b.x - primary.x, b.y - primary.y)
          )[0];
          const availWh = WARHEAD_LIST.find((w) => (primary.missiles[w] ?? 0) > 0);
          if (availWh && Math.random() < 0.45) {
            const chassis: MissileChassis = f.blueprints.includes('heavy_chassis') ? 'long_range' : 'standard';
            launchMissile(state, primary.id, target.id, availWh, fid, chassis);
          }
          const strikeCount =
            primary.stationedShips.interceptor +
            primary.stationedShips.bomber * 2 +
            primary.stationedShips.frigate * 2 +
            primary.stationedShips.cruiser * 4;
          if (strikeCount >= 4 && Math.random() < 0.4) {
            dispatchFleet(
              state,
              primary.id,
              target.id,
              'attack',
              {
                interceptor: Math.max(0, primary.stationedShips.interceptor - 1),
                bomber: primary.stationedShips.bomber,
                frigate: primary.stationedShips.frigate,
                cruiser: primary.stationedShips.cruiser,
                assault_pod: primary.stationedShips.assault_pod,
              },
              fid
            );
          }
        }
      }
    }

    // 6. Player Diplomacy & Hostilities
    const playerColonies = getFactionColonies(state, 'player');
    if (playerColonies.length === 0) continue;

    if (f.treatyWithPlayer !== 'war' && f.treatyCooldownDays <= 0) {
      if (
        (f.personality === 'mercantile' || f.personality === 'xenobio') &&
        f.treatyWithPlayer === 'neutral' &&
        f.relationToPlayer >= 10 &&
        Math.random() < 0.35
      ) {
        f.treatyCooldownDays = 55;
        state.diplomaticInbox.unshift({
          id: allocId(state, 'msg'),
          from: fid,
          day: state.stardateDay,
          kind: 'offer_trade',
          text: `${f.name} proposes a formal Trade Pact. Mutual tariffs drop and alien tech exchange opens.`,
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
        state.stardateDay > 14 &&
        Math.random() < 0.25 * diffAggro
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
        setFactionTreaty(state, 'player', fid, 'war');
        state.diplomaticInbox.unshift({
          id: allocId(state, 'msg'),
          from: fid,
          day: state.stardateDay,
          kind: 'war_declared',
          text: `${f.name} has formally declared war on TetraCorp operations in ${state.sectorName}!`,
          resolved: true,
        });
        sounds.push('alert');
        pushAlert(state, 'danger', `${f.name} Declared War!`, 'Prepare colony shields, sensors, and point-defense!', {
          factionId: fid,
          autoPauseKind: 'danger',
        });
      }
    }

    // 7. Vexari shadow espionage against player
    f.spyCooldown -= dt * 3;
    if (
      f.personality === 'shadow' &&
      f.spyCooldown <= 0 &&
      f.treatyWithPlayer !== 'alliance' &&
      state.stardateDay > 20 &&
      Math.random() < 0.22 * diffAggro
    ) {
      f.spyCooldown = 200;
      const target = playerColonies[Math.floor(Math.random() * playerColonies.length)];
      const hasCounter =
        target.buildings.some((b) => (b.type === 'spy_uplink' || b.type === 'security_hq') && b.buildProgress >= 1 && b.enabled);
      if (hasCounter && Math.random() < 0.6) {
        pushAlert(
          state,
          'success',
          'Enemy Spy Thwarted!',
          `Counter-intel on ${target.name} neutralized a covert ${f.name} infiltrator.`,
          { asteroidId: target.id, factionId: fid }
        );
      } else {
        target.empStormTimer = Math.max(target.empStormTimer, 36);
        target.shieldCurrent = Math.round(target.shieldCurrent * 0.4);
        sounds.push('alert');
        pushAlert(
          state,
          'warning',
          'Covert Sabotage Detected!',
          `Suspected ${f.name} agents disrupted power & shields on ${target.name} for 36s.`,
          { asteroidId: target.id, factionId: fid }
        );
      }
    }

    // 8. Military strikes against player when at war
    if (f.treatyWithPlayer === 'war') {
      const target = playerColonies
        .slice()
        .sort((a, b) => Math.hypot(a.x - primary.x, a.y - primary.y) - Math.hypot(b.x - primary.x, b.y - primary.y))[0];

      const availableWarhead = (['emp', 'bio_plague', 'seismic', 'cluster', 'standard'] as WarheadType[]).find(
        (w) => (primary.missiles[w] ?? 0) > 0
      );
      if (availableWarhead && Math.random() < 0.55 * diffAggro) {
        const chassis: MissileChassis = f.blueprints.includes('stealth_chassis')
          ? 'stealth'
          : f.blueprints.includes('heavy_chassis')
            ? 'long_range'
            : 'standard';
        const res = launchMissile(state, primary.id, target.id, availableWarhead, fid, chassis);
        if (res.ok) sounds.push('alert');
      }

      const strikeCount =
        primary.stationedShips.interceptor +
        primary.stationedShips.bomber * 2 +
        primary.stationedShips.frigate * 2 +
        primary.stationedShips.cruiser * 4;
      if (strikeCount >= 4 && Math.random() < 0.45 * diffAggro) {
        const res = dispatchFleet(
          state,
          primary.id,
          target.id,
          'attack',
          {
            interceptor: Math.max(0, primary.stationedShips.interceptor - 1),
            bomber: primary.stationedShips.bomber,
            frigate: primary.stationedShips.frigate,
            cruiser: primary.stationedShips.cruiser,
            assault_pod: primary.stationedShips.assault_pod,
          },
          fid
        );
        if (res.ok) sounds.push('alert');
      }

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
  } else if ((ast.plagueTimer ?? 0) > 0 && !ast.buildings.some((b) => b.type === 'medical_bay')) {
    desired = 'medical_bay';
  } else if ((ast.crimeLevel ?? 0) > 35 && !ast.buildings.some((b) => b.type === 'security_hq')) {
    desired = 'security_hq';
  } else if (ast.buildings.filter((b) => b.type === 'ore_mine' || b.type === 'deep_drill').length < 2) {
    desired = f.blueprints.includes('deep_drill') ? 'deep_drill' : 'ore_mine';
  } else if (totalOreInBag(ast.oreStock) > ast.oreCapacity * 0.85 && !ast.buildings.some((b) => b.type === 'ore_silo')) {
    desired = 'ore_silo';
  } else if (ast.buildings.filter((b) => b.type === 'defense_laser' || b.type === 'flak_battery').length < 2) {
    desired = f.blueprints.includes('flak_battery') ? 'flak_battery' : 'defense_laser';
  } else if (f.blueprints.includes('shield_gen') && !ast.buildings.some((b) => b.type === 'shield_gen')) {
    desired = 'shield_gen';
  } else if (f.blueprints.includes('troop_barracks') && !ast.buildings.some((b) => b.type === 'troop_barracks')) {
    desired = 'troop_barracks';
  } else if (!ast.buildings.some((b) => b.type === 'missile_silo')) {
    desired = 'missile_silo';
  } else if (!ast.buildings.some((b) => b.type === 'shipyard')) {
    desired = 'shipyard';
  } else if (ast.buildings.filter((b) => b.type === 'habitat_dome').length < 2) {
    desired = 'habitat_dome';
  }

  if (!desired) return;
  const tile =
    desired === 'ore_mine' || desired === 'deep_drill'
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

  const hostilesOrUnallied = AI_FACTION_IDS.filter((fid) => {
    const f = state.factions[fid];
    return f?.alive && f.treatyWithPlayer !== 'alliance';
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
