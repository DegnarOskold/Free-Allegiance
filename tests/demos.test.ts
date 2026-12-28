import { describe, expect, it } from 'vitest';
import { emptyMissileBag } from '../src/data/catalog';
import {
  assignAgent,
  buyBlueprint,
  dispatchCargoShuttle,
  dispatchFleet,
  executeEspionage,
  hireAdvisor,
  hireAgent,
  launchMissile,
  launchMissileWave,
  placeBuilding,
  queueShip,
  respondDiplomaticMessage,
  sellOre,
  sendDiplomaticProposal,
  setAsteroidThrusterTarget,
  setColonyLogisticsRole,
  tradeWithAlien,
} from '../src/engine/commands';
import {
  DEMO_CATALOG,
  createDemoScenario,
  evaluateDemoSession,
  type DemoUiContext,
} from '../src/engine/demos';
import { createNewGame } from '../src/engine/generator';
import {
  AUTOSAVE_SLOT,
  getCompletedDemos,
  loadGameFromSlot,
  markDemoCompleted,
  resetCompletedDemos,
  saveGameToSlot,
  type StorageLike,
} from '../src/engine/saveSystem';
import { tickGame } from '../src/engine/simulation';
import type { Asteroid, GameState } from '../src/types/game';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function advanceSeconds(state: GameState, seconds: number, step = 0.1): void {
  const steps = Math.ceil(seconds / step);
  for (let i = 0; i < steps; i++) {
    tickGame(state, step);
  }
}

function findOpenTile(ast: Asteroid, preferVein = false): { x: number; y: number } {
  if (preferVein) {
    const vein = ast.tiles.find((t) => t.terrain === 'vein' && t.buildingId === null);
    if (vein) return { x: vein.x, y: vein.y };
  }
  const rock = ast.tiles.find((t) => (t.terrain === 'rock' || t.terrain === 'vein') && t.buildingId === null);
  if (!rock) throw new Error(`No open tile on ${ast.name}`);
  return { x: rock.x, y: rock.y };
}

function defaultUi(tab: DemoUiContext['activeTab'] = 'sector', astId: string | null = null): DemoUiContext {
  return { activeTab: tab, selectedAsteroidId: astId, colonyAsteroidId: astId };
}

describe('Free Allegiance — 14 Standalone Interactive Training Demos', () => {
  it('registers all 14 distinct demos across 5 groups and starts each paused with Briefing open', () => {
    expect(DEMO_CATALOG.length).toBe(14);
    const ids = new Set(DEMO_CATALOG.map((d) => d.id));
    expect(ids.size).toBe(14);

    for (const def of DEMO_CATALOG) {
      const { state, session } = createDemoScenario(def.id);
      expect(state.isDemoMode).toBe(true);
      expect(state.speed).toBe(0);
      expect(session.briefingOpen).toBe(true);
      expect(session.status).toBe('playing');

      const initialEval = evaluateDemoSession(state, session, defaultUi(def.defaultTab, session.primaryAsteroidId));
      expect(initialEval.status).toBe('playing');
      expect(initialEval.tasks.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('Demo 1 (colony_mining): enforces Pause -> Place Mine -> Fast-Forward -> Finish Mine -> Resume 1x -> Finish Refinery', () => {
    const { state, session } = createDemoScenario('colony_mining');
    session.briefingOpen = false;
    state.speed = 1;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;

    let ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'surface')?.done).toBe(true);
    expect(ev.tasks.find((t) => t.id === 'pause')?.done).toBe(false);

    state.speed = 0;
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'pause')?.done).toBe(true);

    const veinTile = findOpenTile(home, true);
    expect(placeBuilding(state, home.id, 'ore_mine', veinTile.x, veinTile.y).ok).toBe(true);
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'vein_mine')?.done).toBe(false);
    expect(ev.tasks.find((t) => t.id === 'fast_forward')?.done).toBe(false);

    // Fast-forward (16x) while Mine builds (56s / 16x = 3.5s real time)
    state.speed = 16;
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'fast_forward')?.done).toBe(true);
    advanceSeconds(state, 5);

    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'vein_mine')?.done).toBe(true);
    expect(ev.tasks.find((t) => t.id === 'resume_normal')?.done).toBe(false);

    state.speed = 1;
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'resume_normal')?.done).toBe(true);

    const refTile = findOpenTile(home, false);
    expect(placeBuilding(state, home.id, 'ore_refinery', refTile.x, refTile.y).ok).toBe(true);
    expect(evaluateDemoSession(state, session, defaultUi('colony', home.id)).status).toBe('playing');

    state.speed = 16;
    advanceSeconds(state, 6);
    const res = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(res.status).toBe('completed');
    expect(res.tasks.every((t) => t.done)).toBe(true);
  });

  it('Demo 2 (colony_crisis): rescues brownout, food shortage, and damaged Habitat Dome using Repair Facility auto-repair', () => {
    const { state, session } = createDemoScenario('colony_crisis');
    session.briefingOpen = false;
    state.speed = 8;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;

    expect(home.powerProduced).toBeLessThan(home.powerConsumed);
    expect(home.foodProduced).toBeLessThan(home.population);
    const damagedHab = home.buildings.find((b) => b.hp < b.maxHp)!;
    expect(damagedHab).toBeTruthy();

    const t1 = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'solar_array', t1.x, t1.y).ok).toBe(true);
    const t2 = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'hydro_farm', t2.x, t2.y).ok).toBe(true);
    const t3 = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'repair_bay', t3.x, t3.y).ok).toBe(true);

    expect(evaluateDemoSession(state, session, defaultUi('colony', home.id)).status).toBe('playing');

    // After Repair Facility finishes (~6.5s at 8x), Habitat is still being repaired -> must remain playing
    advanceSeconds(state, 7);
    expect(damagedHab.hp).toBeLessThan(damagedHab.maxHp);
    expect(evaluateDemoSession(state, session, defaultUi('colony', home.id)).status).toBe('playing');

    advanceSeconds(state, 18);
    expect(damagedHab.hp).toBe(damagedHab.maxHp);
    const res = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 3 (scout_colonize): sends Scout Probe to scan rock then dispatches Colony Transport to claim it', () => {
    const { state, session } = createDemoScenario('scout_colonize');
    session.briefingOpen = false;
    state.speed = 8;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const target = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;
    expect(target.scannedByPlayer).toBe(false);

    expect(dispatchFleet(state, home.id, target.id, 'scout', { scout: 1 }).ok).toBe(true);
    advanceSeconds(state, 5);
    expect(target.scannedByPlayer).toBe(true);

    expect(dispatchFleet(state, home.id, target.id, 'colonize', { colony_ship: 1, interceptor: 1 }).ok).toBe(true);
    advanceSeconds(state, 8);
    expect(target.owner).toBe('player');

    const res = evaluateDemoSession(state, session, defaultUi('sector', target.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 4 (tetracorp_economy): licenses Blueprint, recruits Physical Agent, sells ore, and finishes building Trade Relay', () => {
    const { state, session } = createDemoScenario('tetracorp_economy');
    session.briefingOpen = false;
    state.speed = 16;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;

    expect(buyBlueprint(state, 'fusion_reactor').ok).toBe(true);
    expect(hireAdvisor(state, 'engineer').ok).toBe(true);
    expect(sellOre(state, 'ferrite', 20).ok).toBe(true);
    const t = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'trade_beacon', t.x, t.y).ok).toBe(true);

    expect(evaluateDemoSession(state, session, defaultUi('colony', home.id)).status).toBe('playing');

    advanceSeconds(state, 6);
    const res = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 5 (fleet_management): builds a warship to completion AND transfers reinforcements to Beta-Frontier', () => {
    const { state, session } = createDemoScenario('fleet_management');
    session.briefingOpen = false;
    state.speed = 8;
    const alpha = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const beta = state.asteroids.find((a) => a.id === session.secondaryAsteroidId)!;

    expect(queueShip(state, alpha.id, 'interceptor').ok).toBe(true);
    expect(
      dispatchFleet(state, alpha.id, beta.id, 'reinforce', {
        interceptor: alpha.stationedShips.interceptor,
        frigate: alpha.stationedShips.frigate,
      }).ok
    ).toBe(true);

    // Reinforcements dock (~32s / 8x = 4s), but Interceptor takes 76s (~9.5s at 8x) -> must NOT finish early!
    advanceSeconds(state, 5);
    expect(beta.stationedShips.interceptor + beta.stationedShips.frigate).toBeGreaterThan(0);
    expect(state.stats.shipsBuilt).toBe(0);
    expect(evaluateDemoSession(state, session, defaultUi('sector', beta.id)).status).toBe('playing');

    advanceSeconds(state, 8);
    expect(state.stats.shipsBuilt).toBe(1);
    const res = evaluateDemoSession(state, session, defaultUi('sector', beta.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 6 (fleet_assault): launches strike wing, fights live orbital battle, and captures Brak-Outpost intact', () => {
    const { state, session } = createDemoScenario('fleet_assault');
    session.briefingOpen = false;
    state.speed = 8;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const brak = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    expect(
      dispatchFleet(state, home.id, brak.id, 'attack', {
        interceptor: home.stationedShips.interceptor,
        bomber: home.stationedShips.bomber,
        frigate: home.stationedShips.frigate,
        assault_pod: home.stationedShips.assault_pod,
      }).ok
    ).toBe(true);

    let sawLiveBattle = false;
    for (let i = 0; i < 200; i++) {
      tickGame(state, 0.1);
      if (state.battles.length > 0) sawLiveBattle = true;
      if (brak.owner === 'player') break;
    }
    expect(sawLiveBattle).toBe(true);
    expect(brak.owner).toBe('player');

    const res = evaluateDemoSession(state, session, defaultUi('colony', brak.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 7 (missile_warfare): opens with EMP to strip shields/lasers then lands Nuclear follow-up strike', () => {
    const { state, session } = createDemoScenario('missile_warfare');
    session.briefingOpen = false;
    state.speed = 8;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const mauna = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    expect(launchMissile(state, home.id, mauna.id, 'emp', 'player').ok).toBe(true);
    expect(launchMissile(state, home.id, mauna.id, 'emp', 'player').ok).toBe(true);
    advanceSeconds(state, 6);
    evaluateDemoSession(state, session, defaultUi('sector', mauna.id));
    expect(session.flags.empHit).toBe(true);

    expect(launchMissile(state, home.id, mauna.id, 'nuclear', 'player').ok).toBe(true);
    advanceSeconds(state, 8);

    const res = evaluateDemoSession(state, session, defaultUi('sector', mauna.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 7 (missile_warfare) failure check: triggers Drill Failed when out of missiles and credits', () => {
    const { state, session } = createDemoScenario('missile_warfare');
    session.briefingOpen = false;
    state.speed = 1;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    home.missiles = emptyMissileBag();
    state.factions.player.credits = 50;

    const res = evaluateDemoSession(state, session, defaultUi('sector', home.id));
    expect(res.status).toBe('failed');
    expect(res.failReason).toContain('Out of missiles');
  });

  it('Demo 8 (missile_defense): deploys Laser + Shield to survive inbound 3-missile salvo, and fails if left undefended', () => {
    const passRun = createDemoScenario('missile_defense');
    passRun.session.briefingOpen = false;
    passRun.state.speed = 8;
    const home = passRun.state.asteroids.find((a) => a.id === passRun.session.primaryAsteroidId)!;
    const t1 = findOpenTile(home);
    expect(placeBuilding(passRun.state, home.id, 'defense_laser', t1.x, t1.y).ok).toBe(true);
    const t2 = findOpenTile(home);
    expect(placeBuilding(passRun.state, home.id, 'shield_gen', t2.x, t2.y).ok).toBe(true);

    advanceSeconds(passRun.state, 28);
    const passRes = evaluateDemoSession(passRun.state, passRun.session, defaultUi('colony', home.id));
    expect(passRes.status).toBe('completed');

    const failRun = createDemoScenario('missile_defense');
    failRun.session.briefingOpen = false;
    failRun.state.speed = 8;
    advanceSeconds(failRun.state, 28);
    const failRes = evaluateDemoSession(
      failRun.state,
      failRun.session,
      defaultUi('colony', failRun.session.primaryAsteroidId)
    );
    expect(failRes.status).toBe('failed');
    expect(failRes.failReason).toBeTruthy();
  });

  it('Demo 9 (fleet_defense): reinforces Frontier-Rock to repel Mauna raid in live battle, and fails if left unreinforced', () => {
    const passRun = createDemoScenario('fleet_defense');
    passRun.session.briefingOpen = false;
    passRun.state.speed = 8;
    const mainYard = passRun.state.asteroids.find((a) => a.id === passRun.session.primaryAsteroidId)!;
    const frontier = passRun.state.asteroids.find((a) => a.id === passRun.session.secondaryAsteroidId)!;

    expect(
      dispatchFleet(passRun.state, mainYard.id, frontier.id, 'reinforce', {
        interceptor: mainYard.stationedShips.interceptor,
        frigate: mainYard.stationedShips.frigate,
      }).ok
    ).toBe(true);

    advanceSeconds(passRun.state, 15);
    expect(passRun.state.battles.length).toBe(1);
    expect(passRun.state.speed).toBe(0);

    passRun.state.speed = 8;
    advanceSeconds(passRun.state, 15);
    expect(frontier.owner).toBe('player');
    expect(passRun.state.battles.length).toBe(0);
    const passRes = evaluateDemoSession(passRun.state, passRun.session, defaultUi('sector', frontier.id));
    expect(passRes.status).toBe('completed');

    const failRun = createDemoScenario('fleet_defense');
    failRun.session.briefingOpen = false;
    failRun.state.speed = 8;
    const undefendedFrontier = failRun.state.asteroids.find((a) => a.id === failRun.session.secondaryAsteroidId)!;
    advanceSeconds(failRun.state, 15);
    expect(failRun.state.battles.length).toBe(1);
    failRun.state.speed = 8;
    advanceSeconds(failRun.state, 20);
    expect(undefendedFrontier.owner).toBe('mauna');
    const failRes = evaluateDemoSession(failRun.state, failRun.session, defaultUi('sector', undefendedFrontier.id));
    expect(failRes.status).toBe('failed');
    expect(failRes.failReason).toContain('captured');
  });

  it('Demo 10 (diplomacy_espionage): acknowledges Rigellian hail, proposes Trade Pact, and runs Recon + Sabotage on Vex-Shadow', () => {
    const { state, session } = createDemoScenario('diplomacy_espionage');
    session.briefingOpen = false;
    state.speed = 1;
    const vex = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    const greeting = state.diplomaticInbox[0];
    expect(respondDiplomaticMessage(state, greeting.id, true).ok).toBe(true);
    expect(sendDiplomaticProposal(state, 'rigellian', 'trade').ok).toBe(true);
    expect(executeEspionage(state, vex.id, 'recon').ok).toBe(true);
    expect(executeEspionage(state, vex.id, 'sabotage_power').ok).toBe(true);

    const res = evaluateDemoSession(state, session, defaultUi('diplomacy', vex.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 11 (asteroid_engines): builds Mass-Driver Engine, sets thruster vector, and rams Brak-Target', () => {
    const { state, session } = createDemoScenario('asteroid_engines');
    session.briefingOpen = false;
    state.speed = 16;
    const rammer = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const brak = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    const tile = findOpenTile(rammer);
    expect(placeBuilding(state, rammer.id, 'asteroid_engine', tile.x, tile.y).ok).toBe(true);
    advanceSeconds(state, 8);

    expect(setAsteroidThrusterTarget(state, rammer.id, brak.x + 120, brak.y).ok).toBe(true);
    advanceSeconds(state, 10);

    expect(state.stats.asteroidImpacts).toBeGreaterThanOrEqual(1);
    const res = evaluateDemoSession(state, session, defaultUi('sector', rammer.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 12 (ore_logistics): builds Ore Storage Silo, sets EXPORTER/DEPOT roles, and delivers ore via Cargo Freighter', () => {
    const { state, session } = createDemoScenario('ore_logistics');
    session.briefingOpen = false;
    state.speed = 16;
    const depot = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const miner = state.asteroids.find((a) => a.id === session.secondaryAsteroidId)!;

    const tile = findOpenTile(depot);
    expect(placeBuilding(state, depot.id, 'ore_silo', tile.x, tile.y).ok).toBe(true);
    expect(setColonyLogisticsRole(state, depot.id, 'depot').ok).toBe(true);
    expect(setColonyLogisticsRole(state, miner.id, 'exporter').ok).toBe(true);
    expect(dispatchCargoShuttle(state, miner.id, depot.id, { ferrite: 30 }).ok).toBe(true);

    advanceSeconds(state, 8);
    const res = evaluateDemoSession(state, session, defaultUi('sector', depot.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 13 (sensors_stealth): builds Deep-Space Sensor Array to unmask cloaked contact and fires Heavy Long-Range missile', () => {
    const { state, session } = createDemoScenario('sensors_stealth');
    session.briefingOpen = false;
    state.speed = 16;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const krell = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    // Cloaked contact starts hidden outside hub radar!
    const preEval = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(preEval.tasks.find((t) => t.id === 'detect')?.done).toBe(false);

    const tile = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'sensor_array', tile.x, tile.y).ok).toBe(true);
    advanceSeconds(state, 6);

    const midEval = evaluateDemoSession(state, session, defaultUi('sector', home.id));
    expect(midEval.tasks.find((t) => t.id === 'sensor')?.done).toBe(true);
    expect(midEval.tasks.find((t) => t.id === 'detect')?.done).toBe(true);

    expect(launchMissileWave(state, home.id, krell.id, { seismic: 1 }, 'player', 'long_range').ok).toBe(true);
    const res = evaluateDemoSession(state, session, defaultUi('sector', krell.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 14 (agents_trade): recruits Physical Agent, transfers them to another colony, and barters ores with Zephyri', () => {
    const { state, session } = createDemoScenario('agents_trade');
    session.briefingOpen = false;
    state.speed = 1;
    const outpost = state.asteroids.find((a) => a.id === session.secondaryAsteroidId)!;
    const agent = state.agents.find((a) => a.status === 'available')!;

    expect(hireAgent(state, agent.id).ok).toBe(true);
    expect(assignAgent(state, agent.id, outpost.id).ok).toBe(true);
    expect(tradeWithAlien(state, 'zephyri', 'sell', 'ferrite', 10).ok).toBe(true);

    const res = evaluateDemoSession(state, session, defaultUi('diplomacy', session.targetAsteroidId));
    expect(res.status).toBe('completed');
  });

  it('keeps campaign saves isolated from demo ticks and persists completed drill badges separately', () => {
    const storage = createMemoryStorage();

    const campaign = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 4242 });
    campaign.stardateDay = 15;
    saveGameToSlot(campaign, AUTOSAVE_SLOT, 'Autosave', storage);

    const { state: demoState } = createDemoScenario('colony_mining');
    demoState.speed = 4;
    let autosaveTriggered = false;
    for (let i = 0; i < 400; i++) {
      const t = tickGame(demoState, 0.1);
      if (t.autosaveDue) autosaveTriggered = true;
    }
    expect(autosaveTriggered).toBe(false);

    const reloaded = loadGameFromSlot(AUTOSAVE_SLOT, storage);
    expect(reloaded.ok).toBe(true);
    expect(reloaded.state?.sectorName).toBe(campaign.sectorName);
    expect(reloaded.state?.stardateDay).toBe(15);

    expect(getCompletedDemos(storage)).toEqual([]);
    markDemoCompleted('colony_mining', storage);
    markDemoCompleted('fleet_defense', storage);
    markDemoCompleted('colony_mining', storage);
    expect(getCompletedDemos(storage)).toEqual(['colony_mining', 'fleet_defense']);
    resetCompletedDemos(storage);
    expect(getCompletedDemos(storage)).toEqual([]);
  });
});

