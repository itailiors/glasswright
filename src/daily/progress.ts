import { addDays, isValidDateString, utcDayIndex } from './date';

export const PROGRESS_STORAGE_KEY = 'glasswright.done.v1';

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
};

export type DoneRecord = {
  windowId?: string;
};

export type ProgressEnvelope = {
  v: 1;
  done: Record<string, DoneRecord>;
};

export type ProgressStoreOptions = {
  storage?: StorageLike | null;
  key?: string;
};

export type ProgressStore = {
  markDone(dateStr: string, windowId?: string): void;
  isDone(dateStr: string): boolean;
  currentStreak(todayStr: string): number;
  bestStreak(): number;
  totalDone(): number;
};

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

function cloneDoneMap(done: Record<string, DoneRecord>): Record<string, DoneRecord> {
  const copy: Record<string, DoneRecord> = {};
  for (const [dateStr, rec] of Object.entries(done)) {
    copy[dateStr] = rec.windowId !== undefined ? { windowId: rec.windowId } : {};
  }
  return copy;
}

/** Parses a serialized `ProgressEnvelope` JSON string safely, dropping invalid entries. */
export function parseProgressEnvelope(raw: string | null): Record<string, DoneRecord> {
  if (typeof raw !== 'string' || raw.trim().length === 0) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1) return {};
  if (!obj.done || typeof obj.done !== 'object' || Array.isArray(obj.done)) return {};

  const out: Record<string, DoneRecord> = {};
  for (const [dateStr, value] of Object.entries(obj.done as Record<string, unknown>)) {
    if (!isValidDateString(dateStr)) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const rec = value as Record<string, unknown>;
    if (typeof rec.windowId === 'string' && rec.windowId.length > 0) {
      out[dateStr] = { windowId: rec.windowId };
    } else {
      out[dateStr] = {};
    }
  }
  return out;
}

/** Creates a storage-injected store tracking completed daily commissions and streaks. */
export function createProgressStore(options: ProgressStoreOptions = {}): ProgressStore {
  const storage = options.storage === undefined ? resolveDefaultStorage() : options.storage;
  const key = options.key ?? PROGRESS_STORAGE_KEY;
  let memoryCache: Record<string, DoneRecord> = {};

  // After a failed write (quota) storage holds stale data: keep serving the in-memory copy.
  let memoryOnly = false;

  const readDone = (): Record<string, DoneRecord> => {
    if (!storage || memoryOnly) return cloneDoneMap(memoryCache);
    try {
      const raw = storage.getItem(key);
      const parsed = parseProgressEnvelope(raw);
      memoryCache = parsed;
      return cloneDoneMap(parsed);
    } catch {
      return cloneDoneMap(memoryCache);
    }
  };

  const writeDone = (done: Record<string, DoneRecord>): void => {
    memoryCache = cloneDoneMap(done);
    if (!storage) return;
    try {
      const payload: ProgressEnvelope = { v: 1, done: memoryCache };
      storage.setItem(key, JSON.stringify(payload));
      memoryOnly = false;
    } catch {
      // Retain in-memory state if storage fails or quota is exceeded
      memoryOnly = true;
    }
  };

  const markDone = (dateStr: string, windowId?: string): void => {
    if (!isValidDateString(dateStr)) return;
    const done = readDone();
    const prev = done[dateStr] ?? {};
    const nextRecord: DoneRecord =
      typeof windowId === 'string' && windowId.length > 0
        ? { windowId }
        : prev.windowId !== undefined
          ? { windowId: prev.windowId }
          : {};
    done[dateStr] = nextRecord;
    writeDone(done);
  };

  const isDone = (dateStr: string): boolean => {
    if (!isValidDateString(dateStr)) return false;
    const done = readDone();
    return Object.prototype.hasOwnProperty.call(done, dateStr);
  };

  const totalDone = (): number => Object.keys(readDone()).length;

  const currentStreak = (todayStr: string): number => {
    if (!isValidDateString(todayStr)) return 0;
    const done = readDone();
    const has = (d: string): boolean => Object.prototype.hasOwnProperty.call(done, d);

    let cursor = '';
    if (has(todayStr)) {
      cursor = todayStr;
    } else {
      const yesterday = addDays(todayStr, -1);
      if (!has(yesterday)) return 0;
      cursor = yesterday;
    }

    let streak = 0;
    while (has(cursor)) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    return streak;
  };

  const bestStreak = (): number => {
    const done = readDone();
    const days = Object.keys(done).map(utcDayIndex).sort((a, b) => a - b);
    if (days.length === 0) return 0;

    let best = 1;
    let run = 1;
    for (let i = 1; i < days.length; i++) {
      if (days[i] === days[i - 1] + 1) {
        run += 1;
        if (run > best) best = run;
      } else if (days[i] > days[i - 1] + 1) {
        run = 1;
      }
    }
    return best;
  };

  return {
    markDone,
    isDone,
    currentStreak,
    bestStreak,
    totalDone,
  };
}

let defaultStore: ProgressStore | null = null;

function storeFor(storage?: StorageLike | null): ProgressStore {
  if (storage !== undefined) {
    return createProgressStore({ storage });
  }
  if (!defaultStore) {
    defaultStore = createProgressStore();
  }
  return defaultStore;
}

/** Marks `dateStr` as completed in progress storage (defaults to `localStorage`). */
export function markDone(dateStr: string, windowId?: string, storage?: StorageLike | null): void {
  storeFor(storage).markDone(dateStr, windowId);
}

/** Returns true if `dateStr` is recorded as completed. */
export function isDone(dateStr: string, storage?: StorageLike | null): boolean {
  return storeFor(storage).isDone(dateStr);
}

/** Returns consecutive completed days ending on `todayStr` or yesterday. */
export function currentStreak(todayStr: string, storage?: StorageLike | null): number {
  return storeFor(storage).currentStreak(todayStr);
}

/** Returns the longest consecutive completed-day streak ever recorded. */
export function bestStreak(storage?: StorageLike | null): number {
  return storeFor(storage).bestStreak();
}

/** Returns the total number of completed commission days. */
export function totalDone(storage?: StorageLike | null): number {
  return storeFor(storage).totalDone();
}

/**
 * Formats a spoiler-free share line (<= 60 chars, using only U+2726 star),
 * e.g. `'Glasswright #12 ✦ 5 panes · 4 chords'`.
 */
export function shareLine(number: number, panes: number, distinctChords: number): string {
  const n = Math.max(1, Math.floor(Number.isFinite(number) ? number : 1));
  const p = Math.max(0, Math.floor(Number.isFinite(panes) ? panes : 0));
  const ch = Math.max(0, Math.floor(Number.isFinite(distinctChords) ? distinctChords : 0));

  const paneWord = p === 1 ? 'pane' : 'panes';
  const chordWord = ch === 1 ? 'chord' : 'chords';
  const full = `Glasswright #${n} \u2726 ${p} ${paneWord} \u00b7 ${ch} ${chordWord}`;
  if (full.length <= 60) return full;

  const compact = `Glasswright #${n} \u2726 ${p}p \u00b7 ${ch}c`;
  return compact.length <= 60 ? compact : compact.slice(0, 60);
}
