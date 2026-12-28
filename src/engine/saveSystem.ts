import {
  ALL_FACTION_IDS,
  FACTION_TEMPLATES,
  GAME_VERSION,
  ORE_LIST,
  ORES,
  SHIP_CLASS_LIST,
  WARHEAD_LIST,
  emptyMissileBag,
  emptyOreBag,
  emptyShipBag,
} from '../data/catalog';
import { getFactionColonies } from './commands';
import {
  buildInitialAgentPool,
  buildInitialDiplomacyMatrices,
  recomputeColonyStats,
  syncAllFactionOreStocks,
} from './generator';
import type { GameState, SaveSlotMeta } from '../types/game';

const STORAGE_PREFIX = 'free_allegiance_save_v1_';
const INDEX_KEY = 'free_allegiance_save_index_v1';

export const AUTOSAVE_SLOT = 'autosave';
export const MANUAL_SLOTS = ['slot_1', 'slot_2', 'slot_3', 'slot_4', 'slot_5'] as const;

export interface SaveEnvelope {
  magic: 'FREE_ALLEGIANCE_SAVE';
  version: number;
  meta: SaveSlotMeta;
  state: GameState;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function buildSaveMeta(state: GameState, slotKey: string, label?: string): SaveSlotMeta {
  return {
    slotKey,
    label: label ?? (slotKey === AUTOSAVE_SLOT ? 'Autosave' : `Slot ${slotKey.replace('slot_', '')}`),
    sectorName: state.sectorName,
    stardateDay: state.stardateDay,
    credits: Math.round(state.factions.player.credits),
    colonies: getFactionColonies(state, 'player').length,
    difficulty: state.difficulty,
    savedAtIso: new Date().toISOString(),
    version: GAME_VERSION,
  };
}

function readIndex(storage: StorageLike): Record<string, SaveSlotMeta> {
  try {
    const raw = storage.getItem(INDEX_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, SaveSlotMeta>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeIndex(storage: StorageLike, index: Record<string, SaveSlotMeta>): void {
  storage.setItem(INDEX_KEY, JSON.stringify(index));
}

export function listSaveSlots(storage: StorageLike | null = getDefaultStorage()): Record<string, SaveSlotMeta | null> {
  const result: Record<string, SaveSlotMeta | null> = {
    [AUTOSAVE_SLOT]: null,
  };
  for (const key of MANUAL_SLOTS) {
    result[key] = null;
  }
  if (!storage) return result;

  const index = readIndex(storage);
  for (const key of [AUTOSAVE_SLOT, ...MANUAL_SLOTS]) {
    if (index[key] && storage.getItem(STORAGE_PREFIX + key)) {
      result[key] = index[key];
    }
  }
  return result;
}

export function hasAnySave(storage: StorageLike | null = getDefaultStorage()): boolean {
  const slots = listSaveSlots(storage);
  return Object.values(slots).some((v) => v !== null);
}

export function getMostRecentSaveSlot(storage: StorageLike | null = getDefaultStorage()): SaveSlotMeta | null {
  const slots = Object.values(listSaveSlots(storage)).filter((s): s is SaveSlotMeta => s !== null);
  if (slots.length === 0) return null;
  slots.sort((a, b) => b.savedAtIso.localeCompare(a.savedAtIso));
  return slots[0];
}

export function saveGameToSlot(
  state: GameState,
  slotKey: string,
  label?: string,
  storage: StorageLike | null = getDefaultStorage()
): { ok: boolean; message: string; meta?: SaveSlotMeta } {
  if (!storage) {
    return { ok: false, message: 'Browser localStorage is unavailable. Use Export Save File instead.' };
  }
  try {
    // Strip transient visual effects before saving to keep save files crisp and small
    const cleanState: GameState = {
      ...state,
      effects: [],
    };
    const meta = buildSaveMeta(cleanState, slotKey, label);
    const envelope: SaveEnvelope = {
      magic: 'FREE_ALLEGIANCE_SAVE',
      version: GAME_VERSION,
      meta,
      state: cleanState,
    };
    storage.setItem(STORAGE_PREFIX + slotKey, JSON.stringify(envelope));
    const index = readIndex(storage);
    index[slotKey] = meta;
    writeIndex(storage, index);
    return { ok: true, message: `Saved to ${meta.label} (Day ${meta.stardateDay}).`, meta };
  } catch (err) {
    return {
      ok: false,
      message: `Failed to save: ${err instanceof Error ? err.message : 'Storage quota exceeded'}`,
    };
  }
}

export function loadGameFromSlot(
  slotKey: string,
  storage: StorageLike | null = getDefaultStorage()
): { ok: boolean; state?: GameState; message: string } {
  if (!storage) {
    return { ok: false, message: 'Browser localStorage is unavailable.' };
  }
  const raw = storage.getItem(STORAGE_PREFIX + slotKey);
  if (!raw) {
    return { ok: false, message: 'Save slot is empty.' };
  }
  return importSaveFromJson(raw);
}

export function deleteSaveSlot(
  slotKey: string,
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage) return false;
  storage.removeItem(STORAGE_PREFIX + slotKey);
  const index = readIndex(storage);
  delete index[slotKey];
  writeIndex(storage, index);
  return true;
}

export function exportSaveToJson(state: GameState): string {
  const cleanState: GameState = {
    ...state,
    effects: [],
  };
  const meta = buildSaveMeta(cleanState, 'export', `${state.sectorName} Export`);
  const envelope: SaveEnvelope = {
    magic: 'FREE_ALLEGIANCE_SAVE',
    version: GAME_VERSION,
    meta,
    state: cleanState,
  };
  return JSON.stringify(envelope, null, 2);
}

export function importSaveFromJson(raw: string): { ok: boolean; state?: GameState; message: string } {
  try {
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope> & { state?: Partial<GameState> };
    if (parsed.magic !== 'FREE_ALLEGIANCE_SAVE' || !parsed.state) {
      return { ok: false, message: 'Invalid Free Allegiance save file format.' };
    }
    const s = parsed.state as GameState;
    if (
      !s.sectorName ||
      !Array.isArray(s.asteroids) ||
      !s.factions ||
      !s.factions.player ||
      !s.market
    ) {
      return { ok: false, message: 'Save file is corrupted or missing required sector data.' };
    }
    // Ensure transient fields & v2 defaults exist for legacy save compatibility
    s.effects = [];
    if (!Array.isArray(s.battles)) s.battles = [];
    if (!Array.isArray(s.surfaceMissiles)) s.surfaceMissiles = [];
    if (!Array.isArray(s.surfaceBeams)) s.surfaceBeams = [];
    if (!Array.isArray(s.departingShips)) s.departingShips = [];
    if (!Array.isArray(s.pendingProposals)) s.pendingProposals = [];
    if (s.activeHazard === undefined) s.activeHazard = null;
    if (typeof s.nextHazardTimer !== 'number') s.nextHazardTimer = 180;

    // Backfill any newly added factions (krellian / zephyri) as inactive in v1 saves
    for (const fid of ALL_FACTION_IDS) {
      if (!s.factions[fid]) {
        const tpl = FACTION_TEMPLATES[fid];
        s.factions[fid] = {
          id: fid,
          name: tpl.name,
          species: tpl.species,
          color: tpl.color,
          accent: tpl.accent,
          personality: tpl.personality,
          preferredOre: tpl.preferredOre,
          alive: false,
          credits: 0,
          oreStock: emptyOreBag(),
          blueprints: [],
          relationToPlayer: tpl.initialRelation,
          treatyWithPlayer: 'neutral',
          treatyCooldownDays: 0,
          giftCooldownDays: 0,
          proposalCooldownDays: 0,
          aiActionTimer: 30,
          spyCooldown: 40,
        };
      }
      const f = s.factions[fid];
      if (!f.preferredOre) f.preferredOre = FACTION_TEMPLATES[fid].preferredOre;
      if (typeof f.giftCooldownDays !== 'number') f.giftCooldownDays = 0;
      if (typeof f.proposalCooldownDays !== 'number') f.proposalCooldownDays = 0;
      if (!f.oreStock) f.oreStock = emptyOreBag();
      for (const ore of ORE_LIST) {
        if (typeof f.oreStock[ore] !== 'number') f.oreStock[ore] = 0;
      }
    }

    if (!s.relationsMatrix || !s.treatiesMatrix) {
      const mats = buildInitialDiplomacyMatrices(s.factions);
      s.relationsMatrix = mats.relationsMatrix;
      s.treatiesMatrix = mats.treatiesMatrix;
    }

    if (!Array.isArray(s.agents)) {
      s.agents = buildInitialAgentPool((prefix) => `${prefix}_${s.nextEntityId++}`);
    }

    // Backfill per-asteroid v2 properties (migrate legacy global oreStock to first owned colony!)
    const migratedFaction = new Set<string>();
    for (const ast of s.asteroids) {
      if (!ast.oreDeposits) ast.oreDeposits = emptyOreBag();
      if (!ast.oreRichness) ast.oreRichness = emptyOreBag();
      for (const ore of ORE_LIST) {
        if (typeof ast.oreDeposits[ore] !== 'number') ast.oreDeposits[ore] = 120;
        if (typeof ast.oreRichness[ore] !== 'number') ast.oreRichness[ore] = 0.6;
      }
      if (!ast.oreStock) {
        ast.oreStock = emptyOreBag();
        if (ast.owner && !migratedFaction.has(ast.owner)) {
          migratedFaction.add(ast.owner);
          const fStock = s.factions[ast.owner]?.oreStock;
          if (fStock) {
            for (const ore of ORE_LIST) ast.oreStock[ore] = fStock[ore] ?? 0;
          }
        }
      } else {
        for (const ore of ORE_LIST) {
          if (typeof ast.oreStock[ore] !== 'number') ast.oreStock[ore] = 0;
        }
      }
      if (!ast.logisticsRole) ast.logisticsRole = ast.owner ? 'depot' : 'balanced';
      if (typeof ast.taxRate !== 'number') ast.taxRate = 10;
      if (typeof ast.crimeLevel !== 'number') ast.crimeLevel = 0;
      if (typeof ast.plagueTimer !== 'number') ast.plagueTimer = 0;

      const shipBag = emptyShipBag();
      for (const cls of SHIP_CLASS_LIST) {
        shipBag[cls] = (ast.stationedShips as Partial<Record<string, number>>)?.[cls] ?? 0;
      }
      ast.stationedShips = shipBag;

      const mslBag = emptyMissileBag();
      for (const wh of WARHEAD_LIST) {
        mslBag[wh] = (ast.missiles as Partial<Record<string, number>>)?.[wh] ?? 0;
      }
      ast.missiles = mslBag;
      recomputeColonyStats(ast);
    }
    syncAllFactionOreStocks(s);

    for (const ore of ORE_LIST) {
      if (typeof s.market.prices[ore] !== 'number') s.market.prices[ore] = ORES[ore].basePrice;
      if (typeof s.market.trends[ore] !== 'number') s.market.trends[ore] = 0;
    }
    if (s.market.convoyCycleDuration === 72 || s.market.convoyCycleDuration === 240) {
      s.market.convoyCycleDuration = 480;
      s.market.convoyDockedDuration = 96;
    }
    if (!s.stats) {
      s.stats = {
        asteroidsColonized: 1,
        missilesLaunched: 0,
        missilesIntercepted: 0,
        shipsBuilt: 0,
        enemyColoniesCaptured: 0,
        asteroidImpacts: 0,
        espionageSuccesses: 0,
        oreSoldValue: 0,
        oreShuttled: 0,
        deepSpaceSkirmishes: 0,
      };
    } else {
      if (typeof s.stats.oreShuttled !== 'number') s.stats.oreShuttled = 0;
      if (typeof s.stats.deepSpaceSkirmishes !== 'number') s.stats.deepSpaceSkirmishes = 0;
    }
    if (!s.settings) {
      s.settings = {
        autoPauseOnDanger: true,
        autoPauseOnConvoy: false,
        autoPauseOnDiplomacy: false,
        showVelocityVectors: true,
        showTerritoryRings: true,
        showSensorRings: true,
      };
    } else if (typeof s.settings.showSensorRings !== 'boolean') {
      s.settings.showSensorRings = true;
    }
    return {
      ok: true,
      state: s,
      message: `Loaded ${s.sectorName} (Day ${s.stardateDay}).`,
    };
  } catch {
    return { ok: false, message: 'Could not parse JSON save file.' };
  }
}

export function triggerSaveDownload(state: GameState): void {
  const json = exportSaveToJson(state);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = state.sectorName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  a.href = url;
  a.download = `free-allegiance-${safeName}-day${state.stardateDay}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const COMPLETED_DEMOS_KEY = 'free_allegiance_completed_demos_v1';

export function getCompletedDemos(storage: StorageLike | null = getDefaultStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(COMPLETED_DEMOS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markDemoCompleted(
  demoId: string,
  storage: StorageLike | null = getDefaultStorage()
): string[] {
  const current = getCompletedDemos(storage);
  if (!current.includes(demoId)) {
    current.push(demoId);
    if (storage) {
      try {
        storage.setItem(COMPLETED_DEMOS_KEY, JSON.stringify(current));
      } catch {
        // ignore quota errors
      }
    }
  }
  return current;
}

export function resetCompletedDemos(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  storage.removeItem(COMPLETED_DEMOS_KEY);
}
