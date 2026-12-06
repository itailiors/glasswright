import { windowIsValid } from '../engine';
import { normalizeWindow, periodFor } from '../groove';
import type { GlassWindow, SavedWindow } from '../types';
import { defaultTitleForWindow } from './chords';

export const GALLERY_STORAGE_KEY = 'glasswright.saves.v1';
export const GALLERY_MAX_ITEMS = 36;
export const MAX_TITLE_LENGTH = 80;

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
};

export type GalleryEnvelope = {
  v: 1;
  items: SavedWindow[];
};

export type SaveResult = {
  item: SavedWindow;
  items: SavedWindow[];
  droppedOldest: boolean;
  droppedCount: number;
  quotaExceeded: boolean;
  persisted: boolean;
};

export type RenameResult = {
  item: SavedWindow | null;
  items: SavedWindow[];
  quotaExceeded: boolean;
  persisted: boolean;
};

export type RemoveResult = {
  removed: boolean;
  items: SavedWindow[];
  quotaExceeded: boolean;
  persisted: boolean;
};

export type GalleryStore = {
  list(): SavedWindow[];
  save(win: GlassWindow, title: string, commissionDate: string | null): SaveResult;
  duplicate(id: string): SaveResult | null;
  rename(id: string, title: string): RenameResult;
  remove(id: string): RemoveResult;
};

export type GalleryStoreOptions = {
  storage?: StorageLike | null;
  key?: string;
  now?: () => Date;
  maxItems?: number;
};

let idCounter = 0;

function nextSavedId(nowMs: number): string {
  idCounter += 1;
  const ts = Math.max(0, Math.floor(nowMs)).toString(36);
  const seq = idCounter.toString(36);
  return `gw-${ts}-${seq}`;
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    const g = globalThis as { localStorage?: StorageLike };
    if (g && g.localStorage && typeof g.localStorage.getItem === 'function') {
      return g.localStorage;
    }
  } catch {
    // Ignore restricted storage access
  }
  return null;
}

function cloneWindow(win: GlassWindow): GlassWindow {
  return {
    version: 1,
    scale: win.scale,
    root: win.root,
    richness: win.richness,
    groove: {
      ...win.groove,
      layers: { ...win.groove.layers },
    },
    ray: {
      periodSec: periodFor(win.groove),
      angle: win.ray.angle,
    },
    panes: win.panes.map((p) => ({
      id: p.id,
      colorId: p.colorId,
      points: p.points.map((pt) => ({ x: pt.x, y: pt.y })),
    })),
  };
}

function cloneSaved(item: SavedWindow): SavedWindow {
  return {
    id: item.id,
    title: item.title,
    savedAt: item.savedAt,
    commissionDate: item.commissionDate,
    window: cloneWindow(item.window),
  };
}

function sanitizeTitle(title: string, fallback: string): string {
  const trimmed = typeof title === 'string' ? title.trim() : '';
  const base = trimmed || fallback;
  return base.slice(0, MAX_TITLE_LENGTH);
}

function isValidCommissionDate(value: unknown): value is string | null {
  if (value === null) return true;
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Validates a stored item; returns it with its window normalized (old saves gain Lo-fi groove defaults), or null. */
function normalizeSavedItem(raw: unknown): SavedWindow | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) return null;
  if (typeof obj.title !== 'string') return null;
  if (typeof obj.savedAt !== 'string' || obj.savedAt.trim().length === 0) return null;
  if (!isValidCommissionDate(obj.commissionDate)) return null;
  const win = normalizeWindow(obj.window);
  if (!win || !windowIsValid(win)) return null;
  return {
    id: obj.id,
    title: obj.title,
    savedAt: obj.savedAt,
    commissionDate: obj.commissionDate,
    window: win,
  };
}

/**
 * Parses and validates a serialized `GalleryEnvelope` string.
 * Drops invalid entries and never throws on corrupt JSON.
 */
export function parseGalleryEnvelope(
  raw: string | null,
  maxItems = GALLERY_MAX_ITEMS,
): SavedWindow[] {
  if (typeof raw !== 'string' || raw.trim().length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!parsed || typeof parsed !== 'object') return [];
  const envelope = parsed as Record<string, unknown>;
  if (envelope.v !== 1 || !Array.isArray(envelope.items)) return [];

  const limit = Math.max(1, Math.floor(maxItems));
  const seenIds = new Set<string>();
  const valid: SavedWindow[] = [];

  for (let i = 0; i < envelope.items.length; i++) {
    const candidate = normalizeSavedItem(envelope.items[i]);
    if (!candidate) continue;
    if (seenIds.has(candidate.id)) continue;
    seenIds.add(candidate.id);
    valid.push({
      id: candidate.id,
      title: sanitizeTitle(candidate.title, 'Untitled Window'),
      savedAt: candidate.savedAt,
      commissionDate: candidate.commissionDate,
      window: cloneWindow(candidate.window),
    });
    if (valid.length >= limit) break;
  }

  return valid;
}

/**
 * Creates a storage-injected gallery store capped at 36 newest items.
 */
export function createGalleryStore(options: GalleryStoreOptions = {}): GalleryStore {
  const storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
  const key = options.key ?? GALLERY_STORAGE_KEY;
  const now = options.now ?? (() => new Date());
  const maxItems = Math.max(1, Math.floor(options.maxItems ?? GALLERY_MAX_ITEMS));

  let memoryCache: SavedWindow[] | null = null;
  // True when the last write failed to persist: memoryCache is then newer than storage.
  let unpersisted = false;

  const readItems = (): SavedWindow[] => {
    if (unpersisted && memoryCache) return memoryCache.map(cloneSaved);
    if (storage) {
      try {
        const raw = storage.getItem(key);
        const parsed = parseGalleryEnvelope(raw, maxItems);
        memoryCache = parsed;
        return parsed;
      } catch {
        return memoryCache ? memoryCache.map(cloneSaved) : [];
      }
    }
    return memoryCache ? memoryCache.map(cloneSaved) : [];
  };

  type WriteOutcome = { items: SavedWindow[]; droppedByQuota: number; quotaExceeded: boolean; persisted: boolean };

  const writeItems = (items: SavedWindow[], allowTrimOldest: boolean): WriteOutcome => {
    const outcome = writeItemsRaw(items, allowTrimOldest);
    unpersisted = Boolean(storage) && !outcome.persisted;
    return outcome;
  };

  const writeItemsRaw = (items: SavedWindow[], allowTrimOldest: boolean): WriteOutcome => {
    let working = items.slice(0, maxItems);
    memoryCache = working.map(cloneSaved);

    if (!storage) {
      return { items: working, droppedByQuota: 0, quotaExceeded: false, persisted: false };
    }

    const tryPersist = (list: SavedWindow[]): boolean => {
      try {
        const payload: GalleryEnvelope = { v: 1, items: list };
        storage.setItem(key, JSON.stringify(payload));
        return true;
      } catch {
        return false;
      }
    };

    if (tryPersist(working)) {
      return { items: working, droppedByQuota: 0, quotaExceeded: false, persisted: true };
    }

    if (allowTrimOldest) {
      let droppedByQuota = 0;
      while (working.length > 1) {
        working = working.slice(0, working.length - 1);
        droppedByQuota += 1;
        if (tryPersist(working)) {
          memoryCache = working.map(cloneSaved);
          return {
            items: working,
            droppedByQuota,
            quotaExceeded: true,
            persisted: true,
          };
        }
      }
    }

    return {
      items: memoryCache.map(cloneSaved),
      droppedByQuota: 0,
      quotaExceeded: true,
      persisted: false,
    };
  };

  const list = (): SavedWindow[] => readItems().map(cloneSaved);

  const insertItem = (
    win: GlassWindow,
    rawTitle: string,
    commissionDate: string | null,
  ): SaveResult => {
    if (!windowIsValid(win)) {
      throw new Error('Cannot save an invalid GlassWindow.');
    }

    const existing = readItems();
    const date = now();
    const fallbackTitle = defaultTitleForWindow(win);
    const title = sanitizeTitle(rawTitle, fallbackTitle);
    const cleanDate = isValidCommissionDate(commissionDate) ? commissionDate : null;

    const item: SavedWindow = {
      id: nextSavedId(date.getTime()),
      title,
      savedAt: date.toISOString(),
      commissionDate: cleanDate,
      window: cloneWindow(win),
    };

    const combined = [item, ...existing];
    const droppedByCap = Math.max(0, combined.length - maxItems);
    const capped = combined.slice(0, maxItems);

    const persistedState = writeItems(capped, true);
    const totalDropped = droppedByCap + persistedState.droppedByQuota;

    return {
      item: cloneSaved(item),
      items: persistedState.items.map(cloneSaved),
      droppedOldest: totalDropped > 0,
      droppedCount: totalDropped,
      quotaExceeded: persistedState.quotaExceeded,
      persisted: persistedState.persisted,
    };
  };

  const save = (
    win: GlassWindow,
    title: string,
    commissionDate: string | null,
  ): SaveResult => insertItem(win, title, commissionDate);

  const duplicate = (id: string): SaveResult | null => {
    const existing = readItems();
    const target = existing.find((item) => item.id === id);
    if (!target) return null;

    const copyBase = target.title.trim() || defaultTitleForWindow(target.window);
    const suffix = ' (Copy)';
    const trimmedBase = copyBase.slice(0, Math.max(1, MAX_TITLE_LENGTH - suffix.length)).trimEnd();
    return insertItem(target.window, `${trimmedBase}${suffix}`, target.commissionDate);
  };

  const rename = (id: string, title: string): RenameResult => {
    const existing = readItems();
    const idx = existing.findIndex((item) => item.id === id);
    if (idx < 0) {
      return {
        item: null,
        items: existing.map(cloneSaved),
        quotaExceeded: false,
        persisted: true,
      };
    }

    const current = existing[idx];
    const nextTitle = sanitizeTitle(title, current.title);
    const updated: SavedWindow = {
      ...current,
      title: nextTitle,
      window: cloneWindow(current.window),
    };
    const nextList = existing.slice();
    nextList[idx] = updated;

    const persistedState = writeItems(nextList, false);
    return {
      item: cloneSaved(updated),
      items: persistedState.items.map(cloneSaved),
      quotaExceeded: persistedState.quotaExceeded,
      persisted: persistedState.persisted,
    };
  };

  const remove = (id: string): RemoveResult => {
    const existing = readItems();
    const nextList = existing.filter((item) => item.id !== id);
    if (nextList.length === existing.length) {
      return {
        removed: false,
        items: existing.map(cloneSaved),
        quotaExceeded: false,
        persisted: true,
      };
    }

    const persistedState = writeItems(nextList, false);
    return {
      removed: true,
      items: persistedState.items.map(cloneSaved),
      quotaExceeded: persistedState.quotaExceeded,
      persisted: persistedState.persisted,
    };
  };

  return {
    list,
    save,
    duplicate,
    rename,
    remove,
  };
}
