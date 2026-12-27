import { describe, expect, it } from 'vitest';
import { createNewGame } from '../src/engine/generator';
import {
  buyBlueprint,
  demolishBuilding,
  dispatchFleet,
  evaluateDiplomaticProposal,
  executeEspionage,
  getColonyRepairRatePerSec,
  getFactionColonies,
  hireAdvisor,
  launchMissile,
  placeBuilding,
  queueMissile,
  queueShip,
  resolvePendingProposal,
  retreatFromBattle,
  sellOre,
  sendDiplomaticProposal,
  setAsteroidThrusterTarget,
  summonEmergencyConvoy,
} from '../src/engine/commands';
import { tickGame } from '../src/engine/simulation';
import {
  AUTOSAVE_SLOT,
  deleteSaveSlot,
  exportSaveToJson,
  importSaveFromJson,
  listSaveSlots,
  loadGameFromSlot,
  saveGameToSlot,
  type StorageLike,
} from '../src/engine/saveSystem';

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

describe('Free Allegiance — Core Engine & Simulation', () => {
  it('generates a deterministic sector with 5 faction homeworlds and neutral asteroids', () => {
    const g1 = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 12345 });
    const g2 = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 12345 });

    expect(g1.sectorName).toBe(g2.sectorName);
    expect(g1.asteroids.length).toBe(22);
    expect(getFactionColonies(g1, 'player').length).toBe(1);
    expect(getFactionColonies(g1, 'rigellian').length).toBe(1);
    expect(getFactionColonies(g1, 'mauna').length).toBe(1);
    expect(getFactionColonies(g1, 'brak').length).toBe(1);
    expect(getFactionColonies(g1, 'vexari').length).toBe(1);

    const home = getFactionColonies(g1, 'player')[0];
    expect(home.scannedByPlayer).toBe(true);
    expect(home.buildings.some((b) => b.type === 'command_hub')).toBe(true);
    expect(home.powerProduced).toBeGreaterThan(0);
  });

  it('constructs buildings, completes them over classic 2s/day ticks, extracts ore, and refunds on demolish', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 77 });
    const home = getFactionColonies(state, 'player')[0];
    const emptyTile = home.tiles.find(
      (t) => (t.terrain === 'rock' || t.terrain === 'vein') && t.buildingId === null
    )!;

    const creditsBefore = state.factions.player.credits;
    const placeRes = placeBuilding(state, home.id, 'solar_array', emptyTile.x, emptyTile.y);
    expect(placeRes.ok).toBe(true);
    expect(state.factions.player.credits).toBeLessThan(creditsBefore);

    const newBld = home.buildings[home.buildings.length - 1];
    expect(newBld.buildProgress).toBe(0);

    // Advance 24 seconds of game time (Solar Collector buildTime = 22s at 1x)
    const ferriteBefore = state.factions.player.oreStock.ferrite;
    for (let i = 0; i < 240; i++) {
      tickGame(state, 0.1);
    }

    expect(newBld.buildProgress).toBe(1);
    expect(state.stardateDay).toBeGreaterThanOrEqual(12);
    expect(state.factions.player.oreStock.ferrite).toBeGreaterThan(ferriteBefore);

    const creditsAfterBuild = state.factions.player.credits;
    const demoRes = demolishBuilding(state, home.id, newBld.id);
    expect(demoRes.ok).toBe(true);
    expect(state.factions.player.credits).toBeGreaterThan(creditsAfterBuild);
  });

  it('auto-repairs damaged colony buildings over time once a Repair Facility is operational', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 88 });
    const home = getFactionColonies(state, 'player')[0];
    const hub = home.buildings.find((b) => b.type === 'command_hub')!;
    hub.hp = Math.round(hub.maxHp * 0.5);

    expect(getColonyRepairRatePerSec(state, home)).toBe(0);
    const tile1 = home.tiles.find((t) => (t.terrain === 'rock' || t.terrain === 'vein') && !t.buildingId)!;
    expect(placeBuilding(state, home.id, 'solar_array', tile1.x, tile1.y).ok).toBe(true);
    const tile2 = home.tiles.find((t) => (t.terrain === 'rock' || t.terrain === 'vein') && !t.buildingId)!;
    expect(placeBuilding(state, home.id, 'repair_bay', tile2.x, tile2.y).ok).toBe(true);

    // Finish building Solar + Repair Facility (26s) + auto-repair 175 HP (~73s at 2.4 HP/s) using 8x speed
    state.speed = 8;
    for (let i = 0; i < 160; i++) {
      tickGame(state, 0.1);
    }
    expect(getColonyRepairRatePerSec(state, home)).toBeGreaterThan(1.5);
    expect(hub.hp).toBe(hub.maxHp);
  });

  it('runs TetraCorp freighter cadence (240s/48s), sells ores when docked, licenses Sci-Tek blueprints anytime, and hires advisors', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 99 });
    expect(state.market.convoyCycleDuration).toBe(240);
    expect(state.market.convoyDockedDuration).toBe(48);

    // Before freighter docks, ore selling fails — but Sci-Tek blueprints can be licensed anytime!
    expect(sellOre(state, 'ferrite', 5).ok).toBe(false);
    const bpRes = buyBlueprint(state, 'fusion_reactor');
    expect(bpRes.ok).toBe(true);
    expect(state.factions.player.blueprints).toContain('fusion_reactor');

    // Summon express freighter to open ore exchange
    const summonRes = summonEmergencyConvoy(state);
    expect(summonRes.ok).toBe(true);
    expect(state.market.convoyDockedTimer).toBe(48);

    // Sell ore while docked
    const crBefore = state.factions.player.credits;
    const sellRes = sellOre(state, 'ferrite', 10);
    expect(sellRes.ok).toBe(true);
    expect(state.factions.player.credits).toBeGreaterThan(crBefore);

    const advRes = hireAdvisor(state, 'engineer');
    expect(advRes.ok).toBe(true);
    expect(state.market.hiredAdvisors).toContain('engineer');
  });

  it('fabricates & launches missiles and resolves impact against rival colonies', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 303 });
    const home = getFactionColonies(state, 'player')[0];
    const enemy = getFactionColonies(state, 'brak')[0];
    // Move enemy close for fast deterministic flight
    enemy.x = home.x + 110;
    enemy.y = home.y;
    enemy.buildings = enemy.buildings.filter((b) => b.type !== 'defense_laser');
    enemy.shieldCurrent = 0;

    const qRes = queueMissile(state, home.id, 'standard');
    expect(qRes.ok).toBe(true);

    const launchRes = launchMissile(state, home.id, enemy.id, 'standard', 'player');
    expect(launchRes.ok).toBe(true);
    expect(state.missiles.length).toBe(1);
    expect(state.factions.brak.treatyWithPlayer).toBe('war');

    const initialTotalHp = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    for (let i = 0; i < 80; i++) {
      tickGame(state, 0.1);
    }

    expect(state.missiles.length).toBe(0);
    const afterTotalHp = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    expect(afterTotalHp).toBeLessThan(initialTotalHp);
  });

  it('dispatches scout and colony ships to scan and claim neutral asteroids', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 555 });
    const home = getFactionColonies(state, 'player')[0];
    const neutral = state.asteroids.find((a) => a.owner === null)!;
    neutral.scannedByPlayer = false;
    neutral.x = home.x + 90;
    neutral.y = home.y;

    const shipQ = queueShip(state, home.id, 'scout');
    expect(shipQ.ok).toBe(true);

    const scoutRes = dispatchFleet(state, home.id, neutral.id, 'scout', { scout: 1 });
    expect(scoutRes.ok).toBe(true);

    for (let i = 0; i < 60; i++) tickGame(state, 0.1);
    expect(neutral.scannedByPlayer).toBe(true);

    const colRes = dispatchFleet(state, home.id, neutral.id, 'colonize', { colony_ship: 1 });
    expect(colRes.ok).toBe(true);

    for (let i = 0; i < 100; i++) tickGame(state, 0.1);
    expect(neutral.owner).toBe('player');
    expect(getFactionColonies(state, 'player').length).toBe(2);
  });

  it('resolves fleet raids as live orbital battles over time, supports RETREAT, and captures colonies intact on victory', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 616 });
    const home = getFactionColonies(state, 'player')[0];
    const enemy = getFactionColonies(state, 'brak')[0];
    enemy.x = home.x + 110;
    enemy.y = home.y;
    enemy.shieldCurrent = 0;
    enemy.shieldMax = 0;
    enemy.buildings = enemy.buildings.filter((b) => b.type === 'command_hub' || b.type === 'solar_array');
    enemy.stationedShips = { scout: 0, colony_ship: 0, interceptor: 1, frigate: 0 };
    home.stationedShips = { scout: 0, colony_ship: 0, interceptor: 4, frigate: 2 };

    // 1. Dispatch raid -> upon arrival, an ActiveBattle spawns (NOT instant capture!)
    expect(dispatchFleet(state, home.id, enemy.id, 'attack', { interceptor: 4, frigate: 2 }).ok).toBe(true);
    for (let i = 0; i < 80; i++) {
      tickGame(state, 0.1);
      if (state.battles.length > 0) break;
    }
    expect(state.battles.length).toBe(1);
    expect(enemy.owner).toBe('brak');

    // 2. Test RETREAT withdraws surviving player ships into a returning reinforce fleet
    const retreatRes = retreatFromBattle(state, enemy.id);
    expect(retreatRes.ok).toBe(true);
    expect(state.battles.length).toBe(0);
    expect(state.fleets.some((f) => f.owner === 'player' && f.mission === 'reinforce')).toBe(true);

    // 3. Let ships return, then launch full assault and watch battle play out to capture!
    state.speed = 4;
    for (let i = 0; i < 60; i++) tickGame(state, 0.1);
    expect(home.stationedShips.interceptor + home.stationedShips.frigate).toBeGreaterThan(0);

    expect(
      dispatchFleet(state, home.id, enemy.id, 'attack', {
        interceptor: home.stationedShips.interceptor,
        frigate: home.stationedShips.frigate,
      }).ok
    ).toBe(true);

    for (let i = 0; i < 160; i++) {
      tickGame(state, 0.1);
      if (enemy.owner === 'player') break;
    }
    expect(enemy.owner).toBe('player');
    expect(state.battles.length).toBe(0);
  });

  it('steers asteroids with Mass-Driver Engine and resolves kinetic collisions', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 808 });
    const home = getFactionColonies(state, 'player')[0];
    const enemy = getFactionColonies(state, 'mauna')[0];

    state.factions.player.blueprints.push('asteroid_engine');
    state.factions.player.credits = 5000;
    state.factions.player.oreStock.titanium = 50;
    state.factions.player.oreStock.helium3 = 50;

    const empty = home.tiles.find((t) => t.terrain === 'rock' && !t.buildingId)!;
    expect(placeBuilding(state, home.id, 'asteroid_engine', empty.x, empty.y).ok).toBe(true);
    // Complete construction immediately for test
    home.buildings[home.buildings.length - 1].buildProgress = 1;

    enemy.x = home.x + home.radius + enemy.radius + 32;
    enemy.y = home.y;
    enemy.vx = 0;
    enemy.vy = 0;
    enemy.shieldCurrent = 0;

    const aimRes = setAsteroidThrusterTarget(state, home.id, enemy.x + 40, enemy.y);
    expect(aimRes.ok).toBe(true);

    const enemyHpBefore = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    for (let i = 0; i < 40; i++) {
      tickGame(state, 0.1);
    }

    const enemyHpAfter = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    expect(state.stats.asteroidImpacts).toBeGreaterThanOrEqual(1);
    expect(enemyHpAfter).toBeLessThan(enemyHpBefore);
  });

  it('evaluates diplomacy factors, deliberates over time, prevents treaty spam, and refunds rejected peace escrow', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 909 });
    const rig = state.factions.rigellian;

    // 1. Evaluate trade pact proposal with real factors
    const tradeEval = evaluateDiplomaticProposal(state, 'rigellian', 'trade');
    expect(tradeEval.allowed).toBe(true);
    expect(tradeEval.factors.length).toBeGreaterThanOrEqual(2);
    expect(tradeEval.deliberationSeconds).toBeGreaterThan(0);

    // 2. Dispatching envoy does NOT immediately ratify the treaty
    const sendRes = sendDiplomaticProposal(state, 'rigellian', 'trade');
    expect(sendRes.ok).toBe(true);
    expect(rig.treatyWithPlayer).toBe('neutral');
    expect(state.pendingProposals.length).toBe(1);

    // 3. Cannot dispatch a second simultaneous proposal to the same faction
    const dupRes = sendDiplomaticProposal(state, 'rigellian', 'non_aggression');
    expect(dupRes.ok).toBe(false);

    // 4. Resolve acceptance deterministically and verify anti-spam treaty lock
    const prop = state.pendingProposals.pop()!;
    const outcome = resolvePendingProposal(state, prop, 0.01);
    expect(outcome.accepted).toBe(true);
    expect(rig.treatyWithPlayer).toBe('trade');

    // Cannot re-propose Trade Pact once already active
    rig.proposalCooldownDays = 0;
    const reTrade = evaluateDiplomaticProposal(state, 'rigellian', 'trade');
    expect(reTrade.allowed).toBe(false);

    // Cannot spam Non-Aggression after ratifying it
    const napSend = sendDiplomaticProposal(state, 'rigellian', 'non_aggression');
    expect(napSend.ok).toBe(true);
    const napProp = state.pendingProposals.pop()!;
    resolvePendingProposal(state, napProp, 0.01);
    expect(rig.treatyWithPlayer).toBe('non_aggression');
    rig.proposalCooldownDays = 0;
    expect(evaluateDiplomaticProposal(state, 'rigellian', 'non_aggression').allowed).toBe(false);
    expect(sendDiplomaticProposal(state, 'rigellian', 'non_aggression').ok).toBe(false);

    // 5. Diplomatic aid gift enforces 25-day cooldown
    const giftRes = sendDiplomaticProposal(state, 'rigellian', 'gift');
    expect(giftRes.ok).toBe(true);
    resolvePendingProposal(state, state.pendingProposals.pop()!, 0.01);
    expect(rig.giftCooldownDays).toBe(25);
    expect(evaluateDiplomaticProposal(state, 'rigellian', 'gift').allowed).toBe(false);

    // 6. Rejected peace proposal refunds escrowed reparations
    const brak = state.factions.brak;
    brak.treatyWithPlayer = 'war';
    const crBeforePeace = state.factions.player.credits;
    const peaceEval = evaluateDiplomaticProposal(state, 'brak', 'peace');
    expect(sendDiplomaticProposal(state, 'brak', 'peace').ok).toBe(true);
    expect(state.factions.player.credits).toBe(crBeforePeace - peaceEval.costCredits);
    const peaceOutcome = resolvePendingProposal(state, state.pendingProposals.pop()!, 0.99);
    expect(peaceOutcome.accepted).toBe(false);
    expect(state.factions.player.credits).toBe(crBeforePeace);

    // 7. Espionage recon op still runs cleanly
    const enemyAst = getFactionColonies(state, 'vexari')[0];
    const spyRes = executeEspionage(state, enemyAst.id, 'recon');
    expect(typeof spyRes.ok).toBe('boolean');
  });

  it('persists full game state across save slots and JSON export/import round-trips', () => {
    const storage = createMemoryStorage();
    const state = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 2496 });
    for (let i = 0; i < 50; i++) tickGame(state, 0.1);

    const saveRes = saveGameToSlot(state, AUTOSAVE_SLOT, 'Autosave', storage);
    expect(saveRes.ok).toBe(true);
    expect(listSaveSlots(storage)[AUTOSAVE_SLOT]?.stardateDay).toBe(state.stardateDay);

    const loadRes = loadGameFromSlot(AUTOSAVE_SLOT, storage);
    expect(loadRes.ok).toBe(true);
    expect(loadRes.state?.sectorName).toBe(state.sectorName);
    expect(loadRes.state?.stardateDay).toBe(state.stardateDay);
    expect(loadRes.state?.asteroids.length).toBe(state.asteroids.length);

    // JSON portable export & import round-trip
    const json = exportSaveToJson(state);
    const imported = importSaveFromJson(json);
    expect(imported.ok).toBe(true);
    expect(imported.state?.id).toBe(state.id);

    // Corrupt JSON fails gracefully
    expect(importSaveFromJson('{"magic":"WRONG"}').ok).toBe(false);
    expect(importSaveFromJson('not json at all').ok).toBe(false);

    deleteSaveSlot(AUTOSAVE_SLOT, storage);
    expect(listSaveSlots(storage)[AUTOSAVE_SLOT]).toBeNull();
  });
});
