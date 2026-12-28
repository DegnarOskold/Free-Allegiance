import { describe, expect, it } from 'vitest';
import {
  emptyMissileBag,
  emptyOreBag,
  emptyShipBag,
  totalOreInBag,
} from '../src/data/catalog';
import { createNewGame, placeInitialBuilding, recomputeColonyStats, syncAllFactionOreStocks } from '../src/engine/generator';
import {
  allocId,
  assignAgent,
  buyAlienBlueprint,
  buyBlueprint,
  demolishBuilding,
  dispatchCargoShuttle,
  dispatchFleet,
  evaluateDiplomaticProposal,
  executeEspionage,
  getColonyRepairRatePerSec,
  getColonySensorRadius,
  getFactionColonies,
  getFactionTreaty,
  hireAdvisor,
  hireAgent,
  isPointInPlayerSensors,
  launchMissile,
  launchMissileWave,
  placeBuilding,
  queueMissile,
  queueShip,
  ransomAgent,
  redirectFleet,
  resolvePendingProposal,
  retreatFromBattle,
  sellOre,
  sendDiplomaticProposal,
  setAsteroidThrusterTarget,
  setColonyLogisticsRole,
  setColonyTaxRate,
  setFactionRelation,
  setFactionTreaty,
  summonEmergencyConvoy,
  tradeWithAlien,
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

describe('Free Allegiance — Core Engine & Full Edition Simulation', () => {
  it('generates a deterministic sector with 7 faction homeworlds (6 AI + player) and 36 asteroids on standard', () => {
    const g1 = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 12345 });
    const g2 = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 12345 });

    expect(g1.sectorName).toBe(g2.sectorName);
    expect(g1.asteroids.length).toBe(36);
    expect(getFactionColonies(g1, 'player').length).toBe(1);
    expect(getFactionColonies(g1, 'rigellian').length).toBe(1);
    expect(getFactionColonies(g1, 'mauna').length).toBe(1);
    expect(getFactionColonies(g1, 'brak').length).toBe(1);
    expect(getFactionColonies(g1, 'vexari').length).toBe(1);
    expect(getFactionColonies(g1, 'krellian').length).toBe(1);
    expect(getFactionColonies(g1, 'zephyri').length).toBe(1);
    expect(g1.agents.length).toBeGreaterThanOrEqual(10);

    const home = getFactionColonies(g1, 'player')[0];
    expect(home.scannedByPlayer).toBe(true);
    expect(home.buildings.some((b) => b.type === 'command_hub')).toBe(true);
    expect(home.powerProduced).toBeGreaterThan(0);
    expect(home.oreCapacity).toBeGreaterThanOrEqual(140);
    expect(home.stationedShips.freighter).toBeGreaterThanOrEqual(1);
  });

  it('constructs buildings, completes them over classic 4s/day ticks, extracts ore into local vaults, and refunds on demolish', () => {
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

    // Advance 48 seconds of game time (Solar Collector buildTime = 44s at 1x, 4s = 1 day -> 12 days)
    const ferriteBefore = home.oreStock.ferrite;
    for (let i = 0; i < 480; i++) {
      tickGame(state, 0.1);
    }

    expect(newBld.buildProgress).toBe(1);
    expect(state.stardateDay).toBeGreaterThanOrEqual(12);
    expect(home.oreStock.ferrite).toBeGreaterThan(ferriteBefore);

    const creditsAfterBuild = state.factions.player.credits;
    const demoRes = demolishBuilding(state, home.id, newBld.id);
    expect(demoRes.ok).toBe(true);
    expect(state.factions.player.credits).toBeGreaterThan(creditsAfterBuild);
  });

  it('auto-repairs damaged colony buildings over time once a Repair Facility is operational (including at 16x speed)', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 88 });
    const home = getFactionColonies(state, 'player')[0];
    const hub = home.buildings.find((b) => b.type === 'command_hub')!;
    hub.hp = Math.round(hub.maxHp * 0.5);

    expect(getColonyRepairRatePerSec(state, home)).toBe(0);
    const tile1 = home.tiles.find((t) => (t.terrain === 'rock' || t.terrain === 'vein') && !t.buildingId)!;
    expect(placeBuilding(state, home.id, 'solar_array', tile1.x, tile1.y).ok).toBe(true);
    const tile2 = home.tiles.find((t) => (t.terrain === 'rock' || t.terrain === 'vein') && !t.buildingId)!;
    expect(placeBuilding(state, home.id, 'repair_bay', tile2.x, tile2.y).ok).toBe(true);

    // Finish building Solar + Repair Facility (52s) + auto-repair using 16x speed sub-stepping
    state.speed = 16;
    for (let i = 0; i < 150; i++) {
      tickGame(state, 0.1);
    }
    expect(getColonyRepairRatePerSec(state, home)).toBeGreaterThan(1.0);
    expect(hub.hp).toBe(hub.maxHp);
  });

  it('runs TetraCorp freighter cadence (480s/96s), sells ores when docked, licenses Sci-Tek blueprints anytime, and hires advisors/agents', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 99 });
    expect(state.market.convoyCycleDuration).toBe(480);
    expect(state.market.convoyDockedDuration).toBe(96);

    // Before freighter docks, ore selling fails — but Sci-Tek blueprints can be licensed anytime!
    expect(sellOre(state, 'ferrite', 5).ok).toBe(false);
    const bpRes = buyBlueprint(state, 'fusion_reactor');
    expect(bpRes.ok).toBe(true);
    expect(state.factions.player.blueprints).toContain('fusion_reactor');

    // Summon express freighter to open ore exchange
    const summonRes = summonEmergencyConvoy(state);
    expect(summonRes.ok).toBe(true);
    expect(state.market.convoyDockedTimer).toBe(96);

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
    enemy.x = home.x + 110;
    enemy.y = home.y;
    enemy.buildings = enemy.buildings.filter((b) => b.type !== 'defense_laser' && b.type !== 'flak_battery');
    enemy.shieldCurrent = 0;

    const qRes = queueMissile(state, home.id, 'standard');
    expect(qRes.ok).toBe(true);

    const launchRes = launchMissile(state, home.id, enemy.id, 'standard', 'player');
    expect(launchRes.ok).toBe(true);
    expect(state.missiles.length).toBe(1);
    expect(state.factions.brak.treatyWithPlayer).toBe('war');

    const initialTotalHp = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    for (let i = 0; i < 160; i++) {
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

    for (let i = 0; i < 120; i++) tickGame(state, 0.1);
    expect(neutral.scannedByPlayer).toBe(true);

    const colRes = dispatchFleet(state, home.id, neutral.id, 'colonize', { colony_ship: 1 });
    expect(colRes.ok).toBe(true);

    for (let i = 0; i < 180; i++) tickGame(state, 0.1);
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
    enemy.stationedShips = { ...emptyShipBag(), interceptor: 1 };
    home.stationedShips = { ...emptyShipBag(), interceptor: 4, frigate: 2 };

    // 1. Dispatch raid -> upon arrival, an ActiveBattle spawns (NOT instant capture!)
    expect(dispatchFleet(state, home.id, enemy.id, 'attack', { interceptor: 4, frigate: 2 }).ok).toBe(true);
    for (let i = 0; i < 160; i++) {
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
    for (let i = 0; i < 120; i++) tickGame(state, 0.1);
    expect(home.stationedShips.interceptor + home.stationedShips.frigate).toBeGreaterThan(0);

    expect(
      dispatchFleet(state, home.id, enemy.id, 'attack', {
        interceptor: home.stationedShips.interceptor,
        frigate: home.stationedShips.frigate,
      }).ok
    ).toBe(true);

    for (let i = 0; i < 220; i++) {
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
    home.oreStock.titanium = 50;
    home.oreStock.helium3 = 50;
    syncAllFactionOreStocks(state);

    const empty = home.tiles.find((t) => t.terrain === 'rock' && !t.buildingId)!;
    expect(placeBuilding(state, home.id, 'asteroid_engine', empty.x, empty.y).ok).toBe(true);
    home.buildings[home.buildings.length - 1].buildProgress = 1;

    enemy.x = home.x + home.radius + enemy.radius + 32;
    enemy.y = home.y;
    enemy.vx = 0;
    enemy.vy = 0;
    enemy.shieldCurrent = 0;

    const aimRes = setAsteroidThrusterTarget(state, home.id, enemy.x + 40, enemy.y);
    expect(aimRes.ok).toBe(true);

    const enemyHpBefore = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    for (let i = 0; i < 80; i++) {
      tickGame(state, 0.1);
    }

    const enemyHpAfter = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    expect(state.stats.asteroidImpacts).toBeGreaterThanOrEqual(1);
    expect(enemyHpAfter).toBeLessThan(enemyHpBefore);
  });

  it('evaluates diplomacy factors, deliberates over time, prevents treaty spam, and refunds rejected peace escrow', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 909 });
    const rig = state.factions.rigellian;

    const tradeEval = evaluateDiplomaticProposal(state, 'rigellian', 'trade');
    expect(tradeEval.allowed).toBe(true);
    expect(tradeEval.factors.length).toBeGreaterThanOrEqual(2);
    expect(tradeEval.deliberationSeconds).toBeGreaterThan(0);

    const sendRes = sendDiplomaticProposal(state, 'rigellian', 'trade');
    expect(sendRes.ok).toBe(true);
    expect(rig.treatyWithPlayer).toBe('neutral');
    expect(state.pendingProposals.length).toBe(1);

    const dupRes = sendDiplomaticProposal(state, 'rigellian', 'non_aggression');
    expect(dupRes.ok).toBe(false);

    const prop = state.pendingProposals.pop()!;
    const outcome = resolvePendingProposal(state, prop, 0.01);
    expect(outcome.accepted).toBe(true);
    expect(rig.treatyWithPlayer).toBe('trade');

    rig.proposalCooldownDays = 0;
    expect(evaluateDiplomaticProposal(state, 'rigellian', 'trade').allowed).toBe(false);

    const napSend = sendDiplomaticProposal(state, 'rigellian', 'non_aggression');
    expect(napSend.ok).toBe(true);
    resolvePendingProposal(state, state.pendingProposals.pop()!, 0.01);
    expect(rig.treatyWithPlayer).toBe('non_aggression');
    rig.proposalCooldownDays = 0;
    expect(evaluateDiplomaticProposal(state, 'rigellian', 'non_aggression').allowed).toBe(false);

    const giftRes = sendDiplomaticProposal(state, 'rigellian', 'gift');
    expect(giftRes.ok).toBe(true);
    resolvePendingProposal(state, state.pendingProposals.pop()!, 0.01);
    expect(rig.giftCooldownDays).toBe(25);
    expect(evaluateDiplomaticProposal(state, 'rigellian', 'gift').allowed).toBe(false);

    const brak = state.factions.brak;
    brak.treatyWithPlayer = 'war';
    const crBeforePeace = state.factions.player.credits;
    const peaceEval = evaluateDiplomaticProposal(state, 'brak', 'peace');
    expect(sendDiplomaticProposal(state, 'brak', 'peace').ok).toBe(true);
    expect(state.factions.player.credits).toBe(crBeforePeace - peaceEval.costCredits);
    const peaceOutcome = resolvePendingProposal(state, state.pendingProposals.pop()!, 0.99);
    expect(peaceOutcome.accepted).toBe(false);
    expect(state.factions.player.credits).toBe(crBeforePeace);

    const enemyAst = getFactionColonies(state, 'vexari')[0];
    const spyRes = executeEspionage(state, enemyAst.id, 'recon');
    expect(typeof spyRes.ok).toBe('boolean');
  });

  it('persists full game state across save slots, JSON export/import round-trips, and migrates v1 saves cleanly', () => {
    const storage = createMemoryStorage();
    const state = createNewGame({ difficulty: 'commander', sectorSize: 'standard', seed: 2496 });
    for (let i = 0; i < 50; i++) tickGame(state, 0.1);

    const saveRes = saveGameToSlot(state, AUTOSAVE_SLOT, 'Autosave', storage);
    expect(saveRes.ok).toBe(true);
    expect(listSaveSlots(storage)[AUTOSAVE_SLOT]?.stardateDay).toBe(state.stardateDay);

    const loadRes = loadGameFromSlot(AUTOSAVE_SLOT, storage);
    expect(loadRes.ok).toBe(true);
    expect(loadRes.state?.sectorName).toBe(state.sectorName);
    expect(loadRes.state?.asteroids.length).toBe(state.asteroids.length);

    const json = exportSaveToJson(state);
    const imported = importSaveFromJson(json);
    expect(imported.ok).toBe(true);
    expect(imported.state?.id).toBe(state.id);

    // Simulate legacy v1 save payload missing v2 fields (krellian, zephyri, agents, beryl, oreStock)
    const legacy = JSON.parse(json);
    legacy.state.version = 1;
    delete legacy.state.agents;
    delete legacy.state.relationsMatrix;
    delete legacy.state.treatiesMatrix;
    delete legacy.state.factions.krellian;
    delete legacy.state.factions.zephyri;
    delete legacy.state.asteroids[0].oreStock;
    delete legacy.state.asteroids[0].taxRate;
    const migrated = importSaveFromJson(JSON.stringify(legacy));
    expect(migrated.ok).toBe(true);
    expect(migrated.state?.factions.krellian).toBeTruthy();
    expect(migrated.state?.factions.zephyri).toBeTruthy();
    expect(migrated.state?.agents.length).toBeGreaterThan(0);
    expect(migrated.state?.asteroids[0].oreStock).toBeTruthy();
    expect(migrated.state?.asteroids[0].taxRate).toBe(10);

    expect(importSaveFromJson('{"magic":"WRONG"}').ok).toBe(false);
    expect(importSaveFromJson('not json at all').ok).toBe(false);

    deleteSaveSlot(AUTOSAVE_SLOT, storage);
    expect(listSaveSlots(storage)[AUTOSAVE_SLOT]).toBeNull();
  });

  it('flies missiles to target without deep-space interception, engages on surface descent, and lets waves overwhelm lasers', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 414 });
    const home = getFactionColonies(state, 'player')[0];
    const enemy = getFactionColonies(state, 'brak')[0];
    enemy.x = home.x + 120;
    enemy.y = home.y;
    enemy.shieldCurrent = 0;
    enemy.shieldMax = 0;
    enemy.buildings = enemy.buildings.filter((b) => b.type !== 'defense_laser' && b.type !== 'flak_battery');
    const laserTile = enemy.tiles.find((t) => (t.terrain === 'rock' || t.terrain === 'vein') && !t.buildingId)!;
    enemy.buildings.push({
      id: 'bld_test_laser',
      type: 'defense_laser',
      x: laserTile.x,
      y: laserTile.y,
      hp: 110,
      maxHp: 110,
      buildProgress: 1,
      enabled: true,
      cooldown: 0,
      empDisabledTimer: 0,
    });
    laserTile.buildingId = 'bld_test_laser';
    home.missiles = { ...emptyMissileBag(), standard: 4 };

    const hpBeforeSingle = enemy.buildings.reduce((acc, b) => acc + b.hp, 0);
    expect(launchMissile(state, home.id, enemy.id, 'standard', 'player').ok).toBe(true);
    let sawSurfaceDescent = false;
    let sawSurfaceBeam = false;
    for (let i = 0; i < 200; i++) {
      tickGame(state, 0.1);
      if (state.surfaceMissiles.length > 0) sawSurfaceDescent = true;
      if (state.surfaceBeams.length > 0) sawSurfaceBeam = true;
      if (state.missiles.length === 0 && state.surfaceMissiles.length === 0) break;
    }
    expect(sawSurfaceDescent).toBe(true);
    expect(sawSurfaceBeam).toBe(true);
    expect(enemy.buildings.reduce((acc, b) => acc + b.hp, 0)).toBe(hpBeforeSingle);

    state.factions.brak.credits = 0;
    const targetIds = new Set(enemy.buildings.map((b) => b.id));
    const hpBefore = enemy.buildings.filter((b) => targetIds.has(b.id)).reduce((acc, b) => acc + b.hp, 0);
    const waveRes = launchMissileWave(state, home.id, enemy.id, { standard: 3 }, 'player');
    expect(waveRes.ok).toBe(true);
    expect(state.missiles.length).toBe(3);

    for (let i = 0; i < 240; i++) {
      tickGame(state, 0.1);
      if (state.missiles.length === 0 && state.surfaceMissiles.length === 0) break;
    }
    const hpAfter = enemy.buildings.filter((b) => targetIds.has(b.id)).reduce((acc, b) => acc + b.hp, 0);
    expect(hpAfter).toBeLessThan(hpBefore);
  });

  it('supports mid-flight redirection of in-transit fleets and spawns orbital departure + combat descent animations', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 515 });
    const home = getFactionColonies(state, 'player')[0];
    const enemy = getFactionColonies(state, 'brak')[0];
    const outpost = state.asteroids.find((a) => a.owner === null)!;
    outpost.owner = 'player';
    outpost.x = home.x + 150;
    outpost.y = home.y;
    enemy.x = home.x;
    enemy.y = home.y + 120;
    enemy.shieldCurrent = 0;
    enemy.shieldMax = 0;
    enemy.stationedShips = { ...emptyShipBag(), interceptor: 1 };
    home.stationedShips = { ...emptyShipBag(), scout: 1, interceptor: 3 };

    const dispRes = dispatchFleet(state, home.id, outpost.id, 'reinforce', { interceptor: 3 });
    expect(dispRes.ok).toBe(true);
    expect(state.departingShips.length).toBeGreaterThan(0);

    for (let i = 0; i < 15; i++) tickGame(state, 0.1);
    const fleet = state.fleets.find((f) => f.owner === 'player')!;
    expect(fleet).toBeTruthy();
    expect(fleet.targetAsteroidId).toBe(outpost.id);

    const redirRes = redirectFleet(state, fleet.id, enemy.id, 'player');
    expect(redirRes.ok).toBe(true);
    expect(fleet.targetAsteroidId).toBe(enemy.id);
    expect(fleet.mission).toBe('attack');

    let sawHighOrbitStart = false;
    for (let i = 0; i < 260; i++) {
      tickGame(state, 0.1);
      if (state.battles.length > 0) {
        const defShip = state.battles[0].ships.find((s) => s.owner === 'brak');
        if (defShip && (defShip.z ?? 54) > 70) sawHighOrbitStart = true;
        break;
      }
    }
    expect(state.battles.length).toBe(1);
    expect(sawHighOrbitStart).toBe(true);

    state.speed = 1;
    for (let i = 0; i < 25; i++) tickGame(state, 0.1);
    const btl = state.battles[0];
    if (btl) {
      const anyShip = btl.ships.find((s) => s.hp > 0);
      if (anyShip) expect(anyShip.z ?? 54).toBeLessThan(70);
    }
  });

  it('enforces per-asteroid ore storage silos and runs automated + manual Cargo Freighter shuttles', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 701 });
    const depot = getFactionColonies(state, 'player')[0];
    const miner = state.asteroids.find((a) => a.owner === null)!;
    miner.owner = 'player';
    miner.x = depot.x + 120;
    miner.y = depot.y;
    miner.oreStock = { ...emptyOreBag(), ferrite: 60, titanium: 30 };
    miner.stationedShips = { ...emptyShipBag(), freighter: 1 };
    recomputeColonyStats(miner);

    // Ore Storage Silo expands local capacity by +240u
    const capBefore = depot.oreCapacity;
    placeInitialBuilding(depot, 'ore_silo', allocId(state, 'bld'));
    recomputeColonyStats(depot);
    expect(depot.oreCapacity).toBe(capBefore + 240);

    // Manual cargo dispatch
    const depotOreBefore = totalOreInBag(depot.oreStock);
    const res = dispatchCargoShuttle(state, miner.id, depot.id, { ferrite: 20, titanium: 10 }, 'player');
    expect(res.ok).toBe(true);
    expect(state.fleets.some((f) => f.mission === 'cargo')).toBe(true);

    state.speed = 4;
    for (let i = 0; i < 80; i++) tickGame(state, 0.1);
    expect(totalOreInBag(depot.oreStock)).toBeGreaterThanOrEqual(depotOreBefore + 30);

    // Automated EXPORTER -> DEPOT shuttle dispatch
    expect(setColonyLogisticsRole(state, depot.id, 'depot').ok).toBe(true);
    expect(setColonyLogisticsRole(state, miner.id, 'exporter').ok).toBe(true);
    miner.oreStock.ferrite = 60;
    miner.stationedShips.freighter = 1;
    miner.autoShuttleCooldown = 0;
    for (let i = 0; i < 50; i++) tickGame(state, 0.1);
    expect(state.stats.oreShuttled).toBeGreaterThanOrEqual(30);
  });

  it('simulates colony tax rates, crime suppression via Security Center, and plague recovery via Medical Center', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 702 });
    const home = getFactionColonies(state, 'player')[0];

    expect(setColonyTaxRate(state, home.id, 20).ok).toBe(true);
    expect(home.taxRate).toBe(20);
    home.crimeLevel = 10;

    // High tax without Security Center increases crime over several days
    state.speed = 8;
    for (let i = 0; i < 80; i++) tickGame(state, 0.1);
    const crimeHigh = home.crimeLevel;
    expect(crimeHigh).toBeGreaterThan(10);

    // Lower tax + build Security Center suppresses crime
    expect(setColonyTaxRate(state, home.id, 4).ok).toBe(true);
    placeInitialBuilding(home, 'security_hq', allocId(state, 'bld'));
    recomputeColonyStats(home);
    for (let i = 0; i < 80; i++) tickGame(state, 0.1);
    expect(home.crimeLevel).toBeLessThan(crimeHigh);

    // Plague timer decays 3x faster with Medical Center
    home.plagueTimer = 90;
    placeInitialBuilding(home, 'medical_bay', allocId(state, 'bld'));
    recomputeColonyStats(home);
    state.speed = 1;
    for (let i = 0; i < 100; i++) tickGame(state, 0.1); // 10s real * 3x = 30s cured
    expect(home.plagueTimer).toBeLessThanOrEqual(62);
  });

  it('enforces sensor fog-of-war, stealth attenuation, Sensor Array expansion, and modular missile chassis + special warheads', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 703 });
    const home = getFactionColonies(state, 'player')[0];
    const enemy = getFactionColonies(state, 'krellian')[0];

    const baseRad = getColonySensorRadius(state, home);
    // Point at 420u is outside base hub radar (220u)
    expect(isPointInPlayerSensors(state, home.x + 420, home.y, false)).toBe(false);
    // Cloaked contact at 150u is hidden from base hub (~75-85u close-range detect)
    expect(isPointInPlayerSensors(state, home.x + 150, home.y, true)).toBe(false);

    // Building a Sensor Array expands coverage dramatically (220 + 220 = 440u) and unmasks both!
    placeInitialBuilding(home, 'sensor_array', allocId(state, 'bld'));
    recomputeColonyStats(home);
    expect(getColonySensorRadius(state, home)).toBeGreaterThan(baseRad + 200);
    expect(isPointInPlayerSensors(state, home.x + 420, home.y, false)).toBe(true);
    expect(isPointInPlayerSensors(state, home.x + 150, home.y, true)).toBe(true);

    // Standard chassis range check (> 920u blocked) vs Heavy Long-Range chassis (unlimited!)
    enemy.x = home.x + 1150;
    enemy.y = home.y;
    enemy.shieldCurrent = 0;
    enemy.buildings = enemy.buildings.filter((b) => b.type !== 'defense_laser' && b.type !== 'flak_battery');
    home.missiles = { ...emptyMissileBag(), bio_plague: 2, standard: 1 };
    state.factions.player.blueprints.push('heavy_chassis', 'bio_warhead');
    state.factions.player.credits = 2000;

    expect(launchMissileWave(state, home.id, enemy.id, { bio_plague: 1 }, 'player', 'standard').ok).toBe(false);
    const lrRes = launchMissileWave(state, home.id, enemy.id, { bio_plague: 1 }, 'player', 'long_range');
    expect(lrRes.ok).toBe(true);
    expect(state.missiles[0].chassis).toBe('long_range');
    expect(state.missiles[0].hp).toBe(3); // 2 base + 1 heavy chassis bonus

    // Move enemy close so bio_plague impacts quickly and infects enemy colony
    enemy.x = home.x + 90;
    state.missiles[0].x = home.x + 40;
    state.speed = 4;
    for (let i = 0; i < 60; i++) tickGame(state, 0.1);
    expect(enemy.plagueTimer).toBeGreaterThan(0);
  });

  it('requires Marine Assault Pods to capture Barracks-fortified colonies intact and runs deep-space fleet skirmishes', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 704 });
    const home = getFactionColonies(state, 'player')[0];
    const enemy = getFactionColonies(state, 'brak')[0];
    enemy.x = home.x + 95;
    enemy.y = home.y;
    enemy.shieldCurrent = 0;
    enemy.shieldMax = 0;
    enemy.buildings = enemy.buildings.filter((b) => b.type === 'command_hub' || b.type === 'solar_array');
    placeInitialBuilding(enemy, 'troop_barracks', allocId(state, 'bld'));
    enemy.stationedShips = emptyShipBag();

    // Attack with Cruisers + Marine Assault Pods -> captures Barracks-fortified rock intact!
    home.stationedShips = { ...emptyShipBag(), cruiser: 2, assault_pod: 2 };
    expect(dispatchFleet(state, home.id, enemy.id, 'attack', { cruiser: 2, assault_pod: 2 }).ok).toBe(true);
    state.speed = 4;
    for (let i = 0; i < 160; i++) {
      tickGame(state, 0.1);
      if (enemy.owner === 'player') break;
    }
    expect(enemy.owner).toBe('player');

    // Deep-space fleet-vs-fleet skirmish between hostile crossing fleets
    const f2 = getFactionColonies(state, 'krellian')[0];
    setFactionTreaty(state, 'player', 'krellian', 'war');
    state.fleets.push(
      {
        id: allocId(state, 'flt'),
        owner: 'player',
        fromAsteroidId: home.id,
        targetAsteroidId: f2.id,
        mission: 'attack',
        ships: { ...emptyShipBag(), cruiser: 2 },
        x: 500,
        y: 500,
        speed: 8,
        hp: 500,
        maxHp: 500,
      },
      {
        id: allocId(state, 'flt'),
        owner: 'krellian',
        fromAsteroidId: f2.id,
        targetAsteroidId: home.id,
        mission: 'attack',
        ships: { ...emptyShipBag(), interceptor: 1 },
        x: 525,
        y: 500,
        speed: 8,
        hp: 40,
        maxHp: 40,
      }
    );
    state.speed = 1;
    for (let i = 0; i < 30; i++) tickGame(state, 0.1);
    expect(state.stats.deepSpaceSkirmishes).toBeGreaterThanOrEqual(1);
  });

  it('recruits & infiltrates Physical Agents, supports ransom, AI-vs-AI treaties, and Direct Alien Ore/Blueprint Trade', () => {
    const state = createNewGame({ difficulty: 'cadet', sectorSize: 'compact', seed: 705 });
    const home = getFactionColonies(state, 'player')[0];
    const zephAst = getFactionColonies(state, 'zephyri')[0];
    const spy = state.agents.find((a) => a.role === 'spy')!;

    // 1. Hire physical spy agent & infiltrate enemy rock
    expect(hireAgent(state, spy.id, home.id).ok).toBe(true);
    expect(spy.status).toBe('stationed');
    expect(spy.asteroidId).toBe(home.id);

    expect(assignAgent(state, spy.id, zephAst.id).ok).toBe(true);
    expect(spy.status).toBe('in_transit');

    state.speed = 8;
    for (let i = 0; i < 60; i++) tickGame(state, 0.1);
    expect(spy.status).toBe('undercover');
    expect(spy.asteroidId).toBe(zephAst.id);
    expect(zephAst.intelTimer).toBeGreaterThan(0);

    // 2. Test agent capture + ransom recovery
    spy.status = 'captured';
    spy.capturedBy = 'zephyri';
    spy.ransomCost = 400;
    state.factions.player.credits = 2000;
    expect(ransomAgent(state, spy.id).ok).toBe(true);
    expect(spy.status).toBe('stationed');
    expect(spy.capturedBy).toBeNull();

    // 3. Test AI-vs-AI diplomacy matrix
    setFactionRelation(state, 'brak', 'zephyri', -80, 'exact');
    setFactionTreaty(state, 'brak', 'zephyri', 'war');
    expect(getFactionTreaty(state, 'brak', 'zephyri')).toBe('war');
    expect(getFactionTreaty(state, 'zephyri', 'brak')).toBe('war');

    // 4. Test Direct Alien Trade (ores + discounted blueprint)
    const zf = state.factions.zephyri;
    zf.treatyWithPlayer = 'trade';
    zf.credits = 2000;
    if (!zf.blueprints.includes('deep_drill')) zf.blueprints.push('deep_drill');
    home.oreStock.ferrite = 30;
    syncAllFactionOreStocks(state);

    const crBeforeSell = state.factions.player.credits;
    expect(tradeWithAlien(state, 'zephyri', 'sell', 'ferrite', 10).ok).toBe(true);
    expect(state.factions.player.credits).toBeGreaterThan(crBeforeSell);

    expect(buyAlienBlueprint(state, 'zephyri', 'deep_drill').ok).toBe(true);
    expect(state.factions.player.blueprints).toContain('deep_drill');
  });
});

