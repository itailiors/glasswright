import { describe, expect, it } from 'vitest';
import { defaultGroove } from '../../src/groove';
import {
  GALLERY_MAX_ITEMS,
  GALLERY_STORAGE_KEY,
  createGalleryStore,
  parseGalleryEnvelope,
  type StorageLike,
} from '../../src/gallery/store';
import type { GlassWindow } from '../../src/types';

function makeWindow(colorId = 'c0', periodSec = 4): GlassWindow {
  return {
    version: 1,
    scale: 'major',
    root: 60,
    richness: 'seventh',
    ray: { periodSec, angle: 0 },
    groove: defaultGroove(),
    panes: [
      {
        id: 'p1',
        colorId,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.4, y: 0.1 },
          { x: 0.4, y: 0.4 },
          { x: 0.1, y: 0.4 },
        ],
      },
    ],
  };
}

class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  failSetAtBytes: number | null = null;
  alwaysFailSet = false;

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.alwaysFailSet) {
      throw new Error('QuotaExceededError');
    }
    if (this.failSetAtBytes !== null && value.length > this.failSetAtBytes) {
      throw new Error('QuotaExceededError');
    }
    this.data.set(key, value);
  }

  removeItem(key: string): void {
    this.data.delete(key);
  }
}

describe('gallery store', () => {
  it('saves, lists, duplicates, renames, and removes items with unique ids even at identical timestamps', () => {
    const storage = new MemoryStorage();
    const fixedDate = new Date('2026-12-05T10:00:00.000Z');
    const store = createGalleryStore({
      storage,
      now: () => fixedDate,
    });

    expect(store.list()).toEqual([]);

    const s1 = store.save(makeWindow('c0'), 'Morning Blue', '2026-12-05');
    const s2 = store.save(makeWindow('c4'), '', null);

    expect(s1.item.id).not.toBe(s2.item.id);
    expect(s1.item.title).toBe('Morning Blue');
    expect(s1.item.commissionDate).toBe('2026-12-05');
    expect(s2.item.title).toBe('G7'); // default title from chord name
    expect(s2.item.commissionDate).toBeNull();
    expect(s2.droppedOldest).toBe(false);
    expect(s2.persisted).toBe(true);

    const listed = store.list();
    expect(listed.map((x) => x.id)).toEqual([s2.item.id, s1.item.id]);

    // Deep-clone isolation: mutating returned items does not mutate storage
    listed[0].window.panes[0].points[0].x = 0.99;
    expect(store.list()[0].window.panes[0].points[0].x).toBe(0.1);

    const dup = store.duplicate(s1.item.id);
    expect(dup).not.toBeNull();
    expect(dup!.item.id).not.toBe(s1.item.id);
    expect(dup!.item.title).toBe('Morning Blue (Copy)');
    expect(store.list().length).toBe(3);

    const ren = store.rename(s1.item.id, '  Evening Cobalt  ');
    expect(ren.item?.title).toBe('Evening Cobalt');
    expect(store.list().find((x) => x.id === s1.item.id)?.title).toBe('Evening Cobalt');

    const rem = store.remove(s2.item.id);
    expect(rem.removed).toBe(true);
    expect(store.list().map((x) => x.id)).toEqual([dup!.item.id, s1.item.id]);
    expect(store.remove('missing-id').removed).toBe(false);
  });

  it('caps saved items at 36 newest, drops oldest, and flags droppedOldest', () => {
    const storage = new MemoryStorage();
    let tick = 1000;
    const store = createGalleryStore({
      storage,
      now: () => new Date(tick++),
    });

    const ids: string[] = [];
    for (let i = 0; i < GALLERY_MAX_ITEMS; i++) {
      const res = store.save(makeWindow('c0'), `Win ${i + 1}`, null);
      ids.push(res.item.id);
      expect(res.droppedOldest).toBe(false);
      expect(res.droppedCount).toBe(0);
    }

    expect(store.list().length).toBe(GALLERY_MAX_ITEMS);

    const overflow = store.save(makeWindow('c1'), 'Win 37', null);
    expect(overflow.droppedOldest).toBe(true);
    expect(overflow.droppedCount).toBe(1);
    expect(overflow.items.length).toBe(GALLERY_MAX_ITEMS);
    expect(overflow.items[0].id).toBe(overflow.item.id);
    expect(overflow.items.some((x) => x.id === ids[0])).toBe(false);
    expect(overflow.items.some((x) => x.id === ids[1])).toBe(true);
  });

  it('validates loaded envelopes, drops corrupt/invalid items, and never throws on corrupt JSON', () => {
    expect(parseGalleryEnvelope(null)).toEqual([]);
    expect(parseGalleryEnvelope('{not json')).toEqual([]);
    expect(parseGalleryEnvelope(JSON.stringify({ v: 2, items: [] }))).toEqual([]);

    const valid = makeWindow('c0');
    const invalidWindow = { ...makeWindow('c0'), scale: 'bogus-scale' };
    const invalidPane = makeWindow('c99');

    const raw = JSON.stringify({
      v: 1,
      items: [
        null,
        { id: '', title: 'bad id', savedAt: '2026-12-05T00:00:00Z', commissionDate: null, window: valid },
        { id: 'bad-win', title: 'bad win', savedAt: '2026-12-05T00:00:00Z', commissionDate: null, window: invalidWindow },
        { id: 'bad-pane', title: 'bad pane', savedAt: '2026-12-05T00:00:00Z', commissionDate: null, window: invalidPane },
        { id: 'bad-date', title: 'bad date', savedAt: '2026-12-05T00:00:00Z', commissionDate: '12/05/2026', window: valid },
        { id: 'ok-1', title: 'Valid One', savedAt: '2026-12-05T00:00:00Z', commissionDate: '2026-12-05', window: valid },
        { id: 'ok-1', title: 'Duplicate Id', savedAt: '2026-12-05T00:00:00Z', commissionDate: null, window: valid },
      ],
    });

    const storage = new MemoryStorage();
    storage.setItem(GALLERY_STORAGE_KEY, raw);

    const store = createGalleryStore({ storage });
    const loaded = store.list();
    expect(loaded.length).toBe(1);
    expect(loaded[0].id).toBe('ok-1');
    expect(loaded[0].title).toBe('Valid One');
  });

  it('loads old saves without a groove with Lo-fi defaults', () => {
    const { groove: _omit, ...oldWindow } = makeWindow('c0');
    const storage = new MemoryStorage();
    storage.setItem(
      GALLERY_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        items: [
          { id: 'old-1', title: 'Old Save', savedAt: '2026-12-05T00:00:00Z', commissionDate: null, window: oldWindow },
        ],
      }),
    );

    const loaded = createGalleryStore({ storage }).list();
    expect(loaded.length).toBe(1);
    expect(loaded[0].window.groove.style).toBe('lofi');
  });

  it('handles storage quota exceeded by trimming oldest entries and falling back to memory if full', () => {
    const storage = new MemoryStorage();
    const store = createGalleryStore({ storage });

    const r1 = store.save(makeWindow('c0'), 'First', null);
    const r2 = store.save(makeWindow('c1'), 'Second', null);
    expect(r1.persisted).toBe(true);
    expect(r2.persisted).toBe(true);

    const twoItemBytes = storage.getItem(GALLERY_STORAGE_KEY)!.length;
    storage.failSetAtBytes = twoItemBytes; // allow 2 items max, fail on 3

    const r3 = store.save(makeWindow('c2'), 'Third', null);
    expect(r3.quotaExceeded).toBe(true);
    expect(r3.persisted).toBe(true);
    expect(r3.droppedOldest).toBe(true);
    expect(r3.items.map((x) => x.title)).toEqual(['Third', 'Second']);

    // Total quota failure keeps save in memory without throwing
    storage.alwaysFailSet = true;
    const r4 = store.save(makeWindow('c4'), 'Fourth', null);
    expect(r4.quotaExceeded).toBe(true);
    expect(r4.persisted).toBe(false);
    expect(r4.item.title).toBe('Fourth');
  });
});
