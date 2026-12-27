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
  SHIPS,
  WARHEADS,
} from '../data/catalog';
import {
  countFactionBuildings,
  evaluateDiplomaticProposal,
  getFactionColonies,
  getOreSellMultiplier,
} from '../engine/commands';
import {
  AUTOSAVE_SLOT,
  MANUAL_SLOTS,
  getMostRecentSaveSlot,
  listSaveSlots,
} from '../engine/saveSystem';
import { getFactionPortraitSvg } from '../render/portraits';
import { soundEngine } from '../audio/soundEngine';
import type {
  AdvisorId,
  Asteroid,
  BlueprintId,
  BuildingInstance,
  BuildingType,
  Difficulty,
  DiplomaticActionType,
  EspionageOpType,
  FactionId,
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

  return `
    <div class="panel-section inset-box">
      <div class="section-header">
        <div>
          <span class="section-title" style="color:${ownerFaction ? ownerFaction.color : '#cbd5e1'}">${escapeHtml(ast.name)}</span>
          <div class="text-dim mono" style="font-size:11px;">${rock.name} • ${ast.gridSize}×${ast.gridSize}</div>
        </div>
        <span class="tag ${ast.owner && ast.owner !== 'player' && state.factions[ast.owner].treatyWithPlayer === 'war' ? 'tag-war' : ''}">
          ${ownerFaction ? escapeHtml(ownerFaction.name) : 'UNCLAIMED'}
        </span>
      </div>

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
            ? `<button class="btn btn-primary" data-action="enter-colony" data-id="${ast.id}">SURFACE VIEW</button>
               <button class="btn ${hasEngineHere ? 'btn-amber' : ''}" data-action="start-thruster-target" data-id="${ast.id}" ${hasEngineHere ? '' : 'disabled'}>${ast.thrusterTarget ? 'RE-AIM THRUST' : 'AIM THRUSTER'}</button>
               ${ast.thrusterTarget ? `<button class="btn btn-sm" data-action="stop-thruster" data-id="${ast.id}">CUT ENGINES</button>` : ''}
               <button class="btn btn-sm" data-action="open-tab" data-tab="fleets">HANGAR & SILOS</button>`
            : `
               ${!ast.scannedByPlayer ? `<button class="btn btn-primary" data-action="quick-scout" data-id="${ast.id}" ${hasScoutAnywhere ? '' : 'disabled'}>SEND SCOUT</button>` : ''}
               ${ast.owner === null ? `<button class="btn btn-green" data-action="quick-colonize" data-id="${ast.id}" ${hasColShipAnywhere ? '' : 'disabled'}>COLONIZE</button>` : ''}
               ${ast.owner !== null ? `<button class="btn btn-danger" data-action="quick-missile-menu" data-id="${ast.id}" ${hasSiloAnywhere ? '' : 'disabled'}>FIRE MISSILE</button>` : ''}
               ${ast.owner !== null ? `<button class="btn btn-amber" data-action="quick-attack" data-id="${ast.id}" ${hasAttackShipAnywhere ? '' : 'disabled'}>RAID FLEET</button>` : ''}
               ${ast.owner !== null ? `<button class="btn" data-action="open-espionage-target" data-id="${ast.id}">ESPIONAGE</button>` : ''}
               ${ast.owner !== null && hasIntel ? `<button class="btn btn-sm" data-action="enter-colony" data-id="${ast.id}">RECON SURFACE</button>` : ''}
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
    : '<div class="text-dim mono">Reconnaissance Feed (Read-Only Enemy Surface)</div>';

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

export function renderSelectedBuildingCard(
  state: GameState,
  ast: Asteroid,
  b: BuildingInstance
): string {
  const def = BUILDINGS[b.type];
  const isPlayer = ast.owner === 'player';
  const f = state.factions.player;

  let specialControls = '';
  if (isPlayer && b.buildProgress >= 1) {
    if (b.type === 'missile_silo') {
      specialControls = `
        <div class="col" style="margin-top:4px;">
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
      specialControls = `
        <div class="col" style="margin-top:4px;">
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
        isPlayer
          ? `<div class="row">
              ${b.hp < b.maxHp ? `<button class="btn btn-green btn-sm" data-action="repair-building" data-ast="${ast.id}" data-bld="${b.id}">REPAIR</button>` : ''}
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
              : `<button class="btn btn-sm btn-primary" data-action="buy-blueprint" data-bp="${id}" ${!docked || f.credits < bp.costCredits ? 'disabled' : ''}>BUY LICENSE</button>`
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
                SUPPLY CONVOY:
                ${
                  docked
                    ? `<strong class="text-green">DOCKED (${Math.ceil(m.convoyDockedTimer)}s REMAINING)</strong>`
                    : `<strong class="text-amber">IN TRANSIT — ETA ${Math.ceil(m.convoyTimer)}s</strong>`
                }
              </div>
              <div class="text-dim">Sale Price Multiplier: <strong class="text-cyan">×${mult.toFixed(2)}</strong> • Corporate Quota: <strong>${(m.totalSales + f.credits).toLocaleString()} / ${m.quotaTarget.toLocaleString()} Cr (${progressPct}%)</strong></div>
            </div>
            <div class="row">
              ${
                docked
                  ? `<button class="btn btn-amber" data-action="sell-all-surplus">SELL SURPLUS ORES</button>`
                  : `<button class="btn btn-primary" data-action="summon-convoy" ${f.credits < 250 ? 'disabled' : ''}>EXPRESS CONVOY (250 Cr)</button>`
              }
            </div>
          </div>
        </div>

        <div class="panel-section inset-box">
          <div class="section-header">
            <span class="section-title">Commodity Exchange</span>
            <span class="text-dim mono">TREASURY: ${f.credits.toLocaleString()} Cr</span>
          </div>
          <div style="overflow-x:auto;">
            <table class="market-table">
              <thead><tr><th>Mineral</th><th>Stock</th><th>Unit Price</th><th>Trade</th></tr></thead>
              <tbody>${marketRows}</tbody>
            </table>
          </div>
        </div>

        <div class="section-header"><span class="section-title">Blueprint Licensing (Requires Docked Convoy)</span></div>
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

  return `
    <div class="overlay-screen">
      <div class="overlay-header">
        <span class="overlay-title">FLEET & ORDNANCE COMMAND</span>
        <button class="btn btn-sm" data-action="close-overlay">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        <div class="cards-grid">
          ${colonies
            .map((c) => {
              const hasYard = c.buildings.some((b) => b.type === 'shipyard' && b.buildProgress >= 1);
              const hasSilo = c.buildings.some((b) => b.type === 'missile_silo' && b.buildProgress >= 1);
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
                <div class="action-grid">
                  <button class="btn btn-sm btn-primary" data-action="start-fleet-target" data-id="${c.id}" data-mission="scout" ${c.stationedShips.scout <= 0 ? 'disabled' : ''}>SEND SCOUT</button>
                  <button class="btn btn-sm btn-green" data-action="start-fleet-target" data-id="${c.id}" data-mission="colonize" ${c.stationedShips.colony_ship <= 0 ? 'disabled' : ''}>COLONIZE</button>
                  <button class="btn btn-sm btn-amber" data-action="start-fleet-target" data-id="${c.id}" data-mission="attack" ${c.stationedShips.interceptor + c.stationedShips.frigate <= 0 ? 'disabled' : ''}>DISPATCH RAID</button>
                  <button class="btn btn-sm btn-danger" data-action="start-missile-target" data-id="${c.id}" ${c.missiles.standard + c.missiles.emp + c.missiles.cluster + c.missiles.nuclear <= 0 || !hasSilo ? 'disabled' : ''}>FIRE MISSILE</button>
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
          <div class="section-header"><span class="section-title">Active Sector Contacts (${activeFleets.length} Fleets • ${activeMissiles.length} Missiles)</span></div>
          ${
            activeFleets.length === 0 && activeMissiles.length === 0
              ? '<div class="text-dim mono">No active ships or ordnance in transit.</div>'
              : `
                ${activeFleets
                  .map((flt) => {
                    const target = state.asteroids.find((a) => a.id === flt.targetAsteroidId);
                    const f = state.factions[flt.owner];
                    const cnt = flt.ships.scout + flt.ships.colony_ship + flt.ships.interceptor + flt.ships.frigate;
                    return `<div class="row-between mono" style="font-size:12px;">
                      <span style="color:${f.color}">[${f.name}] ${flt.mission.toUpperCase()} (${cnt} ships) → ${escapeHtml(target?.name ?? 'Unknown')}</span>
                      <button class="btn btn-sm" data-action="focus-asteroid" data-id="${flt.targetAsteroidId}">LOCATE</button>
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
        <button class="btn btn-sm" data-action="close-saves">✕ CLOSE</button>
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
  return `
    <div class="overlay-screen" style="z-index:46;">
      <div class="overlay-header">
        <span class="overlay-title">TETRACORP COMMAND MANUAL</span>
        <button class="btn btn-sm" data-action="close-help">✕ CLOSE</button>
      </div>
      <div class="overlay-body">
        <div class="cards-grid">
          <div class="panel-section steel-panel">
            <div class="section-header"><span class="section-title">1. Colony Economy</span></div>
            <div class="text-dim" style="line-height:1.45;">
              Enter any owned asteroid to build on its isometric grid. Place <strong>Ore Mines</strong> directly on glowing mineral veins for <strong>2× extraction</strong>. Keep <strong>Power</strong> and <strong>Food</strong> positive to grow population and tax revenue.
            </div>
          </div>
          <div class="panel-section steel-panel">
            <div class="section-header"><span class="section-title">2. TetraCorp Supply Convoy</span></div>
            <div class="text-dim" style="line-height:1.45;">
              Every ~72 seconds a TetraCorp supply freighter docks. Sell mined ores at live market prices, license advanced <strong>Blueprints</strong> (Fusion, Shields, Nukes, Thrusters), and hire sector <strong>Advisors</strong>.
            </div>
          </div>
          <div class="panel-section steel-panel">
            <div class="section-header"><span class="section-title">3. Missiles, Fleets & Engines</span></div>
            <div class="text-dim" style="line-height:1.45;">
              Fabricate HE, EMP, Cluster, or Nuclear warheads in <strong>Missile Silos</strong> and launch across drifting rocks. Build <strong>Shipyards</strong> for Scouts, Colony Transports, Interceptors, and Frigates. Mount a <strong>Mass-Driver Engine</strong> to steer an asteroid—or smash it into an enemy!
            </div>
          </div>
          <div class="panel-section steel-panel">
            <div class="section-header"><span class="section-title">4. Touch & Keyboard Controls</span></div>
            <div class="text-dim mono" style="line-height:1.5;font-size:12px;">
              <strong>iPhone / Touch:</strong> Drag to pan • Pinch to zoom • Tap asteroid/tile to select or build.<br/>
              <strong>Desktop Keys:</strong> Space = Pause • 1/2/3 = Speed • M = Sector • C = Colony • F5 = Quick-Save • F9 = Quick-Load • Esc = Cancel.
            </div>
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

  const approxDays = Math.max(1, Math.round(assessment.deliberationSeconds / 4));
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

