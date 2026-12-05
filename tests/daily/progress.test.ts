import { describe, expect, it } from 'vitest';
import {
  PROGRESS_STORAGE_KEY,
  type StorageLike,
  createProgressStore,
  shareLine,
} from '../../src/daily';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe('progress store', () => {
  it('records completions in a versioned envelope under glasswright.done.v1', () => {
    const storage = createMemoryStorage();
    const store = createProgressStore({ storage });

    expect(store.isDone('2026-12-01')).toBe(false);
    expect(store.totalDone()).toBe(0);

    store.markDone('2026-12-01', 'gw-1');
    store.markDone('2026-12-02');

    expect(store.isDone('2026-12-01')).toBe(true);
    expect(store.isDone('2026-12-02')).toBe(true);
    expect(store.totalDone()).toBe(2);

    const raw = storage.getItem(PROGRESS_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(JSON.parse(raw!)).toEqual({
      v: 1,
      done: {
        '2026-12-01': { windowId: 'gw-1' },
        '2026-12-02': {},
      },
    });
  });

  it('computes currentStreak ending today or yesterday, and bestStreak across gaps', () => {
    const storage = createMemoryStorage();
    const store = createProgressStore({ storage });

    // Run 1: 4 days across month/year boundary
    store.markDone('2026-12-30');
    store.markDone('2026-12-31');
    store.markDone('2027-01-01');
    store.markDone('2027-01-02');

    // Gap on 2027-01-03, then Run 2: 2 days
    store.markDone('2027-01-04');
    store.markDone('2027-01-05');

    expect(store.bestStreak()).toBe(4);
    expect(store.currentStreak('2027-01-05')).toBe(2); // ending today
    expect(store.currentStreak('2027-01-06')).toBe(2); // ending yesterday
    expect(store.currentStreak('2027-01-07')).toBe(0); // broken after missing yesterday
    expect(store.totalDone()).toBe(6);
  });

  it('recovers gracefully from corrupt JSON, wrong envelope version, or invalid keys', () => {
    const corrupt = createProgressStore({
      storage: createMemoryStorage({ [PROGRESS_STORAGE_KEY]: '{not-valid-json' }),
    });
    expect(corrupt.totalDone()).toBe(0);
    expect(corrupt.bestStreak()).toBe(0);
    expect(corrupt.currentStreak('2026-12-05')).toBe(0);
    corrupt.markDone('2026-12-05');
    expect(corrupt.isDone('2026-12-05')).toBe(true);

    const wrongVersion = createProgressStore({
      storage: createMemoryStorage({
        [PROGRESS_STORAGE_KEY]: JSON.stringify({ v: 99, done: { '2026-12-01': {} } }),
      }),
    });
    expect(wrongVersion.totalDone()).toBe(0);

    const mixed = createProgressStore({
      storage: createMemoryStorage({
        [PROGRESS_STORAGE_KEY]: JSON.stringify({
          v: 1,
          done: {
            '2026-12-01': { windowId: 'ok' },
            '2026-02-29': {}, // invalid non-leap date
            '2026-12-02': 'bad-value',
          },
        }),
      }),
    });
    expect(mixed.totalDone()).toBe(1);
    expect(mixed.isDone('2026-12-01')).toBe(true);
    expect(mixed.isDone('2026-12-02')).toBe(false);
  });

  it('falls back to in-memory state if storage throws', () => {
    const throwingStorage: StorageLike = {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('quota');
      },
    };
    const store = createProgressStore({ storage: throwingStorage });
    store.markDone('2026-12-05');
    expect(store.isDone('2026-12-05')).toBe(true);
    expect(store.currentStreak('2026-12-05')).toBe(1);
  });
});

describe('shareLine', () => {
  it('formats spoiler-free share line with U+2726 star and stays within 60 chars', () => {
    expect(shareLine(12, 5, 4)).toBe('Glasswright #12 \u2726 5 panes \u00b7 4 chords');
    expect(shareLine(1, 1, 1)).toBe('Glasswright #1 \u2726 1 pane \u00b7 1 chord');

    const emojiRe = /\p{Extended_Pictographic}/u;
    for (const [num, panes, chords] of [
      [1, 3, 3],
      [999, 12, 8],
      [1234567890, 12, 8],
    ]) {
      const line = shareLine(num, panes, chords);
      expect(line.length).toBeLessThanOrEqual(60);
      expect(line).toContain('\u2726');
      expect(emojiRe.test(line.replace(/\u2726/g, ''))).toBe(false);
    }
  });
});
