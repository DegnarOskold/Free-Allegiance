import {
  AGENT_ROLES,
  AI_FACTION_IDS,
  BLUEPRINTS,
  BUILDING_ORDER,
  BUILDINGS,
  CHASSIS_LIST,
  ESPIONAGE_OPS,
  FACTION_TEMPLATES,
  MISSILE_CHASSIS,
  ORE_LIST,
  ORES,
  ROCK_TYPES,
  SECONDS_PER_DAY,
  SHIP_CLASS_LIST,
  SHIPS,
  WARHEAD_LIST,
  WARHEADS,
  totalMissilesInBag,
  totalOreInBag,
  totalShipsInBag,
} from '../data/catalog';
import {
  countFactionBuildings,
  evaluateDiplomaticProposal,
  getColonyRepairRatePerSec,
  getColonySensorRadius,
  getFactionColonies,
  getFactionTreaty,
  getOreSellMultiplier,
  isPointInPlayerSensors,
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
  AgentRole,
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
  LogisticsRole,
  MissileChassis,
  OreBag,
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
          <div class="title-sub">TETRACORP SECTOR COMMAND // FULL EDITION</div>
        </div>
        <p class="text-dim" style="text-align:center;margin:0;line-height:1.4;">
          Manage per-asteroid ore logistics &amp; auto-shuttles, sensor networks &amp; stealth, physical agents, 6 alien powers, modular missiles, marine capture, and mass-driver engines.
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
            <span class="text-dim mono">6 AI FACTIONS</span>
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
              ${(
                [
                  ['compact', 'COMPACT (20)'],
                  ['standard', 'STANDARD (36)'],
                  ['vast', 'VAST (54)'],
                ] as [SectorSize, string][]
              )
                .map(
                  ([s, lbl]) => `<button class="btn btn-sm ${options.sectorSize === s ? 'btn-active' : ''}" data-action="set-new-size" data-val="${s}">${lbl}</button>`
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
  const showLocal = ast.owner === 'player';

  return ORE_LIST.map((ore) => {
    const rich = ast.oreRichness[ore] ?? 0;
    const rem = Math.floor(ast.oreDeposits[ore] ?? 0);
    const local = Math.floor(ast.oreStock?.[ore] ?? 0);
    const pct = Math.min(100, Math.round((rich / 2) * 100));
    const veins = veinCounts[ore] ?? 0;
    return `<div class="ore-row">
      <span style="color:${ORES[ore].color};font-weight:700;">${ORES[ore].short}</span>
      <div class="ore-bar-bg"><div class="ore-bar-fill" style="width:${pct}%;background:${ORES[ore].color};"></div></div>
      <span class="text-dim">${showLocal ? `<strong style="color:#e2e8f0">${local}</strong>/` : ''}${rem}${veins > 0 ? ` <strong style="color:${ORES[ore].color}">(${veins}v)</strong>` : ''}</span>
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
        Tap any asteroid or friendly in-transit fleet to inspect telemetry or issue orders.
      </div>
    </div>`;
  }

  const rock = ROCK_TYPES[ast.rockType];
  const ownerFaction = ast.owner ? state.factions[ast.owner] : null;
  const isPlayer = ast.owner === 'player';
  const hasIntel = isPlayer || ast.intelTimer > 0;
  const playerColonies = getFactionColonies(state, 'player');
  const hasSiloAnywhere = playerColonies.some((c) => totalMissilesInBag(c.missiles) > 0);
  const hasScoutAnywhere = playerColonies.some((c) => (c.stationedShips.scout ?? 0) > 0);
  const hasColShipAnywhere = playerColonies.some((c) => (c.stationedShips.colony_ship ?? 0) > 0);
  const hasAttackShipAnywhere = playerColonies.some(
    (c) =>
      (c.stationedShips.interceptor ?? 0) +
        (c.stationedShips.bomber ?? 0) +
        (c.stationedShips.frigate ?? 0) +
        (c.stationedShips.cruiser ?? 0) +
        (c.stationedShips.assault_pod ?? 0) >
      0
  );
  const hasEngineHere =
    isPlayer &&
    ast.buildings.some((b) => b.type === 'asteroid_engine' && b.buildProgress >= 1 && b.enabled);

  const shipsTotal = totalShipsInBag(ast.stationedShips);
  const mslTotal = totalMissilesInBag(ast.missiles);
  const localOre = Math.floor(totalOreInBag(ast.oreStock));
  const sensorRad = isPlayer ? getColonySensorRadius(state, ast) : 0;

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
          <div class="text-dim mono" style="font-size:11px;">${rock.name} • ${ast.gridSize}×${ast.gridSize}${isPlayer ? ` • RADAR ${sensorRad}u` : ''}</div>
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

      ${isPlayer && (ast.plagueTimer ?? 0) > 0 ? `<div class="tag tag-war">BIO-PLAGUE OUTBREAK (${Math.ceil(ast.plagueTimer)}s) — BUILD MED!</div>` : ''}

      ${
        isPlayer
          ? `<div class="kv-grid">
              <div class="kv-cell steel-panel"><span class="kv-k">POWER</span><span class="kv-v ${ast.powerProduced < ast.powerConsumed ? 'text-red' : 'text-cyan'}">${ast.powerProduced}/${ast.powerConsumed} MW</span></div>
              <div class="kv-cell steel-panel"><span class="kv-k">ORE VAULT</span><span class="kv-v ${localOre >= ast.oreCapacity * 0.9 ? 'text-amber' : ''}">${localOre}/${ast.oreCapacity}u</span></div>
              <div class="kv-cell steel-panel"><span class="kv-k">TAX / CRIME</span><span class="kv-v ${(ast.crimeLevel ?? 0) >= 40 ? 'text-red' : ''}">${ast.taxRate ?? 10}% • ${Math.round(ast.crimeLevel ?? 0)}%</span></div>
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
                  (c) => c.id !== ast.id && totalShipsInBag(c.stationedShips) > 0
                );
                const canSendCargo = playerColonies.length >= 2 && (ast.stationedShips.freighter ?? 0) > 0 && localOre >= 1;
                return `<button class="btn ${combatHere ? 'btn-danger' : 'btn-primary'}" data-action="${combatHere ? 'watch-battle' : 'enter-colony'}" data-id="${ast.id}">${battleHere ? '⚔ WATCH BATTLE' : fallingHere.length > 0 ? '▼ WATCH DEFENSE' : 'SURFACE VIEW'}</button>
                   <button class="btn ${hasEngineHere ? 'btn-amber' : ''}" data-action="start-thruster-target" data-id="${ast.id}" ${hasEngineHere ? '' : 'disabled'}>${ast.thrusterTarget ? 'RE-AIM THRUST' : 'AIM THRUSTER'}</button>
                   ${ast.thrusterTarget ? `<button class="btn btn-sm" data-action="stop-thruster" data-id="${ast.id}">CUT ENGINES</button>` : ''}
                   ${canReinforceHere ? `<button class="btn btn-green btn-sm" data-action="quick-reinforce" data-id="${ast.id}">REINFORCE HERE</button>` : ''}
                   ${canSendCargo ? `<button class="btn btn-amber btn-sm" data-action="open-cargo-composer" data-id="${ast.id}">SEND CARGO</button>` : ''}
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
          ? `<div class="col" style="margin-top:2px;"><span class="text-dim mono">${isPlayer ? 'LOCAL STOCK / RESERVES' : 'MINERAL VEINS & RESERVES'}</span>${oreRows}</div>`
          : `<div class="col" style="margin-top:2px;">
              <button class="btn btn-sm w-full" style="justify-content:space-between;" data-action="toggle-mobile-minerals">
                <span>${isPlayer ? 'LOCAL ORE & RESERVES' : 'MINERAL VEINS & RESERVES'}</span>
                <span>${showMobileMinerals ? '▲ HIDE' : '▼ SHOW'}</span>
              </button>
              ${showMobileMinerals ? `<div class="col" style="margin-top:4px;">${oreRows}</div>` : ''}
            </div>`
      }
    </div>
  `;
}

export function renderShipClassIconSvg(
  shipClass: ShipClass,
  color: string,
  accent: string,
  size = 16
): string {
  let body = '';
  if (shipClass === 'cruiser') {
    body = `<polygon points="15,0 7,-4.5 2,-9 -11,-9 -8,-3 -11,0 -8,3 -11,9 2,9 7,4.5" fill="${color}" stroke="#090e14" stroke-width="1.4"/>
      <rect x="-2" y="-2.5" width="8" height="5" fill="#fde047"/>`;
  } else if (shipClass === 'frigate') {
    body = `<polygon points="13,0 4,-5 -4,-9 -10,-6 -8,0 -10,6 -4,9 4,5" fill="${color}" stroke="#090e14" stroke-width="1.4"/>
      <rect x="-1" y="-2" width="6" height="4" fill="#e2f1ff"/>`;
  } else if (shipClass === 'bomber') {
    body = `<polygon points="10,0 2,-9 -8,-8 -5,0 -8,8 2,9" fill="${color}" stroke="#090e14" stroke-width="1.4"/>
      <circle cx="3" cy="0" r="2.3" fill="#fb923c"/>`;
  } else if (shipClass === 'interceptor') {
    body = `<polygon points="12,0 -7,-7.5 -4,0 -7,7.5" fill="${color}" stroke="#090e14" stroke-width="1.4"/>
      <circle cx="3" cy="0" r="1.9" fill="#ffffff"/>`;
  } else if (shipClass === 'assault_pod') {
    body = `<polygon points="10,-3 10,3 3,7 -8,5 -8,-5 3,-7" fill="${color}" stroke="#090e14" stroke-width="1.4"/>
      <rect x="-3" y="-2.5" width="7" height="5" fill="#34d399"/>`;
  } else if (shipClass === 'freighter') {
    body = `<rect x="-9" y="-5.5" width="18" height="11" fill="${color}" stroke="#090e14" stroke-width="1.4"/>
      <rect x="-6" y="-3.5" width="5" height="7" fill="#f0a830"/>
      <rect x="1" y="-3.5" width="5" height="7" fill="#f0a830"/>`;
  } else if (shipClass === 'colony_ship') {
    body = `<rect x="-9" y="-5.5" width="18" height="11" fill="${color}" stroke="#090e14" stroke-width="1.4"/>
      <rect x="-4" y="-2.5" width="8" height="5" fill="${accent}"/>`;
  } else {
    body = `<polygon points="10,0 -6,-5 -3,0 -6,5" fill="${color}" stroke="#090e14" stroke-width="1.4"/>`;
  }

  return `<svg class="ship-icon-svg" width="${size}" height="${size}" viewBox="-14 -12 31 24" aria-hidden="true">${body}</svg>`;
}

export function renderSelectedOrbitalShipCard(
  state: GameState,
  ast: Asteroid,
  shipClass: ShipClass
): string {
  const def = SHIPS[shipClass];
  const countHere = ast.stationedShips[shipClass] ?? 0;
  const isPlayer = ast.owner === 'player';
  const ownerFaction = ast.owner ? state.factions[ast.owner] : state.factions.player;
  const oreText = formatOreCost(def.costOres);
  const empireTotal = isPlayer
    ? getFactionColonies(state, 'player').reduce((acc, c) => acc + (c.stationedShips[shipClass] ?? 0), 0)
    : countHere;

  const specialTags: string[] = [];
  if (def.cargoCapacity) {
    specialTags.push(`<span class="tag tag-amber">CARGO HOLD: ${def.cargoCapacity}u ORE</span>`);
  }
  if (def.sensorRange) {
    specialTags.push(`<span class="tag">MOBILE RADAR: ${def.sensorRange}u</span>`);
  }
  if (def.canCapture) {
    specialTags.push(`<span class="tag tag-alliance">MARINE BOARDING: CAPTURES COLONIES</span>`);
  }
  if (shipClass === 'colony_ship') {
    specialTags.push(`<span class="tag tag-alliance">COLONIZATION: FOUNDS COMMAND HUB</span>`);
  }
  if (def.antiSurfaceBonus && def.antiSurfaceBonus > 1) {
    const bonusPct = Math.round((def.antiSurfaceBonus - 1) * 100);
    specialTags.push(`<span class="tag tag-amber">SIEGE BONUS: +${bonusPct}% VS SHIELDS &amp; SURFACE</span>`);
  }

  return `
    <div class="panel-section steel-panel orbital-ship-card">
      <div class="section-header">
        <div class="row" style="gap:6px;flex-wrap:nowrap;min-width:0;">
          ${renderShipClassIconSvg(shipClass, ownerFaction.color, ownerFaction.accent, 22)}
          <div class="col" style="gap:1px;min-width:0;">
            <span class="section-title" style="color:${ownerFaction.color}">${escapeHtml(def.name)}</span>
            <span class="mono text-dim" style="font-size:10px;">
              ${def.short} • ${isPlayer ? `ORBITING ${escapeHtml(ast.name.toUpperCase())}` : `${escapeHtml(ownerFaction.name.toUpperCase())} GARRISON`}
            </span>
          </div>
        </div>
        <div class="row" style="gap:6px;flex-wrap:nowrap;">
          <span class="tag tag-amber" style="margin:0;">×${countHere}</span>
          <button class="btn btn-sm" style="min-height:26px;padding:2px 7px;" data-action="clear-orbital-ship" aria-label="Close ship info">✕</button>
        </div>
      </div>

      <div class="text-dim" style="font-size:12px;">${escapeHtml(def.description)}</div>

      <div class="kv-grid">
        <div class="kv-cell inset-box">
          <span class="kv-k">ATTACK</span>
          <span class="kv-v text-amber">${def.attack}${def.antiSurfaceBonus && def.antiSurfaceBonus > 1 ? ` <small class="text-dim">(+${Math.round((def.antiSurfaceBonus - 1) * 100)}%)</small>` : ''}</span>
        </div>
        <div class="kv-cell inset-box">
          <span class="kv-k">HULL HP</span>
          <span class="kv-v text-green">${def.hp}</span>
        </div>
        <div class="kv-cell inset-box">
          <span class="kv-k">CRUISE SPD</span>
          <span class="kv-v text-cyan">${def.speed} u/s</span>
        </div>
        <div class="kv-cell inset-box">
          <span class="kv-k">${isPlayer ? 'IN ORBIT / EMPIRE' : 'IN ORBIT'}</span>
          <span class="kv-v text-amber">${isPlayer ? `${countHere} / ${empireTotal}` : `${countHere}`}</span>
        </div>
      </div>

      <div class="row-between mono text-dim" style="font-size:11px;padding:4px 6px;background:var(--bg-inset);border-radius:3px;">
        <span>COST: <strong class="text-amber">${def.costCredits} Cr</strong>${oreText ? ` • ${escapeHtml(oreText)}` : ''}</span>
        <span>BUILD: <strong class="text-cyan">${def.buildTime}s</strong></span>
      </div>

      ${specialTags.length > 0 ? `<div class="row" style="gap:5px;">${specialTags.join('')}</div>` : ''}
    </div>
  `;
}

export function renderColonySidebar(
  state: GameState,
  ast: Asteroid,
  buildMode: BuildingType | null,
  selectedBuilding: BuildingInstance | null,
  selectedOrbitalShip: ShipClass | null = null
): string {
  const isPlayer = ast.owner === 'player';
  const faction = state.factions.player;
  const repairRate = isPlayer ? getColonyRepairRatePerSec(state, ast) : 0;
  const localOre = Math.floor(totalOreInBag(ast.oreStock));
  const stationedAgents = isPlayer
    ? (state.agents ?? []).filter((a) => a.status === 'stationed' && a.asteroidId === ast.id)
    : [];

  const selectedHtml = selectedOrbitalShip && (ast.stationedShips[selectedOrbitalShip] ?? 0) > 0
    ? renderSelectedOrbitalShipCard(state, ast, selectedOrbitalShip)
    : selectedBuilding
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
        <div class="kv-cell steel-panel"><span class="kv-k">MORALE / CRIME</span><span class="kv-v ${(ast.crimeLevel ?? 0) >= 40 ? 'text-red' : 'text-amber'}">${Math.round(ast.morale)}% / ${Math.round(ast.crimeLevel ?? 0)}%</span></div>
      </div>
      ${
        isPlayer
          ? `<div class="col" style="gap:5px;margin-top:2px;">
              <div class="row-between mono" style="font-size:11px;">
                <span class="text-dim">TAX RATE: <strong class="text-amber">${ast.taxRate ?? 10}%</strong></span>
                <div class="row" style="gap:3px;flex-wrap:nowrap;">
                  ${[0, 5, 10, 15, 20]
                    .map(
                      (r) => `<button class="btn btn-sm ${(ast.taxRate ?? 10) === r ? 'btn-active' : ''}" style="min-height:24px;padding:2px 6px;font-size:10px;" data-action="set-tax-rate" data-id="${ast.id}" data-rate="${r}">${r}%</button>`
                    )
                    .join('')}
                </div>
              </div>
              <div class="row-between mono" style="font-size:11px;">
                <span class="text-dim">VAULT: <strong class="${localOre >= ast.oreCapacity * 0.9 ? 'text-amber' : 'text-cyan'}">${localOre}/${ast.oreCapacity}u</strong></span>
                <div class="row" style="gap:3px;flex-wrap:nowrap;">
                  ${(
                    [
                      ['exporter', 'EXP'],
                      ['balanced', 'BAL'],
                      ['depot', 'DEP'],
                    ] as [LogisticsRole, string][]
                  )
                    .map(
                      ([role, lbl]) => `<button class="btn btn-sm ${ast.logisticsRole === role ? 'btn-active' : ''}" style="min-height:24px;padding:2px 6px;font-size:10px;" data-action="set-logistics-role" data-id="${ast.id}" data-role="${role}">${lbl}</button>`
                    )
                    .join('')}
                </div>
              </div>
            </div>`
          : ''
      }
      ${repairRate > 0 ? `<div class="tag tag-alliance">REPAIR BAY ONLINE: +${repairRate.toFixed(1)} HP/s</div>` : ''}
      ${(ast.plagueTimer ?? 0) > 0 ? `<div class="tag tag-war">BIO-PLAGUE: ${Math.ceil(ast.plagueTimer)}s — BUILD MED BAY!</div>` : ''}
      ${ast.empStormTimer > 0 ? `<div class="tag tag-war">EMP DISRUPTION: ${Math.ceil(ast.empStormTimer)}s</div>` : ''}
      ${
        stationedAgents.length > 0
          ? `<div class="col" style="gap:3px;">
              ${stationedAgents
                .map(
                  (a) => `<div class="tag" style="border-color:${a.color};color:${a.color};justify-content:space-between;">
                    <span>★${a.skill} ${escapeHtml(a.name)}</span>
                    <span>${AGENT_ROLES[a.role].short}</span>
                  </div>`
                )
                .join('')}
            </div>`
          : ''
      }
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
        <span class="section-title">${isPlayer ? 'Local Ore Vault & Veins' : 'Mineral Veins & Reserves'}</span>
        ${isPlayer && (ast.stationedShips.freighter ?? 0) > 0 ? `<button class="btn btn-sm btn-amber" data-action="open-cargo-composer" data-id="${ast.id}">SHIP ORE</button>` : ''}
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
            ${WARHEAD_LIST.map((w) => {
              const wd = WARHEADS[w];
              const locked = Boolean(wd.requiresBlueprint && !f.blueprints.includes(wd.requiresBlueprint));
              return `<button class="btn btn-sm" data-action="queue-missile" data-id="${ast.id}" data-warhead="${w}" ${locked ? 'disabled' : ''}>
                +${wd.short} (${ast.missiles[w] ?? 0}) • ${wd.costCredits}Cr
              </button>`;
            }).join('')}
          </div>
          <button class="btn btn-danger btn-sm w-full" data-action="start-missile-target" data-id="${ast.id}">COMPOSE &amp; LAUNCH WAVE</button>
        </div>`;
    } else if (b.type === 'shipyard') {
      const activeSq = ast.shipQueue[0];
      const hasBarracks = ast.buildings.some((x) => x.type === 'troop_barracks' && x.buildProgress >= 1 && x.enabled);
      specialControls = `
        <div class="col" style="margin-top:4px;">
          ${activeSq ? renderQueueStatusBar('CONSTRUCTING', SHIPS[activeSq.shipClass].name, activeSq.progress, ast.shipQueue.length, 'cyan') : ''}
          <span class="text-dim mono">CONSTRUCT SHIP (QUEUE: ${ast.shipQueue.length}/6)</span>
          <div class="action-grid">
            ${SHIP_CLASS_LIST.map((cls) => {
              const sd = SHIPS[cls];
              const locked =
                Boolean(sd.requiresBlueprint && !f.blueprints.includes(sd.requiresBlueprint)) ||
                Boolean(sd.requiresBuilding === 'troop_barracks' && !hasBarracks);
              return `<button class="btn btn-sm" data-action="queue-ship" data-id="${ast.id}" data-ship="${cls}" ${locked ? 'disabled' : ''}>
                +${sd.short} (${ast.stationedShips[cls] ?? 0}) • ${sd.costCredits}Cr
              </button>`;
            }).join('')}
          </div>
        </div>`;
    } else if (b.type === 'asteroid_engine') {
      specialControls = `
        <div class="action-grid" style="margin-top:4px;">
          <button class="btn btn-amber btn-sm" data-action="start-thruster-target" data-id="${ast.id}">SET VECTOR</button>
          <button class="btn btn-sm" data-action="stop-thruster" data-id="${ast.id}">CUT THRUST</button>
        </div>`;
    } else if (b.type === 'spy_uplink') {
      specialControls = `<button class="btn btn-primary btn-sm w-full" data-action="open-tab" data-tab="diplomacy">OPEN ESPIONAGE &amp; AGENTS</button>`;
    } else if (b.type === 'sensor_array') {
      specialControls = `<div class="tag tag-alliance">RADAR COVERAGE: ${getColonySensorRadius(state, ast)}u (STEALTH DETECTION ONLINE)</div>`;
    } else if (b.type === 'ore_silo') {
      specialControls = `<div class="tag">COLONY VAULT: ${Math.floor(totalOreInBag(ast.oreStock))}/${ast.oreCapacity}u (+240u)</div>`;
    } else if (b.type === 'repair_bay') {
      const dmgCount = ast.buildings.filter((item) => item.buildProgress >= 1 && item.hp < item.maxHp).length;
      specialControls = `<div class="tag ${dmgCount > 0 ? 'tag-alliance' : ''}">
        ${dmgCount > 0 ? `AUTO-REPAIRING ${dmgCount} STRUCTURE${dmgCount > 1 ? 'S' : ''} (+${repairRate.toFixed(1)} HP/s)` : 'STANDBY — ALL STRUCTURES AT 100% HP'}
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
  const playerColonies = getFactionColonies(state, 'player');
  const enemyColonies = state.asteroids.filter((a) => a.owner && a.owner !== 'player');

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

  const allAgents = state.agents ?? [];
  const activeAgents = allAgents.filter((a) => a.status !== 'available');
  const availableAgents = allAgents.filter((a) => a.status === 'available');

  const activeAgentCards =
    activeAgents.length === 0
      ? '<div class="panel-section inset-box text-dim mono" style="grid-column:1/-1;">No physical agents currently on payroll. Recruit specialists below and station them on colonies (or infiltrate Spies onto enemy rocks!).</div>'
      : activeAgents
          .map((ag) => {
            const rdef = AGENT_ROLES[ag.role];
            const curAst = ag.asteroidId ? state.asteroids.find((a) => a.id === ag.asteroidId) : null;
            const tgtAst = ag.targetAsteroidId ? state.asteroids.find((a) => a.id === ag.targetAsteroidId) : null;
            const stars = '★'.repeat(ag.skill);
            const statusLine =
              ag.status === 'captured'
                ? `<span class="tag tag-war">CAPTURED BY ${escapeHtml(ag.capturedBy ? state.factions[ag.capturedBy].name : 'ALIENS')}</span>`
                : ag.status === 'in_transit'
                  ? `<span class="tag tag-amber">IN TRANSIT → ${escapeHtml(tgtAst?.name ?? '?')} (${Math.ceil(ag.transitTimer)}s)</span>`
                  : ag.status === 'undercover'
                    ? `<span class="tag tag-war">UNDERCOVER @ ${escapeHtml(curAst?.name ?? '?')}</span>`
                    : `<span class="tag tag-alliance">STATIONED @ ${escapeHtml(curAst?.name ?? '?')}</span>`;

            const assignTargets = ag.role === 'spy' ? [...playerColonies, ...enemyColonies] : playerColonies;
            const assignControl =
              ag.status === 'captured'
                ? `<button class="btn btn-sm btn-amber" data-action="ransom-agent" data-agent="${ag.id}" ${f.credits < Math.max(250, ag.ransomCost) ? 'disabled' : ''}>RANSOM (${Math.max(250, ag.ransomCost)} Cr)</button>`
                : `<select class="btn btn-sm agent-assign-select" data-agent="${ag.id}" style="flex:1;min-width:130px;">
                    <option value="">-- Reassign / ${ag.role === 'spy' ? 'Infiltrate' : 'Transfer'} --</option>
                    ${assignTargets
                      .map((ast) => {
                        const isEnemy = ast.owner !== 'player';
                        const selected = ag.status !== 'in_transit' && ag.asteroidId === ast.id;
                        return `<option value="${ast.id}" ${selected ? 'selected' : ''}>${isEnemy ? '🕵 INFILTRATE: ' : '🏠 '}${escapeHtml(ast.name)}${isEnemy && ast.owner ? ` (${escapeHtml(state.factions[ast.owner].name)})` : ''}</option>`;
                      })
                      .join('')}
                  </select>`;

            return `<div class="panel-section steel-panel">
              <div class="row-between">
                <div>
                  <strong style="color:${rdef.color}">${escapeHtml(ag.name)}</strong>
                  <div class="text-dim mono" style="font-size:11px;">${rdef.label} • <span class="text-amber">${stars}</span></div>
                </div>
                <span class="mono text-dim">-${ag.upkeepPerDay} Cr/d</span>
              </div>
              <div class="row-between" style="gap:6px;">${statusLine}</div>
              <div class="text-dim" style="font-size:11.5px;">${rdef.effectText}</div>
              <div class="row" style="gap:5px;">
                ${assignControl}
                <button class="btn btn-sm btn-danger" data-action="dismiss-agent" data-agent="${ag.id}">DISMISS</button>
              </div>
            </div>`;
          })
          .join('');

  const availableAgentCards = availableAgents
    .map((ag) => {
      const rdef = AGENT_ROLES[ag.role];
      const stars = '★'.repeat(ag.skill);
      return `<div class="panel-section steel-panel">
        <div class="row-between">
          <div>
            <strong style="color:${rdef.color}">${escapeHtml(ag.name)}</strong>
            <div class="text-dim mono" style="font-size:11px;">${rdef.label} • <span class="text-amber">${stars}</span></div>
          </div>
          <span class="mono text-dim">-${ag.upkeepPerDay} Cr/d</span>
        </div>
        <div class="text-dim" style="font-size:11.5px;">${rdef.effectText}</div>
        <div class="row-between">
          <span class="mono text-amber">Sign: ${ag.hireCost} Cr</span>
          <button class="btn btn-sm btn-green" data-action="hire-agent" data-agent="${ag.id}" ${f.credits < ag.hireCost ? 'disabled' : ''}>RECRUIT</button>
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

        <div class="section-header">
          <span class="section-title">Active Physical Agents (${activeAgents.length})</span>
          <span class="text-dim mono">STATIONED ON COLONIES</span>
        </div>
        <div class="cards-grid">${activeAgentCards}</div>

        <div class="section-header">
          <span class="section-title">Specialist Recruitment Pool (${availableAgents.length})</span>
          <span class="text-dim mono">COURIER DEPLOYMENT</span>
        </div>
        <div class="cards-grid">${availableAgentCards}</div>

        <div class="section-header"><span class="section-title">Sci-Tek Blueprint Licensing (Available Anytime)</span></div>
        <div class="cards-grid">${bpCards}</div>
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
  const undercoverSpy = chosenSpyTarget
    ? (state.agents ?? []).find(
        (a) => a.role === 'spy' && a.status === 'undercover' && a.asteroidId === chosenSpyTarget.id
      ) ?? null
    : null;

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
    if (!f) return '';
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
    const canDirectTrade = f.alive && f.treatyWithPlayer !== 'war' && f.treatyWithPlayer !== 'hostile';

    // AI-vs-AI diplomatic posture badges
    const aiWars: string[] = [];
    const aiAllies: string[] = [];
    for (const other of AI_FACTION_IDS) {
      if (other === fid || !state.factions[other]?.alive) continue;
      const tr = getFactionTreaty(state, fid, other);
      if (tr === 'war') aiWars.push(state.factions[other].name.split(' ')[0]);
      else if (tr === 'alliance' || tr === 'trade') aiAllies.push(state.factions[other].name.split(' ')[0]);
    }
    const aiMatrixLine =
      aiWars.length > 0 || aiAllies.length > 0
        ? `<div class="mono text-dim" style="font-size:10.5px;">
            ${aiWars.length > 0 ? `<span class="text-red">⚔ WAR: ${escapeHtml(aiWars.join(', '))}</span>` : ''}
            ${aiWars.length > 0 && aiAllies.length > 0 ? ' • ' : ''}
            ${aiAllies.length > 0 ? `<span class="text-green">★ PACT: ${escapeHtml(aiAllies.join(', '))}</span>` : ''}
          </div>`
        : '';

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
          <div class="text-dim mono" style="font-size:11px;">${tpl.species} • ${colonies} ${colonies === 1 ? 'Colony' : 'Colonies'} • Seeks <span style="color:${ORES[f.preferredOre].color}">${ORES[f.preferredOre].short}</span></div>
          <div class="text-dim" style="font-size:12px;margin-top:3px;">${tpl.bio}</div>
          ${aiMatrixLine}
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
          <button class="btn btn-sm btn-amber" style="grid-column:span 2;" data-action="open-alien-trade" data-faction="${fid}" ${canDirectTrade ? '' : 'disabled'}>
            TRADE ORES / TECH (${Math.round(f.credits)} Cr)
          </button>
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
        <span class="tag ${hasSpyArray || undercoverSpy ? 'tag-alliance' : 'tag-amber'}">${
          undercoverSpy
            ? `🕵 UNDERCOVER: ${escapeHtml(undercoverSpy.name)} ★${undercoverSpy.skill}`
            : hasSpyArray
              ? 'INTEL ARRAY ONLINE'
              : 'RECON ONLY (BUILD INTEL ARRAY OR INFILTRATE SPY)'
        }</span>
      </div>
      ${
        enemyAsteroids.length === 0
          ? '<div class="text-dim mono">No alien colonies remain in the sector.</div>'
          : `
        <div class="row">
          <span class="mono text-dim">TARGET OUTPOST:</span>
          <select id="spy-target-select" class="btn btn-sm" style="flex:1;max-width:300px;">
            ${enemyAsteroids
              .map((a) => {
                const hasSpyHere = (state.agents ?? []).some(
                  (ag) => ag.role === 'spy' && ag.status === 'undercover' && ag.asteroidId === a.id
                );
                return `<option value="${a.id}" ${chosenSpyTarget?.id === a.id ? 'selected' : ''}>${hasSpyHere ? '🕵 ' : ''}${escapeHtml(a.name)} (${escapeHtml(state.factions[a.owner!].name)})</option>`;
              })
              .join('')}
          </select>
        </div>
        ${
          undercoverSpy
            ? `<div class="text-green mono" style="font-size:11px;">Undercover asset ${escapeHtml(undercoverSpy.name)} (★${undercoverSpy.skill}) boosts op odds +${undercoverSpy.skill * 8}% &amp; cuts trace risk${undercoverSpy.cooldown > 0 ? ` • Laying low ${Math.ceil(undercoverSpy.cooldown)}s` : ''}. Warning: detection risks capture!</div>`
            : ''
        }
        <div class="cards-grid">
          ${(Object.keys(ESPIONAGE_OPS) as EspionageOpType[])
            .map((opId) => {
              const op = ESPIONAGE_OPS[opId];
              const blocked = (!hasSpyArray && !undercoverSpy && opId !== 'recon') || (undercoverSpy ? undercoverSpy.cooldown > 0 : false);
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
        <span class="overlay-title">DIPLOMACY, TRADE &amp; COVERT INTEL</span>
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
  const visibleMissiles = state.missiles.filter(
    (m) => m.owner === 'player' || isPointInPlayerSensors(state, m.x, m.y, m.cloaked)
  );
  const visibleFleets = state.fleets.filter(
    (flt) => flt.owner === 'player' || isPointInPlayerSensors(state, flt.x, flt.y, flt.cloaked)
  );
  const activeBattles = state.battles ?? [];
  const bps = state.factions.player.blueprints;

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
        <span class="overlay-title">FLEET, CARGO &amp; ORDNANCE COMMAND</span>
        <button class="btn btn-sm" data-action="close-overlay">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        ${battlesHtml}
        <div class="cards-grid">
          ${colonies
            .map((c) => {
              const hasYard = c.buildings.some((b) => b.type === 'shipyard' && b.buildProgress >= 1);
              const hasSilo = c.buildings.some((b) => b.type === 'missile_silo' && b.buildProgress >= 1);
              const hasBarracks = c.buildings.some((b) => b.type === 'troop_barracks' && b.buildProgress >= 1);
              const activeShip = c.shipQueue[0];
              const activeMissile = c.missileQueue[0];
              const combatCount =
                c.stationedShips.interceptor +
                c.stationedShips.bomber +
                c.stationedShips.frigate +
                c.stationedShips.cruiser +
                c.stationedShips.assault_pod;
              const totalShips = totalShipsInBag(c.stationedShips);
              const totalMsls = totalMissilesInBag(c.missiles);
              const localOre = Math.floor(totalOreInBag(c.oreStock));

              return `<div class="panel-section steel-panel">
                <div class="section-header">
                  <span class="section-title text-cyan">${escapeHtml(c.name)} <span class="text-dim">[${c.logisticsRole.slice(0, 3).toUpperCase()}]</span></span>
                  <button class="btn btn-sm" data-action="enter-colony" data-id="${c.id}">SURFACE</button>
                </div>
                <div class="kv-grid">
                  <div class="kv-cell inset-box"><span class="kv-k">SCT / FRT / COL</span><span class="kv-v">${c.stationedShips.scout} / ${c.stationedShips.freighter} / ${c.stationedShips.colony_ship}</span></div>
                  <div class="kv-cell inset-box"><span class="kv-k">INT / BMB / POD</span><span class="kv-v">${c.stationedShips.interceptor} / ${c.stationedShips.bomber} / ${c.stationedShips.assault_pod}</span></div>
                  <div class="kv-cell inset-box"><span class="kv-k">FRG / CRS</span><span class="kv-v">${c.stationedShips.frigate} / ${c.stationedShips.cruiser}</span></div>
                  <div class="kv-cell inset-box"><span class="kv-k">MISSILES / ORE</span><span class="kv-v">${totalMsls} msl • ${localOre}/${c.oreCapacity}u</span></div>
                </div>
                ${activeShip ? renderQueueStatusBar('SHIPYARD', SHIPS[activeShip.shipClass].name, activeShip.progress, c.shipQueue.length, 'cyan') : ''}
                ${activeMissile ? renderQueueStatusBar('SILO', WARHEADS[activeMissile.warhead].name, activeMissile.progress, c.missileQueue.length, '') : ''}
                <div class="action-grid">
                  <button class="btn btn-sm btn-primary" data-action="start-fleet-target" data-id="${c.id}" data-mission="scout" ${c.stationedShips.scout <= 0 ? 'disabled' : ''}>SEND SCOUT</button>
                  <button class="btn btn-sm btn-green" data-action="start-fleet-target" data-id="${c.id}" data-mission="colonize" ${c.stationedShips.colony_ship <= 0 ? 'disabled' : ''}>COLONIZE</button>
                  <button class="btn btn-sm btn-amber" data-action="start-fleet-target" data-id="${c.id}" data-mission="attack" ${combatCount <= 0 ? 'disabled' : ''}>DISPATCH RAID</button>
                  <button class="btn btn-sm btn-primary" data-action="start-fleet-target" data-id="${c.id}" data-mission="reinforce" ${colonies.length < 2 || totalShips <= 0 ? 'disabled' : ''}>REINFORCE</button>
                  <button class="btn btn-sm" data-action="open-cargo-composer" data-id="${c.id}" ${colonies.length < 2 || c.stationedShips.freighter <= 0 || localOre <= 0 ? 'disabled' : ''}>SEND CARGO</button>
                  <button class="btn btn-sm btn-danger" data-action="start-missile-target" data-id="${c.id}" ${totalMsls <= 0 || !hasSilo ? 'disabled' : ''}>FIRE MISSILE</button>
                </div>
                ${hasYard ? `<div class="row" style="gap:4px;">
                  ${SHIP_CLASS_LIST.map((cls) => {
                    const sd = SHIPS[cls];
                    const locked =
                      (sd.requiresBlueprint && !bps.includes(sd.requiresBlueprint)) ||
                      (sd.requiresBuilding === 'troop_barracks' && !hasBarracks);
                    return `<button class="btn btn-sm" data-action="queue-ship" data-id="${c.id}" data-ship="${cls}" ${locked ? 'disabled' : ''} title="${sd.name} (${sd.costCredits} Cr)">+${sd.short}</button>`;
                  }).join('')}
                </div>` : ''}
                ${hasSilo ? `<div class="row" style="gap:4px;">
                  ${WARHEAD_LIST.map((wh) => {
                    const wd = WARHEADS[wh];
                    const locked = wd.requiresBlueprint && !bps.includes(wd.requiresBlueprint);
                    return `<button class="btn btn-sm" data-action="queue-missile" data-id="${c.id}" data-warhead="${wh}" ${locked ? 'disabled' : ''} title="${wd.name} (${wd.costCredits} Cr)">+${wd.short}</button>`;
                  }).join('')}
                </div>` : ''}
              </div>`;
            })
            .join('')}
        </div>

        <div class="panel-section inset-box">
          <div class="section-header"><span class="section-title">Sensor Contacts (${visibleFleets.length} Fleets • ${visibleMissiles.length + (state.surfaceMissiles ?? []).length} Missiles)</span></div>
          ${
            visibleFleets.length === 0 && visibleMissiles.length === 0 && (state.surfaceMissiles ?? []).length === 0
              ? '<div class="text-dim mono">No detected ships or ordnance within sensor coverage.</div>'
              : `
                ${visibleFleets
                  .map((flt) => {
                    const target = state.asteroids.find((a) => a.id === flt.targetAsteroidId);
                    const f = state.factions[flt.owner];
                    const cnt = totalShipsInBag(flt.ships);
                    const cargoAmt = flt.cargo ? Math.round(totalOreInBag(flt.cargo)) : 0;
                    return `<div class="row-between mono" style="font-size:12px;">
                      <span style="color:${f.color}">[${f.name}] ${flt.cloaked ? 'CLOAKED ' : ''}${flt.mission.toUpperCase()} (${cnt} ships${cargoAmt > 0 ? `, ${cargoAmt}u ore` : ''}) → ${escapeHtml(target?.name ?? 'Unknown')}</span>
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
                ${visibleMissiles
                  .map((m) => {
                    const target = state.asteroids.find((a) => a.id === m.targetAsteroidId);
                    const f = state.factions[m.owner];
                    const ch = MISSILE_CHASSIS[m.chassis ?? 'standard'];
                    return `<div class="row-between mono" style="font-size:12px;">
                      <span class="text-red">[${ch.short} • ${WARHEADS[m.warhead].short}] ${f.name} → ${escapeHtml(target?.name ?? 'Unknown')}</span>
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
  const hazardBanner = state.activeHazard
    ? `<div class="panel-section steel-panel" style="border-color:var(--amber);">
        <div class="row-between">
          <strong class="mono text-amber">⚠ ACTIVE SECTOR HAZARD: ${escapeHtml(state.activeHazard.label)}</strong>
          <span class="tag tag-amber">${Math.ceil(state.activeHazard.remainingSeconds)}s LEFT</span>
        </div>
      </div>`
    : '';

  return `
    <div class="overlay-screen">
      <div class="overlay-header">
        <span class="overlay-title">SECTOR LOG &amp; COMMAND SETTINGS</span>
        <button class="btn btn-sm" data-action="close-overlay">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        ${hazardBanner}
        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">Tactical Preferences</span></div>
          <div class="action-grid">
            <button class="btn btn-sm ${state.settings.autoPauseOnDanger ? 'btn-active' : ''}" data-action="toggle-setting" data-key="autoPauseOnDanger">AUTO-PAUSE DANGER: ${state.settings.autoPauseOnDanger ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${state.settings.autoPauseOnConvoy ? 'btn-active' : ''}" data-action="toggle-setting" data-key="autoPauseOnConvoy">AUTO-PAUSE CONVOY: ${state.settings.autoPauseOnConvoy ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${state.settings.autoPauseOnDiplomacy ? 'btn-active' : ''}" data-action="toggle-setting" data-key="autoPauseOnDiplomacy">AUTO-PAUSE HAILS: ${state.settings.autoPauseOnDiplomacy ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${state.settings.showVelocityVectors ? 'btn-active' : ''}" data-action="toggle-setting" data-key="showVelocityVectors">DRIFT VECTORS: ${state.settings.showVelocityVectors ? 'ON' : 'OFF'}</button>
            <button class="btn btn-sm ${state.settings.showSensorRings !== false ? 'btn-active' : ''}" data-action="toggle-setting" data-key="showSensorRings">SENSOR RINGS: ${state.settings.showSensorRings !== false ? 'ON' : 'OFF'}</button>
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

  const chassisRows = CHASSIS_LIST.map((id) => {
    const c = MISSILE_CHASSIS[id];
    const rangeLabel = c.maxRange === 0 ? 'Unlimited' : `${c.maxRange}u`;
    return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
      <div class="row-between mono" style="font-size:12px;">
        <strong class="text-cyan">${c.short} — ${c.name}</strong>
        <span class="text-amber">+${c.extraCredits} Cr • Range ${rangeLabel} • +${c.bonusHp} HP${c.cloaked ? ' • STEALTH' : ''}</span>
      </div>
      <div class="text-dim" style="font-size:12px;margin-top:2px;">${c.description}</div>
    </div>`;
  }).join('');

  const warheadRows = WARHEAD_LIST.map((id) => {
    const w = WARHEADS[id];
    return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
      <div class="row-between mono" style="font-size:12px;">
        <strong style="color:${w.color}">${w.short} — ${w.name}</strong>
        <span class="text-amber">${w.costCredits} Cr • DMG ${w.damage} • HP ${w.hp}</span>
      </div>
      <div class="text-dim" style="font-size:12px;margin-top:2px;">${w.description}</div>
    </div>`;
  }).join('');

  const shipRows = SHIP_CLASS_LIST.map((id) => {
    const s = SHIPS[id];
    return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
      <div class="row-between mono" style="font-size:12px;">
        <strong class="text-cyan">${s.short} — ${s.name}</strong>
        <span class="text-amber">${s.costCredits} Cr • ATK ${s.attack} • HP ${s.hp} • SPD ${s.speed}${s.cargoCapacity ? ` • ${s.cargoCapacity}u ORE` : ''}</span>
      </div>
      <div class="text-dim" style="font-size:12px;margin-top:2px;">${s.description}</div>
    </div>`;
  }).join('');

  const agentRoleRows = (Object.keys(AGENT_ROLES) as AgentRole[])
    .map((role) => {
      const a = AGENT_ROLES[role];
      return `<div class="inset-box" style="padding:7px 9px;border-radius:3px;">
        <div class="row-between mono" style="font-size:12px;">
          <strong style="color:${a.color}">${a.short} — ${a.label}</strong>
          <span class="tag">PHYSICAL AGENT</span>
        </div>
        <div class="text-dim" style="font-size:12px;margin-top:2px;">${a.effectText}</div>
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
        <span class="overlay-title">TETRACORP COMMAND MANUAL (FULL EDITION)</span>
        <button class="btn btn-sm" data-action="close-help">✕ CLOSE</button>
      </div>
      <div class="overlay-body">

        <div class="panel-section steel-panel">
          <div class="section-header">
            <span class="section-title">1. Mission, Classic Pacing &amp; Victory Conditions</span>
            <span class="tag tag-amber">4s = 1 DAY (1×) • UP TO 16×</span>
          </div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            You are TetraCorp's Sector Governor in a vast, living belt of 20–54 drifting asteroids contested by 6 alien powers. <strong>1× speed runs at classic 1996 deliberate pace (4s = 1 game day)</strong> so you can oversee a sprawling empire comfortably, while <strong>2× / 4× / 8× / 16×</strong> fast-forward compresses long builds and voyages.
            <ul style="margin:6px 0 0 18px;padding:0;display:flex;flex-direction:column;gap:4px;">
              <li><strong class="text-green">Corporate Quota Victory:</strong> Reach the sector charter target (<strong>Cumulative Ore Sales + Current Credits</strong> — shown in TRADE).</li>
              <li><strong class="text-cyan">Sector Hegemony Victory:</strong> Every surviving alien faction is either <strong>Eliminated</strong> or bound to you in a <strong>Full Sector Alliance</strong>.</li>
              <li><strong class="text-red">Defeat:</strong> All of your colonies are destroyed/captured with no Colony Transports in flight.</li>
            </ul>
          </div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">2. Colony Governance, Taxes, Crime, Plagues &amp; Hazards</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>Power (MW) &amp; Antimatter:</strong> Command Hubs, Solar Collectors (+22 MW), Fusion Reactors (+75 MW), and late-game <strong>Antimatter Plants (+180 MW)</strong> power your colony. Brownouts stall extraction, shipyards, silos, and shield recharge.</li>
              <li><strong>Tax Rates (0–20%) &amp; Crime:</strong> Adjust each colony's tax rate in Colony View. Higher taxes generate more daily Credits, but taxes above 10% (or low morale) increase <strong>Crime</strong>. High crime siphons tax revenue and triggers riots—build a <strong>Security Center</strong> to suppress crime and thwart enemy spies.</li>
              <li><strong>Bio-Plagues &amp; Medical Centers:</strong> Colony outbreaks (or enemy <em>Bio-Plague Pods</em>) kill colonists and cripple morale. Build a <strong>Medical Center</strong> to boost growth, morale, and cure plagues 3× faster.</li>
              <li><strong>Dynamic Sector Hazards:</strong> Watch for belt-wide <strong>Solar Flares</strong> (cut sensor range &amp; drain shields), <strong>Meteor Showers</strong> (surface damage unless shielded/flak-defended), <strong>Colony Outbreaks</strong>, and lucky <strong>Mineral Vein Strikes</strong>.</li>
              <li><strong>Automated Repair Facility (REP):</strong> Damaged buildings repair automatically when a Repair Facility is present (multiple bays or a stationed Engineer speed it up).</li>
            </ul>
          </div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">3. 8 Minerals, Local Ore Vaults &amp; Automated Cargo Shuttles</span></div>
          <div class="text-dim" style="line-height:1.45;font-size:13px;">
            Every colony stores mined minerals in its <strong>local Ore Vault</strong> (140u base + 240u per <strong>Ore Storage Silo</strong>) and spends local ores when constructing structures, ships, and warheads on that rock! Place <strong>Auto Ore Mines</strong> or late-game <strong>Deep-Core Drills</strong> (2.2×) directly on exposed mineral veins for massive yields.
            <br/><br/>
            <strong>Automated Logistics &amp; Manual Shuttles:</strong> Set mining outposts to <strong>EXPORTER</strong> and industrial/hub rocks to <strong>DEPOT</strong>. Stationed <strong>Cargo Freighters</strong> (80u each) automatically haul surplus ores from Exporters to Depots and fly empty return legs—or tap <strong>SEND CARGO</strong> to manually dispatch any exact ore manifest!
          </div>
          <div style="overflow-x:auto;margin-top:4px;">
            <table class="market-table">
              <thead><tr><th>Ore</th><th>Value</th><th>Primary Use</th></tr></thead>
              <tbody>${oreTableRows}</tbody>
            </table>
          </div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">4. TetraCorp Freighter, Direct Alien Trade &amp; Physical Agents</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>TetraCorp Freighter Schedule:</strong> Arrives every <strong>120 game days (480s at 1× / 30s at 16×)</strong> and stays docked for <strong>24 days (96s)</strong>. Market prices shift on departure; each <strong>TetraCorp Relay</strong> adds +8% ore price and speeds convoys by +15%.</li>
              <li><strong>Direct Alien Trade (DIPLO → TRADE ORES / TECH):</strong> Sell or buy ores directly with any non-hostile alien race—even between TetraCorp visits! Aliens pay <strong>+25% bonus</strong> for their preferred ore, and Trade Pacts/Alliances let you purchase their licensed Sci-Tek blueprints at a discount.</li>
              <li><strong>Physical Agents:</strong> Recruit skilled specialists (1★–5★) in TRADE and transfer them by courier between colonies. Colony bonuses apply specifically to the rock where an agent is stationed; <strong>Covert Agents (SPY)</strong> can infiltrate alien colonies undercover for live intel &amp; boosted sabotage—at real risk of capture &amp; ransom!</li>
            </ul>
          </div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Physical Agent Specialties</span></div>
          <div class="col">${agentRoleRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">5. Colony Structures Reference (${BUILDING_ORDER.length} Structures)</span></div>
          <div class="col">${buildingRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">6. Sensors, Stealth, Modular Missiles, 8 Ships &amp; Marine Capture</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>Sensor Fog-of-War &amp; Cloaking:</strong> Enemy fleets and missiles are only visible inside your cyan <strong>Sensor Coverage Rings</strong> (expanded by <strong>Deep-Space Sensor Arrays</strong>). Fleets launched from a colony with a <strong>Cloaking Field</strong> (or Stealth Chassis missiles) cut enemy detection radius by 65%!</li>
              <li><strong>Deep-Space Fleet Skirmishes:</strong> Hostile fleets passing close in open space engage each other live mid-transit with laser fire—allowing you to intercept raids before they reach your colonies!</li>
              <li><strong>Surface Battles &amp; Marine Barracks Capture:</strong> Winning an orbital raid captures unfortified colonies intact. If an enemy colony operates a <strong>Marine Barracks</strong>, you MUST include at least one surviving <strong>Marine Assault Pod</strong> to capture it intact (otherwise the orbital bombardment razes the colony).</li>
              <li><strong>Surface Missile Defense &amp; Modular Chassis:</strong> Missiles plunge onto the Colony Surface where <strong>Point-Defense Lasers</strong> and <strong>Flak Batteries</strong> (engages 2 missiles per volley!) intercept them live. Choose a <strong>Missile Chassis</strong> (Standard / Heavy Long-Range / Stealth) and combine any of the <strong>7 Warheads</strong> into saturation waves!</li>
              <li><strong>Mass-Driver Engines:</strong> Install a Mass-Driver Engine to steer entire asteroids—or ram rivals for devastating kinetic impact!</li>
            </ul>
          </div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Starship Classes (8 Hulls)</span></div>
          <div class="col">${shipRows}</div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Modular Missile Chassis (3 Boosters)</span></div>
          <div class="col">${chassisRows}</div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Missile Warheads (7 Payloads)</span></div>
          <div class="col">${warheadRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">7. 6 Alien Powers, AI-vs-AI Wars &amp; Espionage</span></div>
          <div class="text-dim" style="line-height:1.5;font-size:13px;">
            <ul style="margin:0 0 0 18px;padding:0;display:flex;flex-direction:column;gap:5px;">
              <li><strong>Living 6-Faction Politics:</strong> All 6 alien empires maintain independent relations, treaties, and active wars <em>with each other</em>—watch their war/pact badges in DIPLO and exploit rival conflicts!</li>
              <li><strong>Diplomatic Envoys &amp; Deliberation:</strong> Proposals show council decision factors and acceptance odds before dispatching an envoy who deliberates over several game days before replying in your Inbox.</li>
              <li><strong>Espionage &amp; Undercover Spies:</strong> Station an undercover Covert Agent on an enemy asteroid (or build a Subspace Intel Array) to execute sabotage, credit siphons, blueprint theft, and mutinies.</li>
            </ul>
          </div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Rival Alien Powers (6 Species)</span></div>
          <div class="col">${factionRows}</div>
          <div class="section-header" style="margin-top:4px;"><span class="section-title">Covert Espionage Operations</span></div>
          <div class="col">${spyRows}</div>
        </div>

        <div class="panel-section steel-panel">
          <div class="section-header"><span class="section-title">8. Controls, Auto-Pause &amp; Saving</span></div>
          <div class="text-dim mono" style="line-height:1.55;font-size:12px;">
            <strong>iPhone / Touch:</strong> Single-finger drag to pan • Two-finger pinch to zoom (or + / − / FIT) • Tap asteroid or in-transit fleet to inspect/redirect • In Colony View, tap <strong>ORES</strong> to inspect local stock &amp; mineral veins.<br/><br/>
            <strong>Desktop Hotkeys:</strong> <code>Space</code> Pause • <code>1 / 2 / 3 / 4 / 5</code> Speed (1×/2×/4×/8×/16×) • <code>M</code> Sector Map • <code>C</code> Colony Surface • <code>WASD</code>/Arrows Pan • <code>F5</code> Quick-Save • <code>F9</code> Quick-Load • <code>Esc</code> Cancel.<br/><br/>
            <strong>Saving &amp; Cross-Device Transfer:</strong> Autosaves every 120 days plus 5 manual slots and portable <code>.json</code> export/import (automatically migrates v1 saves!).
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
  chassis: MissileChassis;
  warheads: Record<WarheadType, number>;
}

export interface CargoComposerDraft {
  fromAsteroidId: string;
  targetAsteroidId: string | null;
  cargo: OreBag;
}

export function renderFleetInspector(state: GameState, fleet: FleetInFlight): string {
  const target = state.asteroids.find((a) => a.id === fleet.targetAsteroidId);
  const f = state.factions[fleet.owner];
  const dist = target ? Math.max(0, Math.hypot(target.x - fleet.x, target.y - fleet.y) - target.radius) : 0;
  const etaSec = fleet.speed > 0 ? Math.ceil(dist / fleet.speed) : 0;
  const totalShips = totalShipsInBag(fleet.ships);

  const shipLines = SHIP_CLASS_LIST
    .filter((cls) => (fleet.ships[cls] ?? 0) > 0)
    .map(
      (cls) => `<div class="kv-cell steel-panel">
        <span class="kv-k">${SHIPS[cls].name.toUpperCase()}</span>
        <span class="kv-v text-cyan">×${fleet.ships[cls]}</span>
      </div>`
    )
    .join('');

  const cargoLines = fleet.cargo
    ? ORE_LIST.filter((o) => (fleet.cargo?.[o] ?? 0) > 0)
        .map(
          (o) => `<div class="kv-cell steel-panel">
            <span class="kv-k" style="color:${ORES[o].color}">${ORES[o].short} CARGO</span>
            <span class="kv-v text-amber">${Math.round(fleet.cargo![o]!)}u</span>
          </div>`
        )
        .join('')
    : '';

  return `
    <div class="panel-section inset-box" style="border-color:var(--amber);">
      <div class="section-header">
        <div>
          <span class="section-title text-amber">IN-TRANSIT FLEET (${totalShips})</span>
          <div class="text-dim mono" style="font-size:11px;color:${f.color}">${escapeHtml(f.name)} • SPD ${fleet.speed} u/s${fleet.cloaked ? ' • CLOAKED' : ''}</div>
        </div>
        <span class="tag tag-amber">${fleet.mission.toUpperCase()}</span>
      </div>
      <div class="kv-grid">
        <div class="kv-cell steel-panel"><span class="kv-k">DESTINATION</span><span class="kv-v">${escapeHtml(target?.name ?? 'Unknown')}</span></div>
        <div class="kv-cell steel-panel"><span class="kv-k">ETA (AT 1×)</span><span class="kv-v text-cyan">~${etaSec}s</span></div>
        ${shipLines}
        ${cargoLines}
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

  const shipClasses: ShipClass[] = [
    'cruiser',
    'frigate',
    'bomber',
    'interceptor',
    'assault_pod',
    'colony_ship',
    'freighter',
    'scout',
  ];
  let totalSelected = 0;
  let minSpeed = 999;
  let totalAtk = 0;
  for (const cls of shipClasses) {
    const qty = Math.min(origin.stationedShips[cls] ?? 0, Math.max(0, draft.ships[cls] ?? 0));
    totalSelected += qty;
    if (qty > 0) {
      minSpeed = Math.min(minSpeed, SHIPS[cls].speed);
      totalAtk += SHIPS[cls].attack * qty;
    }
  }

  const validOrigins = playerColonies.filter(
    (c) => c.id !== draft.targetAsteroidId && totalShipsInBag(c.stationedShips) > 0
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

  const targetHasBarracks =
    draft.mission === 'attack' &&
    selectedTarget &&
    selectedTarget.buildings.some((b) => b.type === 'troop_barracks' && b.buildProgress >= 1 && b.enabled);
  const selectedPods = Math.min(origin.stationedShips.assault_pod ?? 0, Math.max(0, draft.ships.assault_pod ?? 0));

  const missionTitle =
    draft.mission === 'reinforce'
      ? 'COMPOSE REINFORCEMENT FLEET'
      : draft.mission === 'attack'
        ? 'COMPOSE STRIKE FLEET'
        : draft.mission === 'colonize'
          ? 'COMPOSE COLONIZATION FLEET'
          : 'COMPOSE SCOUT WING';

  const visibleClasses = shipClasses.filter(
    (cls) =>
      (origin.stationedShips[cls] ?? 0) > 0 ||
      cls === 'interceptor' ||
      cls === 'frigate' ||
      cls === 'scout' ||
      cls === 'colony_ship'
  );

  const rowsHtml = visibleClasses
    .map((cls) => {
      const avail = origin.stationedShips[cls] ?? 0;
      const cur = Math.min(avail, Math.max(0, draft.ships[cls] ?? 0));
      const sd = SHIPS[cls];
      return `<div class="stepper-row inset-box">
        <div style="flex:1;min-width:0;">
          <div class="mono" style="font-size:12px;font-weight:700;">${sd.name} <span class="text-dim">(Avail: ${avail})</span></div>
          <div class="text-dim mono" style="font-size:10.5px;">ATK ${sd.attack} • HP ${sd.hp} • SPD ${sd.speed}${sd.canCapture ? ' • MARINES' : ''}</div>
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
      <div class="title-card steel-panel" style="max-width:490px;max-height:88dvh;overflow-y:auto;">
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

        ${
          targetHasBarracks && selectedPods === 0
            ? `<div class="tag tag-amber" style="padding:5px 8px;white-space:normal;">⚠ TARGET HAS MARINE BARRACKS — Include Marine Assault Pods to capture intact (otherwise victory razes the colony)!</div>`
            : ''
        }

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
      totalMissilesInBag(c.missiles) > 0
  );
  const origin = armedColonies.find((c) => c.id === draft.fromAsteroidId) ?? armedColonies[0];
  if (!origin) return '';

  const bps = state.factions.player.blueprints;
  const chDef = MISSILE_CHASSIS[draft.chassis ?? 'standard'];

  const warheads: WarheadType[] = ['emp', 'standard', 'bio_plague', 'subverter', 'cluster', 'seismic', 'nuclear'];
  let totalSelected = 0;
  let totalHp = 0;
  let totalDmg = 0;
  for (const w of warheads) {
    const qty = Math.min(origin.missiles[w] ?? 0, Math.max(0, draft.warheads[w] ?? 0));
    totalSelected += qty;
    totalHp += (WARHEADS[w].hp + chDef.bonusHp) * qty;
    totalDmg += WARHEADS[w].damage * qty;
  }

  const chassisCost = chDef.extraCredits * totalSelected;
  const validTargets = state.asteroids.filter((a) => a.id !== origin.id && a.owner !== 'player');
  const selectedTarget = draft.targetAsteroidId
    ? state.asteroids.find((a) => a.id === draft.targetAsteroidId) ?? null
    : null;
  const targetDist = selectedTarget ? Math.round(Math.hypot(selectedTarget.x - origin.x, selectedTarget.y - origin.y)) : 0;
  const outOfRange = selectedTarget !== null && chDef.maxRange > 0 && targetDist > chDef.maxRange;

  const chassisButtons = CHASSIS_LIST.map((cid) => {
    const cd = MISSILE_CHASSIS[cid];
    const locked = cd.requiresBlueprint && !bps.includes(cd.requiresBlueprint);
    const active = draft.chassis === cid;
    return `<button class="btn btn-sm ${active ? 'btn-active' : ''}" data-action="missile-draft-chassis" data-chassis="${cid}" ${locked ? 'disabled' : ''} title="${cd.description}">
      ${cd.short}${cd.extraCredits > 0 ? ` (+${cd.extraCredits}Cr)` : ''}
    </button>`;
  }).join('');

  const visibleWarheads = warheads.filter(
    (w) => (origin.missiles[w] ?? 0) > 0 || w === 'standard' || w === 'emp' || w === 'cluster' || w === 'nuclear'
  );

  const rowsHtml = visibleWarheads
    .map((w) => {
      const avail = origin.missiles[w] ?? 0;
      const cur = Math.min(avail, Math.max(0, draft.warheads[w] ?? 0));
      const wd = WARHEADS[w];
      return `<div class="stepper-row inset-box">
        <div style="flex:1;min-width:0;">
          <div class="mono" style="font-size:12px;font-weight:700;color:${wd.color};">${wd.name} <span class="text-dim">(Stock: ${avail})</span></div>
          <div class="text-dim mono" style="font-size:10.5px;">DMG ${wd.damage} • ARMOR ${wd.hp + chDef.bonusHp} HP${wd.empSeconds > 0 ? ` • EMP ${wd.empSeconds}s` : ''}${wd.plagueSeconds ? ' • PLAGUE' : ''}${wd.unrestSpike ? ' • SUBVERT' : ''}${wd.veinDamage ? ' • QUAKE' : ''}</div>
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
      <div class="title-card steel-panel" style="max-width:500px;max-height:88dvh;overflow-y:auto;">
        <div class="section-header">
          <span class="section-title text-red" style="font-size:14px;">MODULAR MISSILE SALVO COMPOSER</span>
          <span class="tag tag-war">${chDef.short} CHASSIS</span>
        </div>

        <div class="col" style="gap:5px;">
          <div class="row-between mono" style="font-size:11px;">
            <span class="text-dim">BOOSTER CHASSIS:</span>
            <span class="text-cyan">${chDef.maxRange === 0 ? 'UNLIMITED RANGE' : `MAX ${chDef.maxRange}u`}${chDef.cloaked ? ' • CLOAKED' : ''}</span>
          </div>
          <div class="row" style="gap:5px;">${chassisButtons}</div>
          <div class="text-dim" style="font-size:11px;">${chDef.description}</div>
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
                .map((a) => {
                  const d = Math.round(Math.hypot(a.x - origin.x, a.y - origin.y));
                  return `<option value="${a.id}" ${selectedTarget?.id === a.id ? 'selected' : ''}>${escapeHtml(a.name)} (${d}u)${a.owner ? ` • ${escapeHtml(state.factions[a.owner].name)}` : ''}</option>`;
                })
                .join('')}
            </select>
          </div>
        </div>

        ${
          outOfRange
            ? `<div class="tag tag-war" style="padding:5px 8px;white-space:normal;">OUT OF RANGE (${targetDist}u &gt; ${chDef.maxRange}u)! Switch to Heavy Long-Range Chassis (H-LR).</div>`
            : ''
        }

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
          <div class="kv-cell inset-box"><span class="kv-k">WAVE / SURCHARGE</span><span class="kv-v text-red">${totalSelected} msl${chassisCost > 0 ? ` • ${chassisCost} Cr` : ''}</span></div>
          <div class="kv-cell inset-box"><span class="kv-k">ARMOR / PAYLOAD</span><span class="kv-v text-amber">${totalHp} HP • ${totalDmg} DMG</span></div>
        </div>

        <div class="row">
          <button class="btn" style="flex:0.8;" data-action="close-missile-composer">CANCEL</button>
          <button class="btn btn-primary" style="flex:1;" data-action="missile-draft-pick-map" ${totalSelected === 0 ? 'disabled' : ''}>PICK ON MAP</button>
          ${
            selectedTarget
              ? `<button class="btn btn-danger" style="flex:1.2;" data-action="missile-draft-launch" ${totalSelected === 0 || outOfRange || state.factions.player.credits < chassisCost ? 'disabled' : ''}>FIRE WAVE (${totalSelected})</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export function renderCargoComposerModal(state: GameState, draft: CargoComposerDraft): string {
  const playerColonies = getFactionColonies(state, 'player');
  const origin = playerColonies.find((c) => c.id === draft.fromAsteroidId) ?? playerColonies[0];
  if (!origin) return '';

  const validTargets = playerColonies.filter((c) => c.id !== origin.id);
  const selectedTarget = draft.targetAsteroidId
    ? validTargets.find((a) => a.id === draft.targetAsteroidId) ?? null
    : validTargets[0] ?? null;

  const freightersAvail = origin.stationedShips.freighter ?? 0;
  const capPerShip = SHIPS.freighter.cargoCapacity ?? 80;
  const maxCap = freightersAvail * capPerShip;

  let totalLoad = 0;
  for (const ore of ORE_LIST) {
    const avail = Math.floor(origin.oreStock[ore] ?? 0);
    totalLoad += Math.min(avail, Math.max(0, Math.floor(draft.cargo[ore] ?? 0)));
  }
  const freightersNeeded = totalLoad > 0 ? Math.ceil(totalLoad / capPerShip) : 0;
  const overCap = totalLoad > maxCap;

  const rowsHtml = ORE_LIST.map((ore) => {
    const avail = Math.floor(origin.oreStock[ore] ?? 0);
    const cur = Math.min(avail, Math.max(0, Math.floor(draft.cargo[ore] ?? 0)));
    const odef = ORES[ore];
    return `<div class="stepper-row inset-box">
      <div style="flex:1;min-width:0;">
        <div class="mono" style="font-size:12px;font-weight:700;color:${odef.color};">${odef.short} ${odef.name} <span class="text-dim">(Vault: ${avail}u)</span></div>
      </div>
      <div class="row" style="gap:4px;flex-wrap:nowrap;">
        <button class="btn btn-sm stepper-btn" data-action="cargo-draft-step" data-ore="${ore}" data-delta="-10" ${cur <= 0 ? 'disabled' : ''}>-10</button>
        <span class="mono text-amber" style="min-width:30px;text-align:center;font-weight:700;">${cur}</span>
        <button class="btn btn-sm stepper-btn" data-action="cargo-draft-step" data-ore="${ore}" data-delta="10" ${cur >= avail ? 'disabled' : ''}>+10</button>
        <button class="btn btn-sm" data-action="cargo-draft-set" data-ore="${ore}" data-val="${avail}" ${avail === 0 || cur === avail ? 'disabled' : ''}>ALL</button>
      </div>
    </div>`;
  }).join('');

  return `
    <div class="overlay-screen" style="z-index:48;justify-content:center;align-items:center;padding:14px;background:rgba(4,8,12,0.88);">
      <div class="title-card steel-panel" style="max-width:480px;max-height:88dvh;overflow-y:auto;">
        <div class="section-header">
          <span class="section-title text-cyan" style="font-size:14px;">DISPATCH CARGO SHUTTLE</span>
          <span class="tag">${freightersAvail} FREIGHTER${freightersAvail === 1 ? '' : 'S'} (${maxCap}u)</span>
        </div>

        <div class="col" style="gap:6px;">
          <div class="mono text-dim" style="font-size:11px;">ORIGIN VAULT: <strong class="text-cyan">${escapeHtml(origin.name)}</strong></div>
          <div class="row-between mono" style="font-size:11px;">
            <span class="text-dim">DESTINATION COLONY:</span>
            <select id="cargo-draft-target" class="btn btn-sm" style="flex:1;max-width:250px;">
              ${validTargets
                .map(
                  (a) =>
                    `<option value="${a.id}" ${selectedTarget?.id === a.id ? 'selected' : ''}>${escapeHtml(a.name)} (${Math.floor(totalOreInBag(a.oreStock))}/${a.oreCapacity}u)</option>`
                )
                .join('')}
            </select>
          </div>
        </div>

        <div class="col" style="gap:5px;">
          <div class="row-between mono" style="font-size:11px;">
            <span class="text-dim">ORE MANIFEST</span>
            <div class="row" style="gap:4px;">
              <button class="btn btn-sm" data-action="cargo-draft-max">LOAD MAX</button>
              <button class="btn btn-sm" data-action="cargo-draft-clear">CLEAR</button>
            </div>
          </div>
          ${rowsHtml}
        </div>

        ${
          overCap
            ? `<div class="tag tag-war" style="padding:5px 8px;">CARGO (${totalLoad}u) EXCEEDS FREIGHTER HOLD (${maxCap}u)! Reduce manifest or build more Freighters.</div>`
            : ''
        }

        <div class="kv-grid">
          <div class="kv-cell inset-box"><span class="kv-k">TOTAL CARGO</span><span class="kv-v ${overCap ? 'text-red' : 'text-amber'}">${totalLoad} / ${maxCap}u</span></div>
          <div class="kv-cell inset-box"><span class="kv-k">SHUTTLES USED</span><span class="kv-v text-cyan">${freightersNeeded} FRT</span></div>
        </div>

        <div class="row">
          <button class="btn" style="flex:0.8;" data-action="close-cargo-composer">CANCEL</button>
          <button class="btn btn-primary" style="flex:1;" data-action="cargo-draft-pick-map" ${totalLoad === 0 || overCap ? 'disabled' : ''}>PICK ON MAP</button>
          ${
            selectedTarget
              ? `<button class="btn btn-green" style="flex:1.2;" data-action="cargo-draft-launch" ${totalLoad === 0 || overCap || freightersAvail <= 0 ? 'disabled' : ''}>SEND (${totalLoad}u)</button>`
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

export function renderAlienTradeModal(state: GameState, factionId: FactionId): string {
  const f = state.factions[factionId];
  if (!f || !f.alive) return '';

  const p = state.factions.player;
  const treatyMult = f.treatyWithPlayer === 'alliance' ? 1.12 : f.treatyWithPlayer === 'trade' ? 1.08 : 0.96;
  const buyMult = f.treatyWithPlayer === 'alliance' ? 1.05 : f.treatyWithPlayer === 'trade' ? 1.12 : 1.28;
  const bpDiscount = f.treatyWithPlayer === 'alliance' ? 0.8 : 0.9;
  const canBuyBp = f.treatyWithPlayer === 'trade' || f.treatyWithPlayer === 'alliance';

  const oreRows = ORE_LIST.map((ore) => {
    const def = ORES[ore];
    const pStock = Math.floor(p.oreStock[ore] ?? 0);
    const aStock = Math.floor(f.oreStock[ore] ?? 0);
    const isPref = f.preferredOre === ore;
    const sellPrice = Math.round(state.market.prices[ore] * treatyMult * (isPref ? 1.25 : 1.0));
    const buyPrice = Math.round(state.market.prices[ore] * buyMult);
    return `<tr>
      <td>
        <strong style="color:${def.color}">${def.short}</strong>
        ${isPref ? '<span class="tag tag-alliance" style="font-size:9px;padding:1px 4px;">+25%</span>' : ''}
      </td>
      <td class="mono">${pStock} / <span class="text-dim">${aStock}</span></td>
      <td class="mono">
        <button class="btn btn-sm btn-amber" data-action="alien-trade-ore" data-faction="${factionId}" data-dir="sell" data-ore="${ore}" data-amt="10" ${pStock <= 0 || f.credits < sellPrice ? 'disabled' : ''}>SELL 10 (${sellPrice})</button>
      </td>
      <td class="mono">
        <button class="btn btn-sm btn-primary" data-action="alien-trade-ore" data-faction="${factionId}" data-dir="buy" data-ore="${ore}" data-amt="10" ${aStock <= 0 || p.credits < buyPrice ? 'disabled' : ''}>BUY 10 (${buyPrice})</button>
      </td>
    </tr>`;
  }).join('');

  const availableBps = f.blueprints.filter((bp) => !p.blueprints.includes(bp));
  const bpHtml = !canBuyBp
    ? '<div class="text-dim mono" style="font-size:11px;">Sign a Trade Pact or Alliance to purchase alien Sci-Tek blueprints at 10–20% off.</div>'
    : availableBps.length === 0
      ? '<div class="text-dim mono" style="font-size:11px;">No unique unlicensed blueprints available from this faction right now.</div>'
      : `<div class="col" style="gap:5px;">
          ${availableBps
            .map((bpId) => {
              const bp = BLUEPRINTS[bpId];
              const price = Math.round(bp.costCredits * bpDiscount);
              return `<div class="row-between inset-box" style="padding:6px 8px;border-radius:3px;">
                <div>
                  <strong class="mono" style="font-size:12px;">${bp.name}</strong>
                  <div class="text-dim" style="font-size:11px;">${bp.description}</div>
                </div>
                <button class="btn btn-sm btn-green" data-action="alien-buy-blueprint" data-faction="${factionId}" data-bp="${bpId}" ${p.credits < price ? 'disabled' : ''}>ACQUIRE (${price} Cr)</button>
              </div>`;
            })
            .join('')}
        </div>`;

  return `
    <div class="overlay-screen" style="z-index:48;justify-content:center;align-items:center;padding:14px;background:rgba(4,8,12,0.88);">
      <div class="title-card steel-panel" style="max-width:540px;max-height:88dvh;overflow-y:auto;">
        <div class="faction-head">
          ${getFactionPortraitSvg(factionId)}
          <div style="flex:1;min-width:0;">
            <div class="row-between">
              <strong style="color:${f.color};font-size:15px;">DIRECT TRADE: ${escapeHtml(f.name)}</strong>
              <button class="btn btn-sm" data-action="close-alien-trade">✕</button>
            </div>
            <div class="text-dim mono" style="font-size:11px;">
              Their Treasury: ${Math.round(f.credits).toLocaleString()} Cr • Your Credits: ${Math.round(p.credits).toLocaleString()} Cr • Preferred: <span style="color:${ORES[f.preferredOre].color}">${ORES[f.preferredOre].name} (+25%)</span>
            </div>
          </div>
        </div>

        <div class="panel-section inset-box">
          <div class="section-header">
            <span class="section-title">Direct Ore Barter (Available Anytime)</span>
            <span class="tag">${f.treatyWithPlayer.replace('_', ' ').toUpperCase()}</span>
          </div>
          <div style="overflow-x:auto;">
            <table class="market-table">
              <thead><tr><th>Ore</th><th>You / Them</th><th>Sell to Them</th><th>Buy from Them</th></tr></thead>
              <tbody>${oreRows}</tbody>
            </table>
          </div>
        </div>

        <div class="panel-section inset-box">
          <div class="section-header">
            <span class="section-title">Alien Blueprint Exchange (${Math.round((1 - bpDiscount) * 100)}% Discount)</span>
          </div>
          ${bpHtml}
        </div>

        <button class="btn w-full" data-action="close-alien-trade">CLOSE EXCHANGE</button>
      </div>
    </div>
  `;
}




