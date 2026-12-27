import { describe, expect, it } from 'vitest';
import {
  buyBlueprint,
  dispatchFleet,
  executeEspionage,
  hireAdvisor,
  launchMissile,
  placeBuilding,
  queueShip,
  repairBuilding,
  respondDiplomaticMessage,
  sellOre,
  sendDiplomaticProposal,
  setAsteroidThrusterTarget,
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

describe('Free Allegiance — 11 Standalone Interactive Training Demos', () => {
  it('registers all 11 distinct demos across 5 groups and starts each paused with Briefing open', () => {
    expect(DEMO_CATALOG.length).toBe(11);
    const ids = new Set(DEMO_CATALOG.map((d) => d.id));
    expect(ids.size).toBe(11);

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

    // 1. Enter Colony view -> pause prompt active
    let ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'surface')?.done).toBe(true);
    expect(ev.tasks.find((t) => t.id === 'pause')?.done).toBe(false);

    // 2. Pause the game (0) before placing the Mine
    state.speed = 0;
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'pause')?.done).toBe(true);

    // 3. Place Mine on glowing vein while paused
    const veinTile = findOpenTile(home, true);
    expect(placeBuilding(state, home.id, 'ore_mine', veinTile.x, veinTile.y).ok).toBe(true);
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'vein_mine')?.done).toBe(false);
    expect(ev.tasks.find((t) => t.id === 'fast_forward')?.done).toBe(false);

    // 4. Fast-forward (4x) while Mine builds (24s / 4x = 6s real time)
    state.speed = 4;
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'fast_forward')?.done).toBe(true);
    advanceSeconds(state, 7);

    // Mine is finished, but must NOT complete until resuming 1x and finishing Refinery
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'vein_mine')?.done).toBe(true);
    expect(ev.tasks.find((t) => t.id === 'resume_normal')?.done).toBe(false);

    // 5. Resume normal speed (1x) after Mine is built
    state.speed = 1;
    ev = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(ev.tasks.find((t) => t.id === 'resume_normal')?.done).toBe(true);

    // 6. Place Ore Refinery (32s at 1x -> 8s at 4x) and verify completion waits until finished
    const refTile = findOpenTile(home, false);
    expect(placeBuilding(state, home.id, 'ore_refinery', refTile.x, refTile.y).ok).toBe(true);
    expect(evaluateDemoSession(state, session, defaultUi('colony', home.id)).status).toBe('playing');

    state.speed = 4;
    advanceSeconds(state, 9);
    const res = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(res.status).toBe('completed');
    expect(res.tasks.every((t) => t.done)).toBe(true);
  });

  it('Demo 2 (colony_crisis): rescues brownout, food shortage, and damaged Habitat Dome only after builds finish', () => {
    const { state, session } = createDemoScenario('colony_crisis');
    session.briefingOpen = false;
    state.speed = 2;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;

    // Verify starts in actual crisis (power deficit, food deficit, damaged habitat)
    expect(home.powerProduced).toBeLessThan(home.powerConsumed);
    expect(home.foodProduced).toBeLessThan(home.population);
    const damagedHab = home.buildings.find((b) => b.hp < b.maxHp)!;
    expect(damagedHab).toBeTruthy();

    // Fix power, food, and repair habitat
    const t1 = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'solar_array', t1.x, t1.y).ok).toBe(true);
    const t2 = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'hydro_farm', t2.x, t2.y).ok).toBe(true);
    expect(repairBuilding(state, home.id, damagedHab.id).ok).toBe(true);

    // Still constructing -> must remain playing
    expect(evaluateDemoSession(state, session, defaultUi('colony', home.id)).status).toBe('playing');

    advanceSeconds(state, 15);
    const res = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 3 (scout_colonize): sends Scout Probe to scan rock then dispatches Colony Transport to claim it', () => {
    const { state, session } = createDemoScenario('scout_colonize');
    session.briefingOpen = false;
    state.speed = 4;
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

  it('Demo 4 (tetracorp_economy): licenses Blueprint, hires Advisor, sells ore, and finishes building Trade Relay', () => {
    const { state, session } = createDemoScenario('tetracorp_economy');
    session.briefingOpen = false;
    state.speed = 4;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;

    expect(buyBlueprint(state, 'fusion_reactor').ok).toBe(true);
    expect(hireAdvisor(state, 'engineer').ok).toBe(true);
    expect(sellOre(state, 'ferrite', 20).ok).toBe(true);
    const t = findOpenTile(home);
    expect(placeBuilding(state, home.id, 'trade_beacon', t.x, t.y).ok).toBe(true);

    // Must NOT complete until Trade Relay finishes building
    expect(evaluateDemoSession(state, session, defaultUi('colony', home.id)).status).toBe('playing');

    advanceSeconds(state, 8);
    const res = evaluateDemoSession(state, session, defaultUi('colony', home.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 5 (fleet_management): queues warship and transfers reinforcements via REINFORCE mission to Beta-Frontier', () => {
    const { state, session } = createDemoScenario('fleet_management');
    session.briefingOpen = false;
    state.speed = 2;
    const alpha = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const beta = state.asteroids.find((a) => a.id === session.secondaryAsteroidId)!;

    expect(queueShip(state, alpha.id, 'interceptor').ok).toBe(true);
    expect(
      dispatchFleet(state, alpha.id, beta.id, 'reinforce', {
        interceptor: alpha.stationedShips.interceptor,
        frigate: alpha.stationedShips.frigate,
      }).ok
    ).toBe(true);

    advanceSeconds(state, 20);
    expect(beta.stationedShips.interceptor + beta.stationedShips.frigate).toBeGreaterThan(0);

    const res = evaluateDemoSession(state, session, defaultUi('sector', beta.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 6 (fleet_assault): launches strike wing to defeat Brak garrison and capture outpost intact', () => {
    const { state, session } = createDemoScenario('fleet_assault');
    session.briefingOpen = false;
    state.speed = 2;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const brak = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    expect(
      dispatchFleet(state, home.id, brak.id, 'attack', {
        interceptor: home.stationedShips.interceptor,
        frigate: home.stationedShips.frigate,
      }).ok
    ).toBe(true);

    advanceSeconds(state, 20);
    expect(brak.owner).toBe('player');

    const res = evaluateDemoSession(state, session, defaultUi('sector', brak.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 7 (missile_warfare): opens with EMP to strip shields/lasers then lands Nuclear follow-up strike', () => {
    const { state, session } = createDemoScenario('missile_warfare');
    session.briefingOpen = false;
    state.speed = 2;
    const home = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const mauna = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    // Fire EMP warheads first (target has 2 lasers, so firing 2 EMP guarantees breakthrough or 1 EMP if shielded)
    expect(launchMissile(state, home.id, mauna.id, 'emp', 'player').ok).toBe(true);
    expect(launchMissile(state, home.id, mauna.id, 'emp', 'player').ok).toBe(true);
    advanceSeconds(state, 8);
    evaluateDemoSession(state, session, defaultUi('sector', mauna.id));
    expect(session.flags.empHit).toBe(true);

    // Follow up with Nuclear warhead while EMP blackout is active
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
    home.missiles = { standard: 0, emp: 0, cluster: 0, nuclear: 0 };
    state.factions.player.credits = 50;

    const res = evaluateDemoSession(state, session, defaultUi('sector', home.id));
    expect(res.status).toBe('failed');
    expect(res.failReason).toContain('Out of missiles');
  });

  it('Demo 8 (missile_defense): deploys Laser + Shield to survive inbound 3-missile salvo, and fails if left undefended', () => {
    // Success path
    const passRun = createDemoScenario('missile_defense');
    passRun.session.briefingOpen = false;
    passRun.state.speed = 2;
    const home = passRun.state.asteroids.find((a) => a.id === passRun.session.primaryAsteroidId)!;
    const t1 = findOpenTile(home);
    expect(placeBuilding(passRun.state, home.id, 'defense_laser', t1.x, t1.y).ok).toBe(true);
    const t2 = findOpenTile(home);
    expect(placeBuilding(passRun.state, home.id, 'shield_gen', t2.x, t2.y).ok).toBe(true);

    advanceSeconds(passRun.state, 35);
    const passRes = evaluateDemoSession(passRun.state, passRun.session, defaultUi('colony', home.id));
    expect(passRes.status).toBe('completed');

    // Failure path: do nothing and let salvo strike undefended
    const failRun = createDemoScenario('missile_defense');
    failRun.session.briefingOpen = false;
    failRun.state.speed = 2;
    advanceSeconds(failRun.state, 35);
    const failRes = evaluateDemoSession(
      failRun.state,
      failRun.session,
      defaultUi('colony', failRun.session.primaryAsteroidId)
    );
    expect(failRes.status).toBe('failed');
    expect(failRes.failReason).toBeTruthy();
  });

  it('Demo 9 (fleet_defense): reinforces Frontier-Rock to repel Mauna raid, and fails if left unreinforced', () => {
    // Success path: immediately reinforce Frontier-Rock from Main-Yard
    const passRun = createDemoScenario('fleet_defense');
    passRun.session.briefingOpen = false;
    passRun.state.speed = 2;
    const mainYard = passRun.state.asteroids.find((a) => a.id === passRun.session.primaryAsteroidId)!;
    const frontier = passRun.state.asteroids.find((a) => a.id === passRun.session.secondaryAsteroidId)!;

    expect(
      dispatchFleet(passRun.state, mainYard.id, frontier.id, 'reinforce', {
        interceptor: mainYard.stationedShips.interceptor,
        frigate: mainYard.stationedShips.frigate,
      }).ok
    ).toBe(true);

    advanceSeconds(passRun.state, 25);
    expect(frontier.owner).toBe('player');
    const passRes = evaluateDemoSession(passRun.state, passRun.session, defaultUi('sector', frontier.id));
    expect(passRes.status).toBe('completed');

    // Failure path: ignore Frontier-Rock and let Mauna capture it
    const failRun = createDemoScenario('fleet_defense');
    failRun.session.briefingOpen = false;
    failRun.state.speed = 2;
    const undefendedFrontier = failRun.state.asteroids.find((a) => a.id === failRun.session.secondaryAsteroidId)!;
    advanceSeconds(failRun.state, 25);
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

    // 1. Acknowledge incoming greeting
    const greeting = state.diplomaticInbox[0];
    expect(respondDiplomaticMessage(state, greeting.id, true).ok).toBe(true);

    // 2. Propose Trade Pact to Rigellians
    expect(sendDiplomaticProposal(state, 'rigellian', 'trade').ok).toBe(true);

    // 3. Run Recon & Sabotage (deterministic in demo mode!)
    expect(executeEspionage(state, vex.id, 'recon').ok).toBe(true);
    expect(executeEspionage(state, vex.id, 'sabotage_power').ok).toBe(true);

    const res = evaluateDemoSession(state, session, defaultUi('diplomacy', vex.id));
    expect(res.status).toBe('completed');
  });

  it('Demo 11 (asteroid_engines): builds Mass-Driver Engine, sets thruster vector, and rams Brak-Target', () => {
    const { state, session } = createDemoScenario('asteroid_engines');
    session.briefingOpen = false;
    state.speed = 4;
    const rammer = state.asteroids.find((a) => a.id === session.primaryAsteroidId)!;
    const brak = state.asteroids.find((a) => a.id === session.targetAsteroidId)!;

    const tile = findOpenTile(rammer);
    expect(placeBuilding(state, rammer.id, 'asteroid_engine', tile.x, tile.y).ok).toBe(true);
    // Let engine finish construction (40s / 4x = 10s real time)
    advanceSeconds(state, 12);

    // Aim straight past Brak-Target to collide
    expect(setAsteroidThrusterTarget(state, rammer.id, brak.x + 120, brak.y).ok).toBe(true);
    advanceSeconds(state, 12);

    expect(state.stats.asteroidImpacts).toBeGreaterThanOrEqual(1);
    const res = evaluateDemoSession(state, session, defaultUi('sector', rammer.id));
    expect(res.status).toBe('completed');
  });

  it('keeps campaign saves isolated from demo ticks and persists completed drill badges separately', () => {
    const storage = createMemoryStorage();

    // Save a real campaign to AUTOSAVE_SLOT
    const campaign = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 4242 });
    campaign.stardateDay = 15;
    saveGameToSlot(campaign, AUTOSAVE_SLOT, 'Autosave', storage);

    // Run a demo for 60 game days (> 40-day autosave interval) and verify tickGame never asks for autosave
    const { state: demoState } = createDemoScenario('colony_mining');
    demoState.speed = 4;
    let autosaveTriggered = false;
    for (let i = 0; i < 400; i++) {
      const t = tickGame(demoState, 0.1);
      if (t.autosaveDue) autosaveTriggered = true;
    }
    expect(autosaveTriggered).toBe(false);

    // Campaign autosave remains completely untouched
    const reloaded = loadGameFromSlot(AUTOSAVE_SLOT, storage);
    expect(reloaded.ok).toBe(true);
    expect(reloaded.state?.sectorName).toBe(campaign.sectorName);
    expect(reloaded.state?.stardateDay).toBe(15);

    // Demo completion tracking works independently
    expect(getCompletedDemos(storage)).toEqual([]);
    markDemoCompleted('colony_mining', storage);
    markDemoCompleted('fleet_defense', storage);
    markDemoCompleted('colony_mining', storage); // idempotent
    expect(getCompletedDemos(storage)).toEqual(['colony_mining', 'fleet_defense']);
    resetCompletedDemos(storage);
    expect(getCompletedDemos(storage)).toEqual([]);
  });
});
