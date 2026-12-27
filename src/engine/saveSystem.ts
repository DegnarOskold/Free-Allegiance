import { GAME_VERSION } from '../data/catalog';
import { getFactionColonies } from './commands';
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
    // Ensure transient fields & newer optional defaults exist
    s.effects = [];
    if (!Array.isArray(s.battles)) {
      s.battles = [];
    }
    if (!Array.isArray(s.surfaceMissiles)) {
      s.surfaceMissiles = [];
    }
    if (!Array.isArray(s.surfaceBeams)) {
      s.surfaceBeams = [];
    }
    if (!Array.isArray(s.departingShips)) {
      s.departingShips = [];
    }
    if (!Array.isArray(s.pendingProposals)) {
      s.pendingProposals = [];
    }
    for (const f of Object.values(s.factions)) {
      if (typeof f.giftCooldownDays !== 'number') f.giftCooldownDays = 0;
      if (typeof f.proposalCooldownDays !== 'number') f.proposalCooldownDays = 0;
    }
    if (s.market.convoyCycleDuration === 72) {
      s.market.convoyCycleDuration = 240;
      s.market.convoyDockedDuration = 48;
    }
    if (!s.settings) {
      s.settings = {
        autoPauseOnDanger: true,
        autoPauseOnConvoy: false,
        autoPauseOnDiplomacy: false,
        showVelocityVectors: true,
        showTerritoryRings: true,
      };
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
