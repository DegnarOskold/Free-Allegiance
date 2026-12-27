import {
  ADVISORS,
  AI_FACTION_IDS,
  BLUEPRINTS,
  BUILDING_ORDER,
  BUILDINGS,
  ESPIONAGE_OPS,
  FACTION_TEMPLATES,
  ORE_LIST,
  ORES,
  ROCK_TYPES,
  SECONDS_PER_DAY,
  SHIPS,
  WARHEADS,
} from '../data/catalog';
import {
  countFactionBuildings,
  evaluateDiplomaticProposal,
  getColonyRepairRatePerSec,
  getFactionColonies,
  getOreSellMultiplier,
} from '../engine/commands';
import {
  AUTOSAVE_SLOT,
  MANUAL_SLOTS,
  getCompletedDemos,
  getMostRecentSaveSlot,
  listSaveSlots,
} from '../engine/saveSystem';
import {
  DEMO_CATALOG,
  getNextDemoId,
  type DemoDefinition,
  type DemoEvalResult,
  type DemoGroup,
} from '../engine/demos';
import { getFactionPortraitSvg } from '../render/portraits';
import { soundEngine } from '../audio/soundEngine';
import type {
  ActiveDemoSession,
  AdvisorId,
  Asteroid,
  BlueprintId,
  BuildingInstance,
  BuildingType,
  Difficulty,
  DiplomaticActionType,
  EspionageOpType,
  FactionId,
  FleetInFlight,
  GameState,
  SectorSize,
  ShipClass,
  WarheadType,
} from '../types/game';

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatOreCost(cost: Partial<Record<string, number>>): string {
  const parts: string[] = [];
  for (const ore of ORE_LIST) {
    const amt = cost[ore];
    if (amt && amt > 0) parts.push(`${amt}${ORES[ore].short}`);
  }
  return parts.join(' ');
}

export function renderTitleScreen(options: {
  difficulty: Difficulty;
  sectorSize: SectorSize;
}): string {
  const recent = getMostRecentSaveSlot();
  const slots = listSaveSlots();
  const savedSlots = Object.values(slots).filter((s) => s !== null);

  return `
    <div class="title-screen">
      <div class="title-card steel-panel">
        <div class="title-logo">
          <h1>FREE ALLEGIANCE</h1>
          <div class="title-sub">TETRACORP SECTOR COMMAND // EST. 2496</div>
        </div>
        <p class="text-dim" style="text-align:center;margin:0;line-height:1.4;">
          Colonize drifting asteroids, mine exotic ores, negotiate or scheme with alien powers, and command missiles, fleets, and mass-driver engines.
        </p>

        ${
          recent
            ? `<button class="btn btn-green w-full" data-action="continue-recent" data-slot="${escapeHtml(recent.slotKey)}" style="min-height:46px;font-size:14px;">
                ▶ RESUME: ${escapeHtml(recent.sectorName)} (DAY ${recent.stardateDay} • ${recent.credits} Cr)
              </button>`
            : ''
        }

        <button class="btn btn-primary w-full" data-action="open-training-hub" style="min-height:44px;font-size:13px;">
          ◈ TRAINING SIMULATOR — ${getCompletedDemos().length}/${DEMO_CATALOG.length} INTERACTIVE DEMOS
        </button>

        <div class="panel-section inset-box">
          <div class="section-header">
            <span class="section-title">New Sector Charter</span>
            <span class="text-dim mono">4 AI FACTIONS</span>
          </div>

          <div class="col">
            <span class="text-dim mono">DIFFICULTY</span>
            <div class="seg-row">
              ${(['cadet', 'commander', 'overlord'] as Difficulty[])
                .map(
                  (d) => `<button class="btn btn-sm ${options.difficulty === d ? 'btn-active' : ''}" data-action="set-new-difficulty" data-val="${d}">${d.toUpperCase()}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="col">
            <span class="text-dim mono">SECTOR SCALE</span>
            <div class="seg-row">
              ${(['compact', 'standard', 'vast'] as SectorSize[])
                .map(
                  (s) => `<button class="btn btn-sm ${options.sectorSize === s ? 'btn-active' : ''}" data-action="set-new-size" data-val="${s}">${s.toUpperCase()}</button>`
                )
                .join('')}
            </div>
          </div>

          <button class="btn btn-amber w-full" data-action="start-new-game" style="min-height:46px;font-size:14px;margin-top:4px;">
            LAUNCH NEW CAMPAIGN
          </button>
        </div>

        <div class="row-between">
          <button class="btn btn-sm" data-action="open-import-file" style="flex:1;">IMPORT SAVE (.JSON)</button>
          ${
            savedSlots.length > 0
              ? `<button class="btn btn-sm btn-primary" data-action="open-title-saves" style="flex:1;">LOAD SLOT (${savedSlots.length})</button>`
              : ''
          }
          <button class="btn btn-sm" data-action="open-help">MANUAL</button>
        </div>
      </div>
    </div>
  `;
}

export function renderAsteroidMineralsPanel(ast: Asteroid): string {
  if (!ast.scannedByPlayer) {
    return `<div class="text-dim mono" style="font-size:12px;">UNSCANNED — Dispatch a Scout Probe to map mineral veins &amp; deposits.</div>`;
  }

  const veinCounts: Record<string, number> = {};
  for (const t of ast.tiles) {
    if (t.terrain === 'vein' && t.veinOre) {
      veinCounts[t.veinOre] = (veinCounts[t.veinOre] ?? 0) + 1;
    }
  }

  return ORE_LIST.map((ore) => {
    const rich = ast.oreRichness[ore];
    const rem = Math.floor(ast.oreDeposits[ore]);
    const pct = Math.min(100, Math.round((rich / 2) * 100));
    const veins = veinCounts[ore] ?? 0;
    return `<div class="ore-row">
      <span style="color:${ORES[ore].color};font-weight:700;">${ORES[ore].short}</span>
      <div class="ore-bar-bg"><div class="ore-bar-fill" style="width:${pct}%;background:${ORES[ore].color};"></div></div>
      <span class="text-dim">${rem}${veins > 0 ? ` <strong style="color:${ORES[ore].color}">(${veins}v)</strong>` : ''}</span>
    </div>`;
  }).join('');
}

export function renderAsteroidInspector(
  state: GameState,
  ast: Asteroid | null,
  compactMobile: boolean,
  showMobileMinerals = true
): string {
  if (!ast) {
    return `<div class="panel-section inset-box">
      <div class="text-dim mono" style="text-align:center;padding:8px 0;">
        Tap any asteroid to inspect telemetry, ore deposits, or issue orders.
      </div>
    </div>`;
  }

  const rock = ROCK_TYPES[ast.rockType];
  const ownerFaction = ast.owner ? state.factions[ast.owner] : null;
  const isPlayer = ast.owner === 'player';
  const hasIntel = isPlayer || ast.intelTimer > 0;
  const playerColonies = getFactionColonies(state, 'player');
  const hasSiloAnywhere = playerColonies.some(
    (c) => c.missiles.standard + c.missiles.emp + c.missiles.cluster + c.missiles.nuclear > 0
  );
  const hasScoutAnywhere = playerColonies.some((c) => c.stationedShips.scout > 0);
  const hasColShipAnywhere = playerColonies.some((c) => c.stationedShips.colony_ship > 0);
  const hasAttackShipAnywhere = playerColonies.some(
    (c) => c.stationedShips.interceptor + c.stationedShips.frigate > 0
  );
  const hasEngineHere =
    isPlayer &&
    ast.buildings.some((b) => b.type === 'asteroid_engine' && b.buildProgress >= 1 && b.enabled);

  const shipsTotal =
    ast.stationedShips.scout +
    ast.stationedShips.colony_ship +
    ast.stationedShips.interceptor +
    ast.stationedShips.frigate;
  const mslTotal =
    ast.missiles.standard + ast.missiles.emp + ast.missiles.cluster + ast.missiles.nuclear;

  const oreRows = renderAsteroidMineralsPanel(ast);

  const battleHere = (state.battles ?? []).find((b) => b.asteroidId === ast.id) ?? null;
  const fallingHere = (state.surfaceMissiles ?? []).filter((m) => m.asteroidId === ast.id);
  const battleAtkCount = battleHere
    ? battleHere.ships.filter((s) => s.owner === battleHere.attackerFaction && s.hp > 0).length
    : 0;
  const battleDefCount = battleHere
    ? battleHere.ships.filter((s) => s.owner === battleHere.defenderFaction && s.hp > 0).length
    : 0;
  const combatHere = Boolean(battleHere || fallingHere.length > 0);

  return `
    <div class="panel-section inset-box">
      <div class="section-header">
        <div>
          <span class="section-title" style="color:${ownerFaction ? ownerFaction.color : '#cbd5e1'}">${escapeHtml(ast.name)}</span>
          <div class="text-dim mono" style="font-size:11px;">${rock.name} • ${ast.gridSize}×${ast.gridSize}</div>
        </div>
        <span class="tag ${combatHere ? 'tag-war' : ast.owner && ast.owner !== 'player' && state.factions[ast.owner].treatyWithPlayer === 'war' ? 'tag-war' : ''}">
          ${battleHere ? '⚔ ORBITAL BATTLE' : fallingHere.length > 0 ? `▼ MISSILE×${fallingHere.length}` : ownerFaction ? escapeHtml(ownerFaction.name) : 'UNCLAIMED'}
        </span>
      </div>

      ${
        battleHere
          ? `<div class="battle-live-bar">
              <span><strong>${escapeHtml(state.factions[battleHere.attackerFaction].name)}</strong> (${battleAtkCount}) vs <strong>${escapeHtml(state.factions[battleHere.defenderFaction].name)}</strong> (${battleDefCount})</span>
            </div>`
          : fallingHere.length > 0
            ? `<div class="battle-live-bar">
                <span>▼ ${fallingHere.length} WARHEAD${fallingHere.length > 1 ? 'S' : ''} DESCENDING ON SURFACE</span>
              </div>`
            : ''
      }

      ${
        isPlayer
          ? `<div class="kv-grid">
              <div class="kv-cell steel-panel"><span class="kv-k">POWER</span><span class="kv-v ${ast.powerProduced < ast.powerConsumed ? 'text-red' : 'text-cyan'}">${ast.powerProduced}/${ast.powerConsumed} MW</span></div>
              <div class="kv-cell steel-panel"><span class="kv-k">POP / MORALE</span><span class="kv-v">${Math.floor(ast.population)}/${ast.maxPopulation} (${Math.round(ast.morale)}%)</span></div>
              <div class="kv-cell steel-panel"><span class="kv-k">SHIELDS</span><span class="kv-v text-cyan">${Math.round(ast.shieldCurrent)}/${ast.shieldMax}</span></div>
              <div class="kv-cell steel-panel"><span class="kv-k">FORCES</span><span class="kv-v text-amber">S:${shipsTotal} M:${mslTotal}</span></div>
            </div>`
          : hasIntel && ast.owner
            ? `<div class="kv-grid">
                <div class="kv-cell steel-panel"><span class="kv-k">STRUCTURES</span><span class="kv-v">${ast.buildings.length}</span></div>
                <div class="kv-cell steel-panel"><span class="kv-k">SHIELDS</span><span class="kv-v text-cyan">${Math.round(ast.shieldCurrent)}/${ast.shieldMax}</span></div>
                <div class="kv-cell steel-panel"><span class="kv-k">GARRISON</span><span class="kv-v text-amber">${shipsTotal} ships</span></div>
                <div class="kv-cell steel-panel"><span class="kv-k">MISSILES</span><span class="kv-v text-red">${mslTotal}</span></div>
              </div>`
            : ''
      }

      <div class="action-grid">
        ${
          isPlayer
            ? (() => {
                const canReinforceHere = playerColonies.some(
                  (c) => c.id !== ast.id && c.stationedShips.scout + c.stationedShips.colony_ship + c.stationedShips.interceptor + c.stationedShips.frigate > 0
                );
                return `<button class="btn ${combatHere ? 'btn-danger' : 'btn-primary'}" data-action="${combatHere ? 'watch-battle' : 'enter-colony'}" data-id="${ast.id}">${battleHere ? '⚔ WATCH BATTLE' : fallingHere.length > 0 ? '▼ WATCH DEFENSE' : 'SURFACE VIEW'}</button>
                   <button class="btn ${hasEngineHere ? 'btn-amber' : ''}" data-action="start-thruster-target" data-id="${ast.id}" ${hasEngineHere ? '' : 'disabled'}>${ast.thrusterTarget ? 'RE-AIM THRUST' : 'AIM THRUSTER'}</button>
                   ${ast.thrusterTarget ? `<button class="btn btn-sm" data-action="stop-thruster" data-id="${ast.id}">CUT ENGINES</button>` : ''}
                   ${canReinforceHere ? `<button class="btn btn-green btn-sm" data-action="quick-reinforce" data-id="${ast.id}">REINFORCE HERE</button>` : ''}
                   <button class="btn btn-sm" data-action="open-tab" data-tab="fleets">HANGAR & SILOS</button>`;
              })()
            : `
               ${combatHere ? `<button class="btn btn-danger" data-action="watch-battle" data-id="${ast.id}">${battleHere ? '⚔ WATCH BATTLE' : '▼ WATCH STRIKE'}</button>` : ''}
               ${battleHere && battleHere.attackerFaction === 'player' ? `<button class="btn btn-amber" data-action="retreat-battle" data-id="${ast.id}">RETREAT FLEET</button>` : ''}
               ${!ast.scannedByPlayer ? `<button class="btn btn-primary" data-action="quick-scout" data-id="${ast.id}" ${hasScoutAnywhere ? '' : 'disabled'}>SEND SCOUT</button>` : ''}
               ${ast.owner === null ? `<button class="btn btn-green" data-action="quick-colonize" data-id="${ast.id}" ${hasColShipAnywhere ? '' : 'disabled'}>COLONIZE</button>` : ''}
               ${ast.owner !== null ? `<button class="btn btn-danger" data-action="quick-missile-menu" data-id="${ast.id}" ${hasSiloAnywhere ? '' : 'disabled'}>FIRE MISSILE</button>` : ''}
               ${ast.owner !== null ? `<button class="btn btn-amber" data-action="quick-attack" data-id="${ast.id}" ${hasAttackShipAnywhere ? '' : 'disabled'}>RAID FLEET</button>` : ''}
               ${ast.owner !== null ? `<button class="btn" data-action="open-espionage-target" data-id="${ast.id}">ESPIONAGE</button>` : ''}
               ${ast.owner !== null && hasIntel && !combatHere ? `<button class="btn btn-sm" data-action="enter-colony" data-id="${ast.id}">RECON SURFACE</button>` : ''}
              `
        }
      </div>

      ${
        !compactMobile
          ? `<div class="col" style="margin-top:2px;"><span class="text-dim mono">MINERAL VEINS &amp; RESERVES</span>${oreRows}</div>`
          : `<div class="col" style="margin-top:2px;">
              <button class="btn btn-sm w-full" style="justify-content:space-between;" data-action="toggle-mobile-minerals">
                <span>MINERAL VEINS &amp; RESERVES</span>
                <span>${showMobileMinerals ? '▲ HIDE' : '▼ SHOW'}</span>
              </button>
              ${showMobileMinerals ? `<div class="col" style="margin-top:4px;">${oreRows}</div>` : ''}
            </div>`
      }
    </div>
  `;
}

export function renderColonySidebar(
  state: GameState,
  ast: Asteroid,
  buildMode: BuildingType | null,
  selectedBuilding: BuildingInstance | null
): string {
  const isPlayer = ast.owner === 'player';
  const faction = state.factions.player;
  const repairRate = isPlayer ? getColonyRepairRatePerSec(state, ast) : 0;

  const selectedHtml = selectedBuilding
    ? renderSelectedBuildingCard(state, ast, selectedBuilding)
    : '';

  const buildCards = isPlayer
    ? BUILDING_ORDER.map((type) => {
        const def = BUILDINGS[type];
        const locked = Boolean(def.requiresBlueprint && !faction.blueprints.includes(def.requiresBlueprint));
        const oreText = formatOreCost(def.costOres);
        return `<button class="build-card ${buildMode === type ? 'selected' : ''}" data-action="select-build" data-type="${type}" ${locked ? 'disabled' : ''}>
          <div class="build-card-top">
            <span style="color:${def.color}">${def.short}</span>
            <span class="build-card-cost">${def.costCredits}Cr</span>
          </div>
          <div style="font-size:12px;font-weight:600;line-height:1.15;">${def.name}</div>
          <div class="build-card-meta">${locked ? 'LOCKED (BLUEPRINT)' : `${def.powerDelta >= 0 ? '+' : ''}${def.powerDelta}MW ${oreText ? '• ' + oreText : ''}`}</div>
        </button>`;
      }).join('')
    : '<div class="text-dim mono">Live Tactical Surface Feed (Read-Only Enemy Colony)</div>';

  return `
    <div class="panel-section inset-box">
      <div class="section-header">
        <span class="section-title">${escapeHtml(ast.name)} COLONY</span>
        <button class="btn btn-sm" data-action="open-tab" data-tab="sector">SECTOR</button>
      </div>
      <div class="kv-grid">
        <div class="kv-cell steel-panel"><span class="kv-k">POWER</span><span class="kv-v ${ast.powerProduced < ast.powerConsumed ? 'text-red' : 'text-cyan'}">${ast.powerProduced}/${ast.powerConsumed} MW</span></div>
        <div class="kv-cell steel-panel"><span class="kv-k">FOOD / POP</span><span class="kv-v ${ast.foodProduced < ast.population ? 'text-red' : 'text-green'}">${ast.foodProduced}/${Math.floor(ast.population)} (${ast.maxPopulation})</span></div>
        <div class="kv-cell steel-panel"><span class="kv-k">SHIELD</span><span class="kv-v text-cyan">${Math.round(ast.shieldCurrent)}/${ast.shieldMax}</span></div>
        <div class="kv-cell steel-panel"><span class="kv-k">MORALE</span><span class="kv-v text-amber">${Math.round(ast.morale)}%</span></div>
      </div>
      ${repairRate > 0 ? `<div class="tag tag-alliance">REPAIR BAY ONLINE: +${repairRate.toFixed(1)} HP/s</div>` : ''}
      ${ast.empStormTimer > 0 ? `<div class="tag tag-war">EMP DISRUPTION: ${Math.ceil(ast.empStormTimer)}s</div>` : ''}
    </div>

    ${selectedHtml}

    ${
      isPlayer
        ? `<div class="panel-section inset-box">
            <div class="section-header">
              <span class="section-title">Construct Structure</span>
              ${buildMode ? `<button class="btn btn-sm btn-danger" data-action="cancel-build">CANCEL</button>` : '<span class="text-dim mono">TAP TILE</span>'}
            </div>
            ${buildMode ? `<div class="text-dim" style="font-size:12px;">${escapeHtml(BUILDINGS[buildMode].description)}</div>` : ''}
            <div class="build-grid">${buildCards}</div>
          </div>`
        : ''
    }

    <div class="panel-section inset-box">
      <div class="section-header">
        <span class="section-title">Mineral Veins &amp; Reserves</span>
      </div>
      <div class="col">${renderAsteroidMineralsPanel(ast)}</div>
    </div>
  `;
}

function renderQueueStatusBar(
  label: string,
  itemName: string,
  progress: number,
  queueLen: number,
  colorClass: '' | 'cyan' = ''
): string {
  const pct = Math.min(100, Math.max(0, Math.round(progress * 100)));
  const extra = queueLen > 1 ? ` (+${queueLen - 1} queued)` : '';
  return `<div class="queue-box">
    <div class="row-between mono" style="font-size:11px;">
      <span class="${colorClass === 'cyan' ? 'text-cyan' : 'text-amber'}">${label}: ${escapeHtml(itemName)}${extra}</span>
      <span>${pct}%</span>
    </div>
    <div class="queue-progress-track"><div class="queue-progress-fill ${colorClass}" style="width:${pct}%;"></div></div>
  </div>`;
}

export function renderSelectedBuildingCard(
  state: GameState,
  ast: Asteroid,
  b: BuildingInstance
): string {
  const def = BUILDINGS[b.type];
  const isPlayer = ast.owner === 'player';
  const f = state.factions.player;
  const repairRate = isPlayer ? getColonyRepairRatePerSec(state, ast) : 0;

  let specialControls = '';
  if (isPlayer && b.buildProgress >= 1) {
    if (b.type === 'missile_silo') {
      const activeMq = ast.missileQueue[0];
      specialControls = `
        <div class="col" style="margin-top:4px;">
          ${activeMq ? renderQueueStatusBar('FABRICATING', WARHEADS[activeMq.warhead].name, activeMq.progress, ast.missileQueue.length, '') : ''}
          <span class="text-dim mono">FABRICATE WARHEAD (QUEUE: ${ast.missileQueue.length}/6)</span>
          <div class="action-grid">
            ${(['standard', 'emp', 'cluster', 'nuclear'] as WarheadType[])
              .map((w) => {
                const wd = WARHEADS[w];
                const locked = Boolean(wd.requiresBlueprint && !f.blueprints.includes(wd.requiresBlueprint));
                return `<button class="btn btn-sm" data-action="queue-missile" data-id="${ast.id}" data-warhead="${w}" ${locked ? 'disabled' : ''}>
                  +${wd.short} (${ast.missiles[w]}) • ${wd.costCredits}Cr
                </button>`;
              })
              .join('')}
          </div>
          <button class="btn btn-danger btn-sm w-full" data-action="start-missile-target" data-id="${ast.id}">LAUNCH WARHEAD AT TARGET</button>
        </div>`;
    } else if (b.type === 'shipyard') {
      const activeSq = ast.shipQueue[0];
      specialControls = `
        <div class="col" style="margin-top:4px;">
          ${activeSq ? renderQueueStatusBar('CONSTRUCTING', SHIPS[activeSq.shipClass].name, activeSq.progress, ast.shipQueue.length, 'cyan') : ''}
          <span class="text-dim mono">CONSTRUCT SHIP (QUEUE: ${ast.shipQueue.length}/6)</span>
          <div class="action-grid">
            ${(['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[])
              .map((cls) => {
                const sd = SHIPS[cls];
                const locked = Boolean(sd.requiresBlueprint && !f.blueprints.includes(sd.requiresBlueprint));
                return `<button class="btn btn-sm" data-action="queue-ship" data-id="${ast.id}" data-ship="${cls}" ${locked ? 'disabled' : ''}>
                  +${sd.short} (${ast.stationedShips[cls]}) • ${sd.costCredits}Cr
                </button>`;
              })
              .join('')}
          </div>
        </div>`;
    } else if (b.type === 'asteroid_engine') {
      specialControls = `
        <div class="action-grid" style="margin-top:4px;">
          <button class="btn btn-amber btn-sm" data-action="start-thruster-target" data-id="${ast.id}">SET VECTOR</button>
          <button class="btn btn-sm" data-action="stop-thruster" data-id="${ast.id}">CUT THRUST</button>
        </div>`;
    } else if (b.type === 'spy_uplink') {
      specialControls = `<button class="btn btn-primary btn-sm w-full" data-action="open-tab" data-tab="diplomacy">OPEN ESPIONAGE OPS</button>`;
    } else if (b.type === 'repair_bay') {
      const dmgCount = ast.buildings.filter((item) => item.buildProgress >= 1 && item.hp < item.maxHp).length;
      specialControls = `<div class="tag ${dmgCount > 0 ? 'tag-alliance' : ''}">
        ${dmgCount > 0 ? `AUTO-REPAIRING ${dmgCount} DAMAGED STRUCTURE${dmgCount > 1 ? 'S' : ''} (+${repairRate.toFixed(1)} HP/s)` : 'STANDBY — ALL STRUCTURES AT 100% HP'}
      </div>`;
    }
  }

  return `
    <div class="panel-section steel-panel">
      <div class="section-header">
        <span class="section-title" style="color:${def.color}">${def.name}</span>
        <span class="mono text-dim">HP ${b.hp}/${b.maxHp}</span>
      </div>
      <div class="text-dim" style="font-size:12px;">${def.description}</div>
      ${b.buildProgress < 1 ? `<div class="tag tag-amber">CONSTRUCTING ${Math.round(b.buildProgress * 100)}%</div>` : ''}
      ${
        isPlayer && b.buildProgress >= 1 && b.hp < b.maxHp
          ? repairRate > 0
            ? `<div class="tag tag-alliance">AUTO-REPAIRING (+${repairRate.toFixed(1)} HP/s)</div>`
            : `<div class="row-between" style="gap:6px;">
                <span class="text-amber mono" style="font-size:11px;">DAMAGED — BUILD REPAIR BAY</span>
                <button class="btn btn-green btn-sm" data-action="select-build" data-type="repair_bay">BUILD REP</button>
              </div>`
          : ''
      }
      ${
        isPlayer
          ? `<div class="row">
              ${b.type !== 'command_hub' ? `<button class="btn btn-sm" data-action="toggle-building" data-ast="${ast.id}" data-bld="${b.id}">${b.enabled ? 'POWER OFF' : 'POWER ON'}</button>` : ''}
              ${b.type !== 'command_hub' ? `<button class="btn btn-danger btn-sm" data-action="demolish-building" data-ast="${ast.id}" data-bld="${b.id}">DEMOLISH</button>` : ''}
            </div>`
          : ''
      }
      ${specialControls}
    </div>
  `;
}

export function renderTetraCorpOverlay(state: GameState): string {
  const m = state.market;
  const docked = m.convoyDockedTimer > 0;
  const mult = getOreSellMultiplier(state);
  const f = state.factions.player;
  const progressPct = Math.min(100, Math.round(((m.totalSales + f.credits) / m.quotaTarget) * 100));

  const marketRows = ORE_LIST.map((ore) => {
    const def = ORES[ore];
    const stock = Math.floor(f.oreStock[ore]);
    const effPrice = Math.round(m.prices[ore] * mult);
    const trend = m.trends[ore] > 0 ? '<span class="text-green">▲</span>' : m.trends[ore] < 0 ? '<span class="text-red">▼</span>' : '<span class="text-dim">•</span>';
    return `<tr>
      <td><strong style="color:${def.color}">${def.short}</strong> <span class="text-dim ore-long-name">${def.name}</span></td>
      <td>${stock}</td>
      <td>${effPrice} Cr ${trend}</td>
      <td>
        <div class="row" style="gap:4px;flex-wrap:nowrap;">
          <button class="btn btn-sm" data-action="sell-ore" data-ore="${ore}" data-amt="10" ${!docked || stock <= 0 ? 'disabled' : ''}>-10</button>
          <button class="btn btn-sm btn-amber" data-action="sell-ore" data-ore="${ore}" data-amt="${stock}" ${!docked || stock <= 0 ? 'disabled' : ''}>ALL</button>
        </div>
      </td>
    </tr>`;
  }).join('');

  const bpCards = (Object.keys(BLUEPRINTS) as BlueprintId[])
    .map((id) => {
      const bp = BLUEPRINTS[id];
      const owned = f.blueprints.includes(id);
      return `<div class="panel-section steel-panel">
        <div class="row-between">
          <strong class="mono">${bp.name}</strong>
          <span class="tag">${bp.category}</span>
        </div>
        <div class="text-dim">${bp.description}</div>
        <div class="row-between">
          <span class="mono text-amber">${bp.costCredits} Cr</span>
          ${
            owned
              ? '<span class="tag tag-alliance">LICENSED</span>'
              : `<button class="btn btn-sm btn-primary" data-action="buy-blueprint" data-bp="${id}" ${f.credits < bp.costCredits ? 'disabled' : ''}>BUY LICENSE</button>`
          }
        </div>
      </div>`;
    })
    .join('');

  const advisorCards = (Object.keys(ADVISORS) as AdvisorId[])
    .map((id) => {
      const adv = ADVISORS[id];
      const hired = m.hiredAdvisors.includes(id);
      return `<div class="panel-section steel-panel">
        <div class="row-between">
          <div>
            <strong style="color:${adv.color}">${adv.name}</strong>
            <div class="text-dim mono" style="font-size:11px;">${adv.role}</div>
          </div>
          <span class="mono text-dim">-${adv.upkeepPerDay} Cr/d</span>
        </div>
        <div class="text-dim">${adv.bonusText}</div>
        <div class="row-between">
          <span class="mono text-amber">Sign: ${adv.hireCost} Cr</span>
          ${
            hired
              ? `<button class="btn btn-sm btn-danger" data-action="dismiss-advisor" data-adv="${id}">DISMISS</button>`
              : `<button class="btn btn-sm btn-green" data-action="hire-advisor" data-adv="${id}" ${f.credits < adv.hireCost ? 'disabled' : ''}>HIRE</button>`
          }
        </div>
      </div>`;
    })
    .join('');

  const etaDays = Math.ceil(m.convoyTimer / SECONDS_PER_DAY);
  const dockedDays = Math.ceil(m.convoyDockedTimer / SECONDS_PER_DAY);

  return `
    <div class="overlay-screen">
      <div class="overlay-header">
        <span class="overlay-title">TETRACORP CORPORATE TERMINAL</span>
        <button class="btn btn-sm" data-action="close-overlay">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        <div class="panel-section steel-panel">
          <div class="row-between">
            <div>
              <div class="mono" style="font-size:14px;">
                ORE FREIGHTER:
                ${
                  docked
                    ? `<strong class="text-green">DOCKED (${Math.ceil(m.convoyDockedTimer)}s / ~${dockedDays}d LEFT)</strong>`
                    : `<strong class="text-amber">IN TRANSIT — ETA ~${etaDays} DAYS (${Math.ceil(m.convoyTimer)}s)</strong>`
                }
              </div>
              <div class="text-dim">Sale Price Multiplier: <strong class="text-cyan">×${mult.toFixed(2)}</strong> • Corporate Quota: <strong>${(m.totalSales + f.credits).toLocaleString()} / ${m.quotaTarget.toLocaleString()} Cr (${progressPct}%)</strong></div>
            </div>
            <div class="row">
              ${
                docked
                  ? `<button class="btn btn-amber" data-action="sell-all-surplus">SELL SURPLUS ORES</button>`
                  : `<button class="btn btn-primary" data-action="summon-convoy" ${f.credits < 250 ? 'disabled' : ''}>EXPRESS FREIGHTER (250 Cr)</button>`
              }
            </div>
          </div>
        </div>

        <div class="panel-section inset-box">
          <div class="section-header">
            <span class="section-title">Commodity Exchange (Freighter Docking Required)</span>
            <span class="text-dim mono">TREASURY: ${f.credits.toLocaleString()} Cr</span>
          </div>
          <div style="overflow-x:auto;">
            <table class="market-table">
              <thead><tr><th>Mineral</th><th>Stock</th><th>Unit Price</th><th>Trade</th></tr></thead>
              <tbody>${marketRows}</tbody>
            </table>
          </div>
        </div>

        <div class="section-header"><span class="section-title">Sci-Tek Blueprint Licensing (Available Anytime)</span></div>
        <div class="cards-grid">${bpCards}</div>

        <div class="section-header"><span class="section-title">Sector Command Advisors</span></div>
        <div class="cards-grid">${advisorCards}</div>
      </div>
    </div>
  `;
}

export function renderDiplomacyOverlay(state: GameState, spyTargetAsteroidId: string | null): string {
  const inbox = state.diplomaticInbox.filter((m) => !m.resolved);
  const enemyAsteroids = state.asteroids.filter((a) => a.owner && a.owner !== 'player');
  const chosenSpyTarget =
    enemyAsteroids.find((a) => a.id === spyTargetAsteroidId) ?? enemyAsteroids[0] ?? null;
  const hasSpyArray = countFactionBuildings(state, 'player', 'spy_uplink') > 0;

  const inboxHtml =
    inbox.length > 0
      ? `<div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">Subspace Comms Inbox (${inbox.length})</span></div>
          ${inbox
            .map((msg) => {
              const f = state.factions[msg.from];
              return `<div class="panel-section inset-box">
                <div class="row-between">
                  <strong style="color:${f.color}">${escapeHtml(f.name)}</strong>
                  <span class="text-dim mono">DAY ${msg.day}</span>
                </div>
                <div>${escapeHtml(msg.text)}</div>
                <div class="row">
                  ${
                    msg.kind === 'demand_tribute' || msg.kind === 'offer_trade' || msg.kind === 'offer_peace'
                      ? `<button class="btn btn-sm btn-green" data-action="respond-diplo" data-msg="${msg.id}" data-accept="true">ACCEPT</button>
                         <button class="btn btn-sm btn-danger" data-action="respond-diplo" data-msg="${msg.id}" data-accept="false">REFUSE</button>`
                      : `<button class="btn btn-sm" data-action="respond-diplo" data-msg="${msg.id}" data-accept="true">ACKNOWLEDGE</button>`
                  }
                </div>
              </div>`;
            })
            .join('')}
        </div>`
      : '';

  const factionCards = AI_FACTION_IDS.map((fid) => {
    const f = state.factions[fid];
    const tpl = FACTION_TEMPLATES[fid];
    const colonies = getFactionColonies(state, fid).length;
    const relPct = Math.round(((f.relationToPlayer + 100) / 200) * 100);
    const relColor = f.relationToPlayer >= 20 ? '#4ce07a' : f.relationToPlayer <= -25 ? '#ef5350' : '#f0a830';

    const pending = state.pendingProposals.find((p) => p.targetFaction === fid);
    const giftEval = evaluateDiplomaticProposal(state, fid, 'gift');
    const tradeEval = evaluateDiplomaticProposal(state, fid, 'trade');
    const napEval = evaluateDiplomaticProposal(state, fid, 'non_aggression');
    const allyEval = evaluateDiplomaticProposal(state, fid, 'alliance');
    const peaceEval = evaluateDiplomaticProposal(state, fid, 'peace');
    const tributeEval = evaluateDiplomaticProposal(state, fid, 'demand_tribute');

    const pendingBanner = pending
      ? (() => {
          const pct = Math.min(100, Math.round(((pending.totalSeconds - pending.remainingSeconds) / Math.max(1, pending.totalSeconds)) * 100));
          return `<div class="panel-section inset-box" style="border-color:var(--amber);">
            <div class="row-between mono" style="font-size:11px;">
              <span class="text-amber">ENVOY DELIBERATING: ${pending.action.replace('_', ' ').toUpperCase()}</span>
              <span class="text-cyan">${Math.ceil(pending.remainingSeconds)}s</span>
            </div>
            <div class="relation-track"><div class="relation-fill" style="width:${pct}%;background:var(--amber);"></div></div>
          </div>`;
        })()
      : f.proposalCooldownDays > 0
        ? `<div class="text-dim mono" style="font-size:11px;">Council recess: ${Math.ceil(f.proposalCooldownDays)}d before new treaty talks</div>`
        : '';

    const treatyTagClass =
      f.treatyWithPlayer === 'war'
        ? 'tag-war'
        : f.treatyWithPlayer === 'alliance' || f.treatyWithPlayer === 'trade' || f.treatyWithPlayer === 'non_aggression'
          ? 'tag-alliance'
          : '';

    return `<div class="faction-card steel-panel">
      <div class="faction-head">
        ${getFactionPortraitSvg(fid)}
        <div style="flex:1;min-width:0;">
          <div class="row-between">
            <strong style="color:${f.color};font-size:15px;">${f.name}</strong>
            <span class="tag ${treatyTagClass}">${f.alive ? f.treatyWithPlayer.replace('_', ' ') : 'ELIMINATED'}</span>
          </div>
          <div class="text-dim mono" style="font-size:11px;">${tpl.species} • ${colonies} ${colonies === 1 ? 'Colony' : 'Colonies'}</div>
          <div class="text-dim" style="font-size:12px;margin-top:3px;">${tpl.bio}</div>
        </div>
      </div>

      ${
        f.alive
          ? `
        <div>
          <div class="row-between mono" style="font-size:11px;">
            <span>RELATIONS</span>
            <span style="color:${relColor}">${Math.round(f.relationToPlayer)} / 100</span>
          </div>
          <div class="relation-track"><div class="relation-fill" style="width:${relPct}%;background:${relColor};"></div></div>
        </div>
        ${pendingBanner}
        <div class="action-grid">
          <button class="btn btn-sm" data-action="open-diplo-proposal" data-faction="${fid}" data-act="gift" ${giftEval.allowed ? '' : 'disabled'}>
            ${f.giftCooldownDays > 0 ? `AID (${Math.ceil(f.giftCooldownDays)}d)` : 'SEND AID'}
          </button>
          ${
            f.treatyWithPlayer === 'war'
              ? `<button class="btn btn-sm btn-green" data-action="open-diplo-proposal" data-faction="${fid}" data-act="peace" ${peaceEval.allowed ? '' : 'disabled'}>OFFER PEACE</button>`
              : `<button class="btn btn-sm btn-primary" data-action="open-diplo-proposal" data-faction="${fid}" data-act="trade" ${tradeEval.allowed ? '' : 'disabled'}>${f.treatyWithPlayer === 'trade' ? 'TRADE ✓' : 'TRADE PACT'}</button>`
          }
          ${
            f.treatyWithPlayer !== 'war'
              ? `<button class="btn btn-sm" data-action="open-diplo-proposal" data-faction="${fid}" data-act="non_aggression" ${napEval.allowed ? '' : 'disabled'}>${f.treatyWithPlayer === 'non_aggression' ? 'NON-AGGR ✓' : 'NON-AGGRESS'}</button>
                 <button class="btn btn-sm btn-green" data-action="open-diplo-proposal" data-faction="${fid}" data-act="alliance" ${allyEval.allowed ? '' : 'disabled'}>${f.treatyWithPlayer === 'alliance' ? 'ALLIED ✓' : 'ALLIANCE'}</button>`
              : ''
          }
          <button class="btn btn-sm btn-amber" data-action="open-diplo-proposal" data-faction="${fid}" data-act="demand_tribute" ${tributeEval.allowed ? '' : 'disabled'}>DEMAND TRIBUTE</button>
          ${
            f.treatyWithPlayer !== 'war'
              ? `<button class="btn btn-sm btn-danger" data-action="open-diplo-proposal" data-faction="${fid}" data-act="declare_war">DECLARE WAR</button>`
              : ''
          }
        </div>
      `
          : ''
      }
    </div>`;
  }).join('');

  const spyPanel = `
    <div class="panel-section inset-box">
      <div class="section-header">
        <span class="section-title">Covert Espionage Operations</span>
        <span class="tag ${hasSpyArray ? 'tag-alliance' : 'tag-amber'}">${hasSpyArray ? 'INTEL ARRAY ONLINE' : 'RECON ONLY (BUILD INTEL ARRAY)'}</span>
      </div>
      ${
        enemyAsteroids.length === 0
          ? '<div class="text-dim mono">No alien colonies remain in the sector.</div>'
          : `
        <div class="row">
          <span class="mono text-dim">TARGET OUTPOST:</span>
          <select id="spy-target-select" class="btn btn-sm" style="flex:1;max-width:300px;">
            ${enemyAsteroids
              .map(
                (a) =>
                  `<option value="${a.id}" ${chosenSpyTarget?.id === a.id ? 'selected' : ''}>${escapeHtml(a.name)} (${escapeHtml(state.factions[a.owner!].name)})</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="cards-grid">
          ${(Object.keys(ESPIONAGE_OPS) as EspionageOpType[])
            .map((opId) => {
              const op = ESPIONAGE_OPS[opId];
              const blocked = !hasSpyArray && opId !== 'recon';
              return `<div class="panel-section steel-panel">
                <div class="row-between">
                  <strong class="mono">${op.name}</strong>
                  <span class="text-amber mono">${op.costCredits} Cr</span>
                </div>
                <div class="text-dim">${op.description}</div>
                <button class="btn btn-sm btn-primary" data-action="run-espionage" data-op="${opId}" ${blocked || !chosenSpyTarget ? 'disabled' : ''}>EXECUTE OP</button>
              </div>`;
            })
            .join('')}
        </div>
      `
      }
    </div>
  `;

  return `
    <div class="overlay-screen">
      <div class="overlay-header">
        <span class="overlay-title">DIPLOMACY & COVERT INTEL</span>
        <button class="btn btn-sm" data-action="close-overlay">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        ${inboxHtml}
        <div class="cards-grid">${factionCards}</div>
        ${spyPanel}
      </div>
    </div>
  `;
}

export function renderFleetsOverlay(state: GameState): string {
  const colonies = getFactionColonies(state, 'player');
  const activeMissiles = state.missiles;
  const activeFleets = state.fleets;
  const activeBattles = state.battles ?? [];

  const battlesHtml =
    activeBattles.length > 0
      ? `<div class="panel-section steel-panel" style="border-color:var(--red);">
          <div class="section-header">
            <span class="section-title text-red">⚔ Active Orbital Battles (${activeBattles.length})</span>
            <span class="text-dim mono">LIVE COMBAT</span>
          </div>
          <div class="col">
            ${activeBattles
              .map((btl) => {
                const ast = state.asteroids.find((a) => a.id === btl.asteroidId);
                const atkF = state.factions[btl.attackerFaction];
                const defF = state.factions[btl.defenderFaction];
                const atkCnt = btl.ships.filter((s) => s.owner === btl.attackerFaction && s.hp > 0).length;
                const defCnt = btl.ships.filter((s) => s.owner === btl.defenderFaction && s.hp > 0).length;
                return `<div class="row-between inset-box" style="padding:7px 9px;border-radius:3px;">
                  <div class="mono" style="font-size:12px;">
                    <strong class="text-amber">${escapeHtml(ast?.name ?? 'Unknown')}</strong> —
                    <span style="color:${atkF.color}">${escapeHtml(atkF.name)} (${atkCnt})</span> vs
                    <span style="color:${defF.color}">${escapeHtml(defF.name)} (${defCnt})</span>
                  </div>
                  <div class="row" style="gap:5px;flex-wrap:nowrap;">
                    <button class="btn btn-sm btn-danger" data-action="watch-battle" data-id="${btl.asteroidId}">⚔ WATCH LIVE</button>
                    ${btl.attackerFaction === 'player' ? `<button class="btn btn-sm btn-amber" data-action="retreat-battle" data-id="${btl.asteroidId}">RETREAT</button>` : ''}
                  </div>
                </div>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

  return `
    <div class="overlay-screen">
      <div class="overlay-header">
        <span class="overlay-title">FLEET & ORDNANCE COMMAND</span>
        <button class="btn btn-sm" data-action="close-overlay">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        ${battlesHtml}
        <div class="cards-grid">
          ${colonies
            .map((c) => {
              const hasYard = c.buildings.some((b) => b.type === 'shipyard' && b.buildProgress >= 1);
              const hasSilo = c.buildings.some((b) => b.type === 'missile_silo' && b.buildProgress >= 1);
              const activeShip = c.shipQueue[0];
              const activeMissile = c.missileQueue[0];
              return `<div class="panel-section steel-panel">
                <div class="section-header">
                  <span class="section-title text-cyan">${escapeHtml(c.name)}</span>
                  <button class="btn btn-sm" data-action="enter-colony" data-id="${c.id}">SURFACE</button>
                </div>
                <div class="kv-grid">
                  <div class="kv-cell inset-box"><span class="kv-k">SCOUTS / COLONY</span><span class="kv-v">${c.stationedShips.scout} / ${c.stationedShips.colony_ship}</span></div>
                  <div class="kv-cell inset-box"><span class="kv-k">INT / FRIGATE</span><span class="kv-v">${c.stationedShips.interceptor} / ${c.stationedShips.frigate}</span></div>
                  <div class="kv-cell inset-box"><span class="kv-k">HE / EMP</span><span class="kv-v">${c.missiles.standard} / ${c.missiles.emp}</span></div>
                  <div class="kv-cell inset-box"><span class="kv-k">CLU / NUKE</span><span class="kv-v">${c.missiles.cluster} / ${c.missiles.nuclear}</span></div>
                </div>
                ${activeShip ? renderQueueStatusBar('SHIPYARD', SHIPS[activeShip.shipClass].name, activeShip.progress, c.shipQueue.length, 'cyan') : ''}
                ${activeMissile ? renderQueueStatusBar('SILO', WARHEADS[activeMissile.warhead].name, activeMissile.progress, c.missileQueue.length, '') : ''}
                <div class="action-grid">
                  <button class="btn btn-sm btn-primary" data-action="start-fleet-target" data-id="${c.id}" data-mission="scout" ${c.stationedShips.scout <= 0 ? 'disabled' : ''}>SEND SCOUT</button>
                  <button class="btn btn-sm btn-green" data-action="start-fleet-target" data-id="${c.id}" data-mission="colonize" ${c.stationedShips.colony_ship <= 0 ? 'disabled' : ''}>COLONIZE</button>
                  <button class="btn btn-sm btn-amber" data-action="start-fleet-target" data-id="${c.id}" data-mission="attack" ${c.stationedShips.interceptor + c.stationedShips.frigate <= 0 ? 'disabled' : ''}>DISPATCH RAID</button>
                  <button class="btn btn-sm btn-primary" data-action="start-fleet-target" data-id="${c.id}" data-mission="reinforce" ${colonies.length < 2 || c.stationedShips.interceptor + c.stationedShips.frigate + c.stationedShips.scout <= 0 ? 'disabled' : ''}>REINFORCE</button>
                  <button class="btn btn-sm btn-danger" style="grid-column:span 2;" data-action="start-missile-target" data-id="${c.id}" ${c.missiles.standard + c.missiles.emp + c.missiles.cluster + c.missiles.nuclear <= 0 || !hasSilo ? 'disabled' : ''}>FIRE MISSILE</button>
                </div>
                ${hasYard ? `<div class="row" style="gap:4px;">
                  <button class="btn btn-sm" data-action="queue-ship" data-id="${c.id}" data-ship="scout">+SCT</button>
                  <button class="btn btn-sm" data-action="queue-ship" data-id="${c.id}" data-ship="colony_ship">+COL</button>
                  <button class="btn btn-sm" data-action="queue-ship" data-id="${c.id}" data-ship="interceptor">+INT</button>
                  <button class="btn btn-sm" data-action="queue-ship" data-id="${c.id}" data-ship="frigate" ${state.factions.player.blueprints.includes('frigate_hull') ? '' : 'disabled'}>+FRG</button>
                </div>` : ''}
                ${hasSilo ? `<div class="row" style="gap:4px;">
                  <button class="btn btn-sm" data-action="queue-missile" data-id="${c.id}" data-warhead="standard">+HE</button>
                  <button class="btn btn-sm" data-action="queue-missile" data-id="${c.id}" data-warhead="emp" ${state.factions.player.blueprints.includes('emp_warhead') ? '' : 'disabled'}>+EMP</button>
                  <button class="btn btn-sm" data-action="queue-missile" data-id="${c.id}" data-warhead="cluster" ${state.factions.player.blueprints.includes('cluster_warhead') ? '' : 'disabled'}>+CLU</button>
                  <button class="btn btn-sm" data-action="queue-missile" data-id="${c.id}" data-warhead="nuclear" ${state.factions.player.blueprints.includes('nuclear_warhead') ? '' : 'disabled'}>+NUK</button>
                </div>` : ''}
              </div>`;
            })
            .join('')}
        </div>

        <div class="panel-section inset-box">
          <div class="section-header"><span class="section-title">Active Sector Contacts (${activeFleets.length} Fleets • ${activeMissiles.length + (state.surfaceMissiles ?? []).length} Missiles)</span></div>
          ${
            activeFleets.length === 0 && activeMissiles.length === 0 && (state.surfaceMissiles ?? []).length === 0
              ? '<div class="text-dim mono">No active ships or ordnance in transit.</div>'
              : `
                ${activeFleets
                  .map((flt) => {
                    const target = state.asteroids.find((a) => a.id === flt.targetAsteroidId);
                    const f = state.factions[flt.owner];
                    const cnt = flt.ships.scout + flt.ships.colony_ship + flt.ships.interceptor + flt.ships.frigate;
                    return `<div class="row-between mono" style="font-size:12px;">
                      <span style="color:${f.color}">[${f.name}] ${flt.mission.toUpperCase()} (${cnt} ships) → ${escapeHtml(target?.name ?? 'Unknown')}</span>
                      <div class="row" style="gap:4px;flex-wrap:nowrap;">
                        ${flt.owner === 'player' ? `<button class="btn btn-sm btn-primary" data-action="start-redirect-fleet" data-fleet="${flt.id}">REDIRECT</button>` : ''}
                        <button class="btn btn-sm" data-action="focus-asteroid" data-id="${flt.targetAsteroidId}">LOCATE</button>
                      </div>
                    </div>`;
                  })
                  .join('')}
                ${(state.surfaceMissiles ?? [])
                  .map((sm) => {
                    const target = state.asteroids.find((a) => a.id === sm.asteroidId);
                    const f = state.factions[sm.owner];
                    return `<div class="row-between mono" style="font-size:12px;">
                      <span class="text-red">[DESCENDING • ${WARHEADS[sm.warhead].short}] ${f.name} ▼ ${escapeHtml(target?.name ?? 'Unknown')}</span>
                      <button class="btn btn-sm btn-danger" data-action="watch-battle" data-id="${sm.asteroidId}">WATCH LIVE</button>
                    </div>`;
                  })
                  .join('')}
                ${activeMissiles
                  .map((m) => {
                    const target = state.asteroids.find((a) => a.id === m.targetAsteroidId);
                    const f = state.factions[m.owner];
                    return `<div class="row-between mono" style="font-size:12px;">
                      <span class="text-red">[MISSILE • ${WARHEADS[m.warhead].short}] ${f.name} → ${escapeHtml(target?.name ?? 'Unknown')}</span>
                      <button class="btn btn-sm" data-action="focus-asteroid" data-id="${m.targetAsteroidId}">LOCATE</button>
                    </div>`;
                  })
                  .join('')}
              `
          }
        </div>
      </div>
    </div>
  `;
}

export function renderLogAndSettingsOverlay(state: GameState): string {
  return `
    <div class="overlay-screen">
      <div class="overlay-header">
        <span class="overlay-title">SECTOR LOG & COMMAND SETTINGS</span>
        <button class="btn btn-sm" data-action="close-overlay">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">Tactical Preferences</span></div>
          <div class="action-grid">
            <button class="btn btn-sm ${state.settings.autoPauseOnDanger ? 'btn-active' : ''}" data-action="toggle-setting" data-key="autoPauseOnDanger">AUTO-PAUSE DANGER: ${state.settings.autoPauseOnDanger ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${state.settings.autoPauseOnConvoy ? 'btn-active' : ''}" data-action="toggle-setting" data-key="autoPauseOnConvoy">AUTO-PAUSE CONVOY: ${state.settings.autoPauseOnConvoy ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${state.settings.autoPauseOnDiplomacy ? 'btn-active' : ''}" data-action="toggle-setting" data-key="autoPauseOnDiplomacy">AUTO-PAUSE HAILS: ${state.settings.autoPauseOnDiplomacy ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${state.settings.showVelocityVectors ? 'btn-active' : ''}" data-action="toggle-setting" data-key="showVelocityVectors">DRIFT VECTORS: ${state.settings.showVelocityVectors ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${soundEngine.isAmbientEnabled() ? 'btn-active' : ''}" data-action="toggle-ambient">DEEP-SPACE DRONE: ${soundEngine.isAmbientEnabled() ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm btn-primary" data-action="open-saves">SAVE / LOAD MENU</button>
            <button class="btn btn-sm btn-amber" data-action="open-help">FIELD MANUAL</button>
            <button class="btn btn-sm btn-green" data-action="open-training-hub">TRAINING DEMOS</button>
          </div>
        </div>

        <div class="panel-section inset-box">
          <div class="section-header"><span class="section-title">Chronological Telemetry Log</span></div>
          <div class="col">
            ${state.alerts
              .map(
                (a) => `<div class="toast-item ${a.severity}" style="position:static;pointer-events:auto;">
                  <div class="row-between">
                    <span class="toast-title">DAY ${a.day} — ${escapeHtml(a.title)}</span>
                    ${a.asteroidId ? `<button class="btn btn-sm" data-action="focus-asteroid" data-id="${a.asteroidId}">VIEW</button>` : ''}
                  </div>
                  <div class="toast-detail">${escapeHtml(a.detail)}</div>
                </div>`
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderSaveLoadOverlay(state: GameState | null): string {
  const slots = listSaveSlots();
  const keys = [AUTOSAVE_SLOT, ...MANUAL_SLOTS];

  return `
    <div class="overlay-screen" style="z-index:45;">
      <div class="overlay-header">
        <span class="overlay-title">SAVE / LOAD ARCHIVE</span>
        <div class="row" style="gap:6px;">
          <button class="btn btn-sm btn-amber" data-action="open-help">MANUAL</button>
          <button class="btn btn-sm" data-action="close-saves">✕ CLOSE</button>
        </div>
      </div>
      <div class="overlay-body">
        ${
          state
            ? `<div class="panel-section steel-panel">
                <div class="row-between">
                  <div>
                    <strong class="mono text-amber">${escapeHtml(state.sectorName)} — DAY ${state.stardateDay}</strong>
                    <div class="text-dim">Export a portable .json save file to back up or transfer between iPhone and desktop.</div>
                  </div>
                  <div class="row">
                    <button class="btn btn-amber" data-action="export-save-file">EXPORT .JSON</button>
                    <button class="btn btn-primary" data-action="open-import-file">IMPORT .JSON</button>
                    <button class="btn btn-danger btn-sm" data-action="return-to-title">TITLE MENU</button>
                  </div>
                </div>
              </div>`
            : `<div class="row"><button class="btn btn-primary" data-action="open-import-file">IMPORT .JSON SAVE FILE</button></div>`
        }

        <div class="cards-grid">
          ${keys
            .map((slotKey) => {
              const meta = slots[slotKey];
              const isAuto = slotKey === AUTOSAVE_SLOT;
              const title = isAuto ? 'AUTOSAVE SLOT' : `MANUAL SLOT ${slotKey.replace('slot_', '')}`;
              return `<div class="panel-section steel-panel">
                <div class="row-between">
                  <strong class="mono text-cyan">${title}</strong>
                  ${meta ? `<span class="tag">${meta.difficulty}</span>` : '<span class="tag">EMPTY</span>'}
                </div>
                ${
                  meta
                    ? `<div class="mono" style="font-size:13px;">${escapeHtml(meta.sectorName)} • Day ${meta.stardateDay}</div>
                       <div class="text-dim mono" style="font-size:11px;">${meta.colonies} Colonies • ${meta.credits.toLocaleString()} Cr • ${new Date(meta.savedAtIso).toLocaleString()}</div>`
                    : `<div class="text-dim mono">No campaign recorded in this slot.</div>`
                }
                <div class="row">
                  ${state && !isAuto ? `<button class="btn btn-sm btn-green" data-action="save-slot" data-slot="${slotKey}">SAVE</button>` : ''}
                  ${meta ? `<button class="btn btn-sm btn-primary" data-action="load-slot" data-slot="${slotKey}">LOAD</button>` : ''}
                  ${meta ? `<button class="btn btn-sm btn-danger" data-action="delete-slot" data-slot="${slotKey}">DELETE</button>` : ''}
                </div>
              </div>`;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;
}

export function renderHelpOverlay(): string {
  const oreTableRows = ORE_LIST.map((ore) => {
    const o = ORES[ore];
    return `<tr>
      <td><strong style="color:${o.color}">${o.short}</strong> <span class="text-dim">${o.name}</span></td>
      <td>${o.basePrice} Cr <span class="text-dim">(${o.minPrice}–${o.maxPrice})</span></td>
      <td class="text-dim" style="white-space:normal;">${o.description}</td>
    </tr>`;
  }).join('');

  const buildingRows = BUILDING_ORDER.map((id) => {
    const b = BUILDINGS[id];
    const req = b.requiresBlueprint ? ` • <span class="text-amber">BP: ${BLUEPRINTS[b.requiresBlueprint].name}</span>` : '';
    return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
      <div class="row-between mono" style="font-size:12px;">
        <strong style="color:${b.color}">${b.short} — ${b.name}</strong>
        <span class="text-amber">${b.costCredits} Cr • ${b.powerDelta >= 0 ? '+' : ''}${b.powerDelta} MW • -${b.upkeepCredits} Cr/d</span>
      </div>
      <div class="text-dim" style="font-size:12px;margin-top:2px;">${b.description}${req}</div>
    </div>`;
  }).join('');

  const warheadRows = (['standard', 'emp', 'cluster', 'nuclear'] as WarheadType[])
    .map((id) => {
      const w = WARHEADS[id];
      return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
        <div class="row-between mono" style="font-size:12px;">
          <strong style="color:${w.color}">${w.short} — ${w.name}</strong>
          <span class="text-amber">${w.costCredits} Cr • DMG ${w.damage} • HP ${w.hp}</span>
        </div>
        <div class="text-dim" style="font-size:12px;margin-top:2px;">${w.description}</div>
      </div>`;
    })
    .join('');

  const shipRows = (['scout', 'colony_ship', 'interceptor', 'frigate'] as ShipClass[])
    .map((id) => {
      const s = SHIPS[id];
      return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
        <div class="row-between mono" style="font-size:12px;">
          <strong class="text-cyan">${s.short} — ${s.name}</strong>
          <span class="text-amber">${s.costCredits} Cr • ATK ${s.attack} • SPD ${s.speed}</span>
        </div>
        <div class="text-dim" style="font-size:12px;margin-top:2px;">${s.description}</div>
      </div>`;
    })
    .join('');

  const advisorRows = (Object.keys(ADVISORS) as AdvisorId[])
    .map((id) => {
      const a = ADVISORS[id];
      return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
        <div class="row-between mono" style="font-size:12px;">
          <strong style="color:${a.color}">${a.name} (${a.role})</strong>
          <span class="text-amber">${a.hireCost} Cr • -${a.upkeepPerDay} Cr/d</span>
        </div>
        <div class="text-dim" style="font-size:12px;margin-top:2px;">${a.bonusText}</div>
      </div>`;
    })
    .join('');

  const spyRows = (Object.keys(ESPIONAGE_OPS) as EspionageOpType[])
    .map((id) => {
      const op = ESPIONAGE_OPS[id];
      return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
        <div class="row-between mono" style="font-size:12px;">
          <strong class="text-cyan">${op.name}</strong>
          <span class="text-amber">${op.costCredits} Cr • Base ${Math.round(op.baseSuccess * 100)}%</span>
        </div>
        <div class="text-dim" style="font-size:12px;margin-top:2px;">${op.description}</div>
      </div>`;
    })
    .join('');

  const factionRows = AI_FACTION_IDS.map((fid) => {
    const t = FACTION_TEMPLATES[fid];
    return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
      <div class="row-between mono" style="font-size:12px;">
        <strong style="color:${t.color}">${t.name}</strong>
        <span class="tag">${t.personality}</span>
      </div>
      <div class="text-dim" style="font-size:12px;margin-top:2px;">${t.bio}</div>
    </div>`;
  }).join('');

  return `
    <div class="overlay-screen" style="z-index:46;">
      <div class="overlay-header">
        <span class="overlay-title">TETRACORP COMMAND MANUAL</span>
        <button class="btn btn-sm" data-action="close-help">✕ CLOSE</button>
      </div>
      <div class="overlay-body">

        <div class="panel-section steel-panel">
          <div class="section-header">
            <span class="section-title">1. Mission &amp; Victory Conditions</span>
            <span class="tag tag-amber">TIME: 2s = 1 DAY (AT 1×)</span>
          </div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            You are TetraCorp's Sector Governor in a contested belt of drifting asteroids. Win the campaign via either charter milestone:
            <ul style="margin:6px 0 0 18px;padding:0;display:flex;flex-direction:column;gap:4px;">
              <li><strong class="text-green">Corporate Quota Victory:</strong> Reach the sector charter target (<strong>Cumulative Ore Sales + Current Credits</strong> — shown in the TRADE terminal).</li>
              <li><strong class="text-cyan">Sector Hegemony Victory:</strong> Every surviving alien faction is either <strong>Eliminated</strong> or bound to you in a <strong>Full Sector Alliance</strong>.</li>
              <li><strong class="text-red">Defeat:</strong> All of your colonies are destroyed/captured with no Colony Transports in flight.</li>
            </ul>
          </div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">2. Colony Economy, Power, Food &amp; Repairs</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>Power (MW):</strong> Command Hubs, Solar Collectors (+22 MW), and Fusion Reactors (+75 MW) supply power. If consumption exceeds production (red MW), the colony enters <strong>brownout</strong>—mining, repairs, shipyards, and silos slow down dramatically and Aegis Shields stop recharging.</li>
              <li><strong>Food &amp; Population:</strong> Habitat Domes raise maximum population; Hydroponics Bays provide food. While <code>Food ≥ Population</code>, colonists grow daily and generate <strong>tax credits</strong> (scaled by Morale). If Food falls short, colonists starve and Morale drops.</li>
              <li><strong>Upkeep &amp; Net Income:</strong> Every completed building and hired Advisor deducts daily credits. Trade Pacts (+6 Cr/d) and Alliances (+10 Cr/d) add passive daily revenue.</li>
              <li><strong>Automated Repair Facility (REP):</strong> Just like the 1996 classic, damaged structures are restored automatically over time by building a <strong>Repair Facility</strong> on that colony (stacking multiple bays or hiring the Chief Engineer speeds up repairs). Tap any building to toggle <strong>Power Off</strong> during brownouts or <strong>Demolish</strong> (40% credit salvage).</li>
            </ul>
          </div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">3. Geology, Ore Veins &amp; Minerals</span></div>
          <div class="text-dim" style="line-height:1.45;font-size:13px;">
            Every asteroid has a rock composition (<em>Metallic, Silicate, Carbon-Ice, Volcanic, or Crystalline</em>) determining its ore richness and total underground reserves. Send a <strong>Scout Probe</strong> to scan unclaimed rocks before colonizing. On the isometric surface, <strong>glowing crystal tiles</strong> mark exposed mineral veins (shown as <code>(2v)</code> in the Minerals panel): placing an <strong>Auto Ore Mine</strong> directly on a vein gives <strong>2.15× extraction</strong> for that ore! <strong>Ore Refineries</strong> boost all mines on the asteroid by +45% each (up to 2×).
          </div>
          <div style="overflow-x:auto;margin-top:4px;">
            <table class="market-table">
              <thead><tr><th>Ore</th><th>Value</th><th>Primary Use</th></tr></thead>
              <tbody>${oreTableRows}</tbody>
            </table>
          </div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">4. TetraCorp Freighter, Sci-Tek Blueprints &amp; Advisors</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>Ore Freighter Schedule:</strong> A scheduled TetraCorp Ore Freighter arrives every <strong>120 game days (240s at 1× / 30s at 8×)</strong> and stays docked for <strong>24 days (48s)</strong>. First arrival is ~48 days into a campaign. Market prices shift (<code>▲</code>/<code>▼</code>) each time the freighter departs—hold high-value ores for peak prices, or summon an <strong>Express Freighter (250 Cr)</strong> in a cash crunch.</li>
              <li><strong>Price &amp; Speed Boosts:</strong> Each <strong>TetraCorp Relay</strong> speeds up convoys by +15% and raises ore sell prices by +8%. Trade Pacts and Alliances add +6% each.</li>
              <li><strong>Sci-Tek Blueprints (Available Anytime):</strong> Unlike ore sales, advanced blueprints can be licensed from Sci-Tek HQ <strong>at any time</strong>—no docked freighter required. Once licensed, they unlock across all your colonies permanently.</li>
            </ul>
          </div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Sector Advisors</span></div>
          <div class="col">${advisorRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">5. Colony Structures Reference</span></div>
          <div class="col">${buildingRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">6. Live Surface Combat, Missiles, Orbital Ships &amp; Engines</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>Stationed Orbital Ships &amp; Live Surface Battles:</strong> Ships stationed at a colony hold visible high orbit above its Colony Surface. When dispatched elsewhere they break orbit and fly off; when battle erupts, defenders smoothly descend to combat altitude to engage raiders live! Tap <strong>⚔ WATCH BATTLE</strong> to watch dogfights, send reinforcements mid-fight, or tap <strong>RETREAT</strong> to withdraw attackers.</li>
              <li><strong>Surface-View Missile Defense &amp; Saturation Waves:</strong> Missiles fly all the way to the target asteroid and visibly plunge downward onto its Colony Surface, where operational <strong>Point-Defense Lasers</strong> fire upward to shoot them down mid-air. <strong>Aegis Shields</strong> absorb any warheads that leak through. Use the <strong>Missile Salvo Composer</strong> to launch multi-missile waves simultaneously to overwhelm enemy point-defense lasers, or open with an <strong>EMP</strong> to knock shields &amp; lasers offline!</li>
              <li><strong>Custom Fleet Composer &amp; Mid-Flight Redirect:</strong> Whenever you reinforce or raid, pick exact counts of Scouts, Transports, Interceptors, and Frigates. Tap any friendly fleet in transit on the Sector Map (or click <strong>REDIRECT</strong> in the FLEET tab) to inspect its ETA and reroute it to a new destination mid-flight!</li>
              <li><strong>Capturing vs Destroying Colonies:</strong> Winning an orbital fleet raid breaks colony defenses and <strong>captures the enemy asteroid intact</strong>. Destroying an enemy's Command Hub via missiles or kinetic collisions wipes out the colony completely.</li>
              <li><strong>Mass-Driver Asteroid Engines:</strong> License Mass-Driver Thrusters and build an Engine to steer your entire asteroid across the Sector Map—or <strong>ram an asteroid at high velocity into a rival colony</strong> for massive kinetic shockwave damage!</li>
            </ul>
          </div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Starship Classes (Orbital Shipyard)</span></div>
          <div class="col">${shipRows}</div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Missile Warheads (Missile Silo)</span></div>
          <div class="col">${warheadRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">7. Alien Factions, Diplomacy &amp; Espionage</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>Diplomatic Envoys &amp; Deliberation:</strong> Tapping any diplomatic action opens a <strong>Proposal Confirmation</strong> screen detailing real council decision factors (relations, species doctrine, military deterrence ratio, border proximity, prior treaties, war exhaustion) and estimated acceptance odds. Dispatched envoys take <strong>10–18 game days (20–36s at 1×)</strong> to deliberate before replying in your <strong>Subspace Comms Inbox</strong>.</li>
              <li><strong>Treaty Progression &amp; Cooldowns:</strong> Trade Pacts build trust toward Non-Aggression Pacts, which unlock Full Sector Alliances. Active treaties cannot be spammed, Diplomatic Aid has a 25-day cooldown, rejected proposals incur a council recess, and escrowed Peace reparations are <strong>100% refunded</strong> if rejected.</li>
              <li><strong>Espionage &amp; Counter-Intel:</strong> Anyone can run <em>Deep Telemetry Tap (Recon)</em>; offensive covert ops require a <strong>Subspace Intel Array</strong>. Building an Intel Array on your own colonies also helps thwart enemy Vexari saboteurs.</li>
            </ul>
          </div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Rival Alien Powers</span></div>
          <div class="col">${factionRows}</div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Covert Espionage Operations</span></div>
          <div class="col">${spyRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">8. Controls, Auto-Pause &amp; Saving</span></div>
          <div class="text-dim mono" style="line-height:1.55;font-size:12px;">
            <strong>iPhone / Touch:</strong> Single-finger drag to pan • Two-finger pinch to zoom (or + / − / FIT) • Tap asteroid to inspect Minerals &amp; Orders • In Colony View, scroll the build strip &amp; tap any tile to construct, or tap <strong>ORES</strong> to check mineral veins.<br/><br/>
            <strong>Desktop Hotkeys:</strong> <code>Space</code> Pause • <code>1 / 2 / 3 / 4</code> Speed (1×/2×/4×/8×) • <code>M</code> Sector Map • <code>C</code> Colony Surface • <code>WASD</code>/Arrows Pan • <code>F5</code> Quick-Save • <code>F9</code> Quick-Load • <code>Esc</code> Cancel Mode.<br/><br/>
            <strong>Saving &amp; Cross-Device Transfer:</strong> The game autosaves every 120 days plus supports 5 manual browser slots. Open <strong>SAVE → EXPORT .JSON</strong> to save a portable file to iCloud Drive/Files and <strong>IMPORT .JSON</strong> on any other device.
          </div>
        </div>

      </div>
    </div>
  `;
}

export function renderOutcomeOverlay(state: GameState): string {
  const isWin = state.outcome.status !== 'defeat';
  return `
    <div class="overlay-screen" style="z-index:50;justify-content:center;align-items:center;padding:16px;">
      <div class="title-card steel-panel" style="max-width:480px;">
        <div class="title-logo">
          <h1 style="color:${isWin ? 'var(--green)' : 'var(--red)'}">${isWin ? 'SECTOR SECURED' : 'CHARTER TERMINATED'}</h1>
          <div class="title-sub">${escapeHtml(state.sectorName)} • DAY ${state.outcome.day ?? state.stardateDay}</div>
        </div>
        <p style="text-align:center;margin:0;line-height:1.45;">${escapeHtml(state.outcome.reason ?? '')}</p>
        <div class="kv-grid">
          <div class="kv-cell inset-box"><span class="kv-k">COLONIES CLAIMED</span><span class="kv-v">${state.stats.asteroidsColonized}</span></div>
          <div class="kv-cell inset-box"><span class="kv-k">ENEMIES CAPTURED</span><span class="kv-v">${state.stats.enemyColoniesCaptured}</span></div>
          <div class="kv-cell inset-box"><span class="kv-k">ORE SOLD</span><span class="kv-v text-amber">${state.stats.oreSoldValue.toLocaleString()} Cr</span></div>
          <div class="kv-cell inset-box"><span class="kv-k">MISSILES FIRED / STOPPED</span><span class="kv-v">${state.stats.missilesLaunched} / ${state.stats.missilesIntercepted}</span></div>
        </div>
        <div class="row">
          <button class="btn btn-amber" style="flex:1;" data-action="return-to-title">NEW CAMPAIGN</button>
          <button class="btn btn-primary" style="flex:1;" data-action="continue-sandbox">CONTINUE SANDBOX</button>
        </div>
      </div>
    </div>
  `;
}

export function renderDiplomaticProposalModal(
  state: GameState,
  factionId: FactionId,
  action: DiplomaticActionType
): string {
  const f = state.factions[factionId];
  const assessment = evaluateDiplomaticProposal(state, factionId, action);
  const outlookColor =
    assessment.outlookLabel === 'UNILATERAL'
      ? 'var(--red)'
      : assessment.chancePct >= 65
        ? 'var(--green)'
        : assessment.chancePct >= 40
          ? 'var(--amber)'
          : 'var(--red)';

  const approxDays = Math.max(1, Math.round(assessment.deliberationSeconds / SECONDS_PER_DAY));
  const confirmLabel =
    action === 'declare_war'
      ? 'DECLARE WAR'
      : assessment.costCredits > 0
        ? `DISPATCH ENVOY (${assessment.costCredits} Cr)`
        : 'DISPATCH ENVOY';

  return `
    <div class="overlay-screen" style="z-index:48;justify-content:center;align-items:center;padding:14px;background:rgba(4,8,12,0.88);">
      <div class="title-card steel-panel" style="max-width:480px;max-height:86dvh;overflow-y:auto;">
        <div class="faction-head">
          ${getFactionPortraitSvg(factionId)}
          <div style="flex:1;min-width:0;">
            <div class="section-title" style="font-size:14px;color:${f.color};">${escapeHtml(assessment.title)}</div>
            <div class="text-dim mono" style="font-size:11px;margin-top:2px;">
              ${escapeHtml(f.name)} • Relations: ${Math.round(f.relationToPlayer)} • Treaty: ${f.treatyWithPlayer.replace('_', ' ').toUpperCase()}
            </div>
          </div>
        </div>

        <div class="panel-section inset-box" style="gap:6px;">
          <div style="font-size:13px;line-height:1.4;">${escapeHtml(assessment.summary)}</div>
          <div class="text-green" style="font-size:12px;"><strong>EFFECT:</strong> ${escapeHtml(assessment.benefitsText)}</div>
          <div class="text-amber" style="font-size:12px;"><strong>RISK / TERMS:</strong> ${escapeHtml(assessment.risksText)}</div>
          <div class="row-between mono" style="font-size:12px;margin-top:2px;">
            <span>DELIBERATION TIME: <strong class="text-cyan">${assessment.deliberationSeconds === 0 ? 'IMMEDIATE' : `~${approxDays} DAYS (${assessment.deliberationSeconds}s)`}</strong></span>
            ${assessment.costCredits > 0 ? `<span class="text-amber">COST: ${assessment.costCredits} Cr</span>` : '<span class="text-dim">NO FEE</span>'}
          </div>
        </div>

        ${
          assessment.factors.length > 0
            ? `<div class="panel-section inset-box" style="gap:5px;">
                <div class="row-between mono" style="font-size:11px;">
                  <span class="text-dim">COUNCIL DECISION FACTORS</span>
                  <span style="color:${outlookColor};font-weight:700;">${assessment.outlookLabel} (${assessment.chancePct}%)</span>
                </div>
                <div class="relation-track">
                  <div class="relation-fill" style="width:${assessment.chancePct}%;background:${outlookColor};"></div>
                </div>
                <div class="col" style="gap:3px;margin-top:4px;">
                  ${assessment.factors
                    .map(
                      (fac) => `<div class="row-between mono" style="font-size:11px;">
                        <span class="text-dim">${escapeHtml(fac.label)}</span>
                        <span class="${fac.delta > 0 ? 'text-green' : fac.delta < 0 ? 'text-red' : 'text-dim'}">${fac.delta > 0 ? '+' : ''}${fac.delta}</span>
                      </div>`
                    )
                    .join('')}
                </div>
              </div>`
            : ''
        }

        ${
          !assessment.allowed && assessment.blockReason
            ? `<div class="tag tag-war" style="justify-content:center;padding:6px;">${escapeHtml(assessment.blockReason)}</div>`
            : ''
        }

        <div class="row" style="margin-top:2px;">
          <button class="btn" style="flex:1;" data-action="close-diplo-proposal">CANCEL</button>
          <button class="btn ${action === 'declare_war' ? 'btn-danger' : 'btn-amber'}" style="flex:1.4;" data-action="confirm-diplo-proposal" data-faction="${factionId}" data-act="${action}" ${assessment.allowed ? '' : 'disabled'}>
            ${confirmLabel}
          </button>
        </div>
      </div>
    </div>
  `;
}

export function renderTrainingHubOverlay(hasCampaignToReturn: boolean): string {
  const completed = new Set(getCompletedDemos());
  const groups: DemoGroup[] = [
    'Foundations',
    'Expansion & Economy',
    'Fleets & Offense',
    'Defense',
    'Politics & Special',
  ];

  const groupHtml = groups
    .map((group) => {
      const demos = DEMO_CATALOG.filter((d) => d.group === group);
      return `
        <div class="section-header" style="margin-top:4px;">
          <span class="section-title">${escapeHtml(group)}</span>
          <span class="text-dim mono">${demos.filter((d) => completed.has(d.id)).length}/${demos.length} DONE</span>
        </div>
        <div class="cards-grid">
          ${demos
            .map((d) => {
              const isDone = completed.has(d.id);
              return `<div class="panel-section steel-panel">
                <div class="row-between">
                  <strong class="mono" style="font-size:13px;color:${isDone ? 'var(--green)' : 'var(--amber)'}">
                    #${d.number} ${escapeHtml(d.title)}
                  </strong>
                  <span class="tag ${isDone ? 'tag-alliance' : ''}">${isDone ? '✓ DONE' : d.durationLabel}</span>
                </div>
                <div class="text-dim" style="font-size:12px;line-height:1.4;">${escapeHtml(d.shortDesc)}</div>
                <button class="btn btn-sm ${isDone ? '' : 'btn-primary'} w-full" data-action="start-demo" data-demo="${d.id}">
                  ${isDone ? 'REPLAY DRILL' : '▶ LAUNCH DRILL'}
                </button>
              </div>`;
            })
            .join('')}
        </div>
      `;
    })
    .join('');

  return `
    <div class="overlay-screen" style="z-index:47;">
      <div class="overlay-header">
        <span class="overlay-title">TRAINING SIMULATOR (${completed.size}/${DEMO_CATALOG.length})</span>
        <div class="row" style="gap:6px;">
          ${
            hasCampaignToReturn
              ? `<button class="btn btn-sm btn-green" data-action="return-to-campaign">← CAMPAIGN</button>`
              : ''
          }
          <button class="btn btn-sm" data-action="close-training-hub">✕ CLOSE</button>
        </div>
      </div>
      <div class="overlay-body">
        <div class="panel-section inset-box">
          <div class="text-dim" style="font-size:13px;line-height:1.45;">
            Each drill is a <strong class="text-cyan">standalone, isolated micro-scenario</strong> that explains a system first and then lets you perform it hands-on. Pick any drill in any order — your main campaign saves are never affected.
          </div>
        </div>
        ${groupHtml}
      </div>
    </div>
  `;
}

export function renderDemoBriefingModal(def: DemoDefinition, evalResult: DemoEvalResult): string {
  return `
    <div class="overlay-screen" style="z-index:49;justify-content:center;align-items:center;padding:14px;background:rgba(4,8,12,0.9);">
      <div class="title-card steel-panel" style="max-width:500px;max-height:86dvh;overflow-y:auto;">
        <div class="section-header">
          <span class="section-title" style="font-size:14px;">DRILL #${def.number}: ${escapeHtml(def.title)}</span>
          <span class="tag tag-amber">${escapeHtml(def.group)}</span>
        </div>

        <div class="panel-section inset-box" style="gap:6px;">
          <span class="mono text-cyan" style="font-size:11px;letter-spacing:0.08em;">HOW IT WORKS</span>
          <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:6px;font-size:13px;line-height:1.45;">
            ${def.howItWorks.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
          </ul>
        </div>

        <div class="panel-section inset-box" style="gap:5px;">
          <span class="mono text-amber" style="font-size:11px;letter-spacing:0.08em;">YOUR OBJECTIVES (PERFORM THESE NOW)</span>
          <div class="col" style="gap:4px;">
            ${evalResult.tasks
              .map(
                (t) => `<div class="mono" style="font-size:12px;color:${t.done ? 'var(--green)' : 'var(--text-main)'}">
                  ${t.done ? '☑' : '☐'} ${escapeHtml(t.label)}
                </div>`
              )
              .join('')}
          </div>
        </div>

        <div class="row">
          <button class="btn" style="flex:1;" data-action="exit-demo-to-hub">TRAINING HUB</button>
          <button class="btn btn-amber" style="flex:1.5;min-height:44px;" data-action="begin-demo-drill">▶ BEGIN DRILL</button>
        </div>
      </div>
    </div>
  `;
}

export function renderDemoHudBar(
  def: DemoDefinition,
  session: ActiveDemoSession,
  evalResult: DemoEvalResult
): string {
  const doneCount = evalResult.tasks.filter((t) => t.done).length;
  const totalCount = evalResult.tasks.length;
  const nextTask = evalResult.tasks.find((t) => !t.done);

  if (session.collapsed) {
    return `
      <div class="demo-hud-pill steel-panel">
        <span class="mono text-amber" style="font-size:11px;">DRILL #${def.number} (${doneCount}/${totalCount})</span>
        <button class="btn btn-sm btn-primary" data-action="demo-toggle-collapse">SHOW</button>
        <button class="btn btn-sm" data-action="exit-demo-to-hub">HUB</button>
      </div>
    `;
  }

  return `
    <div class="demo-hud-bar steel-panel">
      <div class="row-between" style="gap:6px;">
        <span class="mono text-amber" style="font-size:12px;font-weight:700;">
          DRILL #${def.number}: ${escapeHtml(def.title)} (${doneCount}/${totalCount})
        </span>
        <div class="row" style="gap:4px;flex-wrap:nowrap;">
          <button class="btn btn-sm" data-action="demo-open-briefing">INFO</button>
          <button class="btn btn-sm btn-primary" data-action="demo-locate">LOCATE</button>
          <button class="btn btn-sm" data-action="demo-reset">RESET</button>
          <button class="btn btn-sm" data-action="demo-toggle-collapse">MIN</button>
          <button class="btn btn-sm btn-danger" data-action="exit-demo-to-hub">HUB</button>
        </div>
      </div>
      <div class="demo-task-list">
        ${evalResult.tasks
          .map(
            (t) => `<div class="demo-task-item ${t.done ? 'done' : t.id === nextTask?.id ? 'current' : ''}">
              <span>${t.done ? '☑' : '☐'}</span>
              <span>${escapeHtml(t.label)}</span>
            </div>`
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderDemoOutcomeModal(def: DemoDefinition, session: ActiveDemoSession): string {
  const isPass = session.status === 'completed';
  const nextId = getNextDemoId(def.id);

  return `
    <div class="overlay-screen" style="z-index:50;justify-content:center;align-items:center;padding:16px;background:rgba(4,8,12,0.9);">
      <div class="title-card steel-panel" style="max-width:460px;">
        <div class="title-logo">
          <h1 style="color:${isPass ? 'var(--green)' : 'var(--red)'};font-size:24px;">
            ${isPass ? 'DRILL COMPLETE!' : 'DRILL FAILED'}
          </h1>
          <div class="title-sub">DRILL #${def.number} — ${escapeHtml(def.title)}</div>
        </div>

        <p style="text-align:center;margin:0;line-height:1.45;font-size:13px;">
          ${
            isPass
              ? `Excellent work, Commander. You have mastered <strong>${escapeHtml(def.title)}</strong>!`
              : escapeHtml(session.failReason ?? 'Objective failed.')
          }
        </p>

        ${
          !isPass
            ? `<div class="panel-section inset-box">
                <span class="mono text-amber" style="font-size:11px;">TACTICAL TIP</span>
                <div class="text-dim" style="font-size:12px;line-height:1.4;">${escapeHtml(def.failTip)}</div>
              </div>`
            : ''
        }

        <div class="row">
          <button class="btn" style="flex:1;" data-action="exit-demo-to-hub">TRAINING HUB</button>
          <button class="btn ${isPass ? '' : 'btn-amber'}" style="flex:1;" data-action="demo-reset">${isPass ? 'REPLAY' : '↻ RETRY DRILL'}</button>
          ${
            isPass && nextId
              ? `<button class="btn btn-green" style="flex:1.2;" data-action="start-demo" data-demo="${nextId}">NEXT DRILL →</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export interface FleetComposerDraft {
  fromAsteroidId: string;
  targetAsteroidId: string | null;
  mission: 'scout' | 'colonize' | 'attack' | 'reinforce';
  ships: Record<ShipClass, number>;
}

export interface MissileSalvoDraft {
  fromAsteroidId: string;
  targetAsteroidId: string | null;
  warheads: Record<WarheadType, number>;
}

export function renderFleetInspector(state: GameState, fleet: FleetInFlight): string {
  const target = state.asteroids.find((a) => a.id === fleet.targetAsteroidId);
  const f = state.factions[fleet.owner];
  const dist = target ? Math.max(0, Math.hypot(target.x - fleet.x, target.y - fleet.y) - target.radius) : 0;
  const etaSec = fleet.speed > 0 ? Math.ceil(dist / fleet.speed) : 0;
  const totalShips =
    fleet.ships.scout + fleet.ships.colony_ship + fleet.ships.interceptor + fleet.ships.frigate;

  const shipLines = (['frigate', 'interceptor', 'colony_ship', 'scout'] as ShipClass[])
    .filter((cls) => fleet.ships[cls] > 0)
    .map(
      (cls) => `<div class="kv-cell steel-panel">
        <span class="kv-k">${SHIPS[cls].name.toUpperCase()}</span>
        <span class="kv-v text-cyan">×${fleet.ships[cls]}</span>
      </div>`
    )
    .join('');

  return `
    <div class="panel-section inset-box" style="border-color:var(--amber);">
      <div class="section-header">
        <div>
          <span class="section-title text-amber">IN-TRANSIT FLEET (${totalShips})</span>
          <div class="text-dim mono" style="font-size:11px;color:${f.color}">${escapeHtml(f.name)} • SPD ${fleet.speed} u/s</div>
        </div>
        <span class="tag tag-amber">${fleet.mission.toUpperCase()}</span>
      </div>
      <div class="kv-grid">
        <div class="kv-cell steel-panel"><span class="kv-k">DESTINATION</span><span class="kv-v">${escapeHtml(target?.name ?? 'Unknown')}</span></div>
        <div class="kv-cell steel-panel"><span class="kv-k">ETA (AT 1×)</span><span class="kv-v text-cyan">~${etaSec}s</span></div>
        ${shipLines}
      </div>
      ${
        fleet.owner === 'player'
          ? `<div class="action-grid">
              <button class="btn btn-primary" data-action="start-redirect-fleet" data-fleet="${fleet.id}">REDIRECT FLEET</button>
              <button class="btn" data-action="focus-asteroid" data-id="${fleet.targetAsteroidId}">VIEW TARGET</button>
            </div>`
          : ''
      }
    </div>
  `;
}

export function renderFleetComposerModal(state: GameState, draft: FleetComposerDraft): string {
  const playerColonies = getFactionColonies(state, 'player');
  const origin = playerColonies.find((c) => c.id === draft.fromAsteroidId) ?? playerColonies[0];
  if (!origin) return '';

  const shipClasses: ShipClass[] = ['frigate', 'interceptor', 'colony_ship', 'scout'];
  let totalSelected = 0;
  let minSpeed = 999;
  let totalAtk = 0;
  for (const cls of shipClasses) {
    const qty = Math.min(origin.stationedShips[cls], Math.max(0, draft.ships[cls] ?? 0));
    totalSelected += qty;
    if (qty > 0) {
      minSpeed = Math.min(minSpeed, SHIPS[cls].speed);
      totalAtk += SHIPS[cls].attack * qty;
    }
  }

  const validOrigins = playerColonies.filter(
    (c) =>
      c.id !== draft.targetAsteroidId &&
      c.stationedShips.scout + c.stationedShips.colony_ship + c.stationedShips.interceptor + c.stationedShips.frigate > 0
  );

  const validTargets = state.asteroids.filter((a) => {
    if (a.id === origin.id) return false;
    if (draft.mission === 'reinforce') return a.owner === 'player';
    if (draft.mission === 'colonize') return a.owner === null;
    if (draft.mission === 'attack') return a.owner !== null && a.owner !== 'player';
    return true;
  });

  const selectedTarget = draft.targetAsteroidId
    ? state.asteroids.find((a) => a.id === draft.targetAsteroidId) ?? null
    : null;

  const missionTitle =
    draft.mission === 'reinforce'
      ? 'COMPOSE REINFORCEMENT FLEET'
      : draft.mission === 'attack'
        ? 'COMPOSE STRIKE FLEET'
        : draft.mission === 'colonize'
          ? 'COMPOSE COLONIZATION FLEET'
          : 'COMPOSE SCOUT WING';

  const rowsHtml = shipClasses
    .map((cls) => {
      const avail = origin.stationedShips[cls];
      const cur = Math.min(avail, Math.max(0, draft.ships[cls] ?? 0));
      const sd = SHIPS[cls];
      return `<div class="stepper-row inset-box">
        <div style="flex:1;min-width:0;">
          <div class="mono" style="font-size:12px;font-weight:700;">${sd.name} <span class="text-dim">(Avail: ${avail})</span></div>
          <div class="text-dim mono" style="font-size:10.5px;">ATK ${sd.attack} • HP ${sd.hp} • SPD ${sd.speed}</div>
        </div>
        <div class="row" style="gap:4px;flex-wrap:nowrap;">
          <button class="btn btn-sm stepper-btn" data-action="fleet-draft-step" data-ship="${cls}" data-delta="-1" ${cur <= 0 ? 'disabled' : ''}>−</button>
          <span class="mono text-amber" style="min-width:22px;text-align:center;font-weight:700;">${cur}</span>
          <button class="btn btn-sm stepper-btn" data-action="fleet-draft-step" data-ship="${cls}" data-delta="1" ${cur >= avail ? 'disabled' : ''}>+</button>
          <button class="btn btn-sm" data-action="fleet-draft-set" data-ship="${cls}" data-val="${avail}" ${avail === 0 || cur === avail ? 'disabled' : ''}>MAX</button>
        </div>
      </div>`;
    })
    .join('');

  return `
    <div class="overlay-screen" style="z-index:48;justify-content:center;align-items:center;padding:14px;background:rgba(4,8,12,0.88);">
      <div class="title-card steel-panel" style="max-width:480px;max-height:88dvh;overflow-y:auto;">
        <div class="section-header">
          <span class="section-title" style="font-size:14px;">${missionTitle}</span>
          <span class="tag tag-amber">${draft.mission.toUpperCase()}</span>
        </div>

        <div class="col" style="gap:6px;">
          ${
            validOrigins.length > 1
              ? `<div class="row-between mono" style="font-size:11px;">
                  <span class="text-dim">LAUNCH FROM:</span>
                  <select id="fleet-draft-origin" class="btn btn-sm" style="flex:1;max-width:250px;">
                    ${validOrigins
                      .map((c) => `<option value="${c.id}" ${c.id === origin.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
                      .join('')}
                  </select>
                </div>`
              : `<div class="mono text-dim" style="font-size:11px;">LAUNCH FROM: <strong class="text-cyan">${escapeHtml(origin.name)}</strong></div>`
          }

          <div class="row-between mono" style="font-size:11px;">
            <span class="text-dim">DESTINATION:</span>
            <select id="fleet-draft-target" class="btn btn-sm" style="flex:1;max-width:250px;">
              <option value="">-- Pick on Sector Map --</option>
              ${validTargets
                .map(
                  (a) =>
                    `<option value="${a.id}" ${selectedTarget?.id === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.owner ? ` (${escapeHtml(state.factions[a.owner].name)})` : ' (Unclaimed)'}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="col" style="gap:6px;">
          <div class="row-between mono" style="font-size:11px;">
            <span class="text-dim">SELECT SHIPS TO INCLUDE</span>
            <div class="row" style="gap:4px;">
              <button class="btn btn-sm" data-action="fleet-draft-all">ALL SHIPS</button>
              <button class="btn btn-sm" data-action="fleet-draft-clear">CLEAR</button>
            </div>
          </div>
          ${rowsHtml}
        </div>

        <div class="kv-grid">
          <div class="kv-cell inset-box"><span class="kv-k">SELECTED SHIPS</span><span class="kv-v text-amber">${totalSelected}</span></div>
          <div class="kv-cell inset-box"><span class="kv-k">WING SPEED / ATK</span><span class="kv-v text-cyan">${totalSelected > 0 ? `${minSpeed} u/s • ${totalAtk}` : '—'}</span></div>
        </div>

        <div class="row">
          <button class="btn" style="flex:0.8;" data-action="close-fleet-composer">CANCEL</button>
          <button class="btn btn-primary" style="flex:1;" data-action="fleet-draft-pick-map" ${totalSelected === 0 ? 'disabled' : ''}>PICK ON MAP</button>
          ${
            selectedTarget
              ? `<button class="btn btn-green" style="flex:1.2;" data-action="fleet-draft-launch" ${totalSelected === 0 ? 'disabled' : ''}>LAUNCH (${totalSelected})</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export function renderMissileSalvoModal(state: GameState, draft: MissileSalvoDraft): string {
  const armedColonies = getFactionColonies(state, 'player').filter(
    (c) =>
      c.buildings.some((b) => b.type === 'missile_silo' && b.buildProgress >= 1 && b.enabled && b.empDisabledTimer <= 0) &&
      c.missiles.standard + c.missiles.emp + c.missiles.cluster + c.missiles.nuclear > 0
  );
  const origin = armedColonies.find((c) => c.id === draft.fromAsteroidId) ?? armedColonies[0];
  if (!origin) return '';

  const warheads: WarheadType[] = ['emp', 'standard', 'cluster', 'nuclear'];
  let totalSelected = 0;
  let totalHp = 0;
  let totalDmg = 0;
  for (const w of warheads) {
    const qty = Math.min(origin.missiles[w], Math.max(0, draft.warheads[w] ?? 0));
    totalSelected += qty;
    totalHp += WARHEADS[w].hp * qty;
    totalDmg += WARHEADS[w].damage * qty;
  }

  const validTargets = state.asteroids.filter((a) => a.id !== origin.id && a.owner !== 'player');
  const selectedTarget = draft.targetAsteroidId
    ? state.asteroids.find((a) => a.id === draft.targetAsteroidId) ?? null
    : null;

  const rowsHtml = warheads
    .map((w) => {
      const avail = origin.missiles[w];
      const cur = Math.min(avail, Math.max(0, draft.warheads[w] ?? 0));
      const wd = WARHEADS[w];
      return `<div class="stepper-row inset-box">
        <div style="flex:1;min-width:0;">
          <div class="mono" style="font-size:12px;font-weight:700;color:${wd.color};">${wd.name} <span class="text-dim">(Stock: ${avail})</span></div>
          <div class="text-dim mono" style="font-size:10.5px;">DMG ${wd.damage} • ARMOR ${wd.hp} HP${wd.empSeconds > 0 ? ` • EMP ${wd.empSeconds}s` : ''}</div>
        </div>
        <div class="row" style="gap:4px;flex-wrap:nowrap;">
          <button class="btn btn-sm stepper-btn" data-action="missile-draft-step" data-warhead="${w}" data-delta="-1" ${cur <= 0 ? 'disabled' : ''}>−</button>
          <span class="mono text-amber" style="min-width:22px;text-align:center;font-weight:700;">${cur}</span>
          <button class="btn btn-sm stepper-btn" data-action="missile-draft-step" data-warhead="${w}" data-delta="1" ${cur >= avail ? 'disabled' : ''}>+</button>
          <button class="btn btn-sm" data-action="missile-draft-set" data-warhead="${w}" data-val="${avail}" ${avail === 0 || cur === avail ? 'disabled' : ''}>ALL</button>
        </div>
      </div>`;
    })
    .join('');

  return `
    <div class="overlay-screen" style="z-index:48;justify-content:center;align-items:center;padding:14px;background:rgba(4,8,12,0.88);">
      <div class="title-card steel-panel" style="max-width:480px;max-height:88dvh;overflow-y:auto;">
        <div class="section-header">
          <span class="section-title text-red" style="font-size:14px;">COMPOSE MISSILE WAVE SALVO</span>
          <span class="tag tag-war">SATURATION STRIKE</span>
        </div>

        <div class="text-dim" style="font-size:12px;line-height:1.35;">
          Launch multiple warheads together as a single coordinated wave to overwhelm surface Point-Defense Lasers.
        </div>

        <div class="col" style="gap:6px;">
          ${
            armedColonies.length > 1
              ? `<div class="row-between mono" style="font-size:11px;">
                  <span class="text-dim">LAUNCH SILO:</span>
                  <select id="missile-draft-origin" class="btn btn-sm" style="flex:1;max-width:250px;">
                    ${armedColonies
                      .map((c) => `<option value="${c.id}" ${c.id === origin.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
                      .join('')}
                  </select>
                </div>`
              : `<div class="mono text-dim" style="font-size:11px;">LAUNCH SILO: <strong class="text-cyan">${escapeHtml(origin.name)}</strong></div>`
          }

          <div class="row-between mono" style="font-size:11px;">
            <span class="text-dim">TARGET:</span>
            <select id="missile-draft-target" class="btn btn-sm" style="flex:1;max-width:250px;">
              <option value="">-- Pick on Sector Map --</option>
              ${validTargets
                .map(
                  (a) =>
                    `<option value="${a.id}" ${selectedTarget?.id === a.id ? 'selected' : ''}>${escapeHtml(a.name)}${a.owner ? ` (${escapeHtml(state.factions[a.owner].name)})` : ' (Unclaimed)'}</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="col" style="gap:6px;">
          <div class="row-between mono" style="font-size:11px;">
            <span class="text-dim">WARHEADS IN WAVE</span>
            <div class="row" style="gap:4px;">
              <button class="btn btn-sm btn-danger" data-action="missile-draft-all">FULL SALVO</button>
              <button class="btn btn-sm" data-action="missile-draft-clear">CLEAR</button>
            </div>
          </div>
          ${rowsHtml}
        </div>

        <div class="kv-grid">
          <div class="kv-cell inset-box"><span class="kv-k">WAVE SIZE</span><span class="kv-v text-red">${totalSelected} MISSILE${totalSelected === 1 ? '' : 'S'}</span></div>
          <div class="kv-cell inset-box"><span class="kv-k">ARMOR / PAYLOAD</span><span class="kv-v text-amber">${totalHp} HP • ${totalDmg} DMG</span></div>
        </div>

        <div class="row">
          <button class="btn" style="flex:0.8;" data-action="close-missile-composer">CANCEL</button>
          <button class="btn btn-primary" style="flex:1;" data-action="missile-draft-pick-map" ${totalSelected === 0 ? 'disabled' : ''}>PICK ON MAP</button>
          ${
            selectedTarget
              ? `<button class="btn btn-danger" style="flex:1.2;" data-action="missile-draft-launch" ${totalSelected === 0 ? 'disabled' : ''}>FIRE WAVE (${totalSelected})</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}



