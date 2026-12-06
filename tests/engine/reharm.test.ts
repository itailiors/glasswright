import { describe, expect, it } from 'vitest';
import { reharm, substitutions } from '../../src/engine';
import { defaultGroove, periodFor } from '../../src/groove';
import { PALETTE } from '../../src/palette';
import type { GlassWindow, Pane } from '../../src/types';

function makeRectPane(id: string, colorId: string, x0: number): Pane {
  return {
    id,
    colorId,
    points: [
      { x: x0, y: 0.2 },
      { x: x0 + 0.08, y: 0.2 },
      { x: x0 + 0.08, y: 0.6 },
      { x: x0, y: 0.6 },
    ],
  };
}

function makeWindow(panes: Pane[], partial?: Partial<GlassWindow>): GlassWindow {
  return {
    version: 1,
    panes,
    scale: 'major',
    root: 60,
    richness: 'seventh',
    groove: defaultGroove(),
    ray: { periodSec: periodFor(defaultGroove()), angle: 0 },
    ...partial,
  };
}

describe('reharm: harmonic substitutions and seeded window reharmonisation', () => {
  it('returns up to 3 other colour ids never containing the target colour itself', () => {
    for (const scale of ['major', 'minor', 'dorian', 'lydian', 'mixolydian', 'phrygian'] as const) {
      for (const richness of ['triad', 'seventh', 'ninth'] as const) {
        const win = makeWindow([], { scale, richness });
        for (const color of PALETTE) {
          const subs = substitutions(win, color.id);
          expect(subs.length).toBeGreaterThan(0);
          expect(subs.length).toBeLessThanOrEqual(3);
          expect(subs).not.toContain(color.id);
          expect(new Set(subs).size).toBe(subs.length);
        }
      }
    }
  });

  it('ranks substitutions by shared tones descending, then same tonal function, then lower colour index', () => {
    const win = makeWindow([], { scale: 'major', richness: 'seventh' });
    // In C major 7th:
    // c0 (Imaj7: C,E,G,B) shares 3 tones with c2 (iii7: E,G,B,D) and c5 (vi7: A,C,E,G), both tonic;
    // c2 has lower index than c5 -> ['c2', 'c5', ...]
    // Remaining with 2 shared tones: c3 (F,A,C,E), c4 (G,B,D,F), c7 (Bb,D,F,A -> 0) -> c3 index 3 < c4 index 4
    expect(substitutions(win, 'c0')).toEqual(['c2', 'c5', 'c3']);

    // c1 (ii7: D,F,A,C): c3 (IVmaj7: F,A,C,E) shares 3 & subdominant;
    // c5 (vi7: A,C,E,G) shares 2 (A,C); c6 (viiø7: B,D,F,A) shares 3 (D,F,A)!
    // So c3 (3 shared, same fn) -> c6 (3 shared, diff fn) -> c5 (2 shared, index 5) or c7 (Bb,D,F,A: 3 shared! D,F,A!)
    // Wait: c7 in C major seventh is Bbmaj7 [10, 2, 5, 9] -> shares D, F, A = 3 tones!
    expect(substitutions(win, 'c1')).toEqual(['c3', 'c6', 'c7']);
  });

  it('reharm is deterministic per seed, never mutates input, differs from input, and preserves pane count/ids', () => {
    const panes = [
      makeRectPane('p0', 'c0', 0.05),
      makeRectPane('p1', 'c1', 0.15),
      makeRectPane('p2', 'c2', 0.25),
      makeRectPane('p3', 'c3', 0.35),
      makeRectPane('p4', 'c4', 0.45),
      makeRectPane('p5', 'c5', 0.55),
      makeRectPane('p6', 'c6', 0.65),
      makeRectPane('p7', 'c7', 0.75),
    ];
    const original = makeWindow(panes);
    const snapshot = JSON.stringify(original);

    const r1 = reharm(original, 42);
    const r2 = reharm(original, 42);
    expect(r1).toEqual(r2);
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(r1).not.toBe(original);
    expect(r1.panes).not.toBe(original.panes);
    expect(r1.groove).toEqual(original.groove);
    expect(r1.groove).not.toBe(original.groove);
    expect(r1.panes.map((p) => p.id)).toEqual(original.panes.map((p) => p.id));
    expect(r1.panes.length).toBe(original.panes.length);
    expect(r1.panes.some((p, i) => p.colorId !== original.panes[i].colorId)).toBe(true);

    // Works with a single pane across many seeds (always guaranteed to differ)
    const single = makeWindow([makeRectPane('only', 'c0', 0.2)]);
    for (let seed = 0; seed < 30; seed++) {
      const out = reharm(single, seed);
      expect(out.panes).toHaveLength(1);
      expect(out.panes[0].id).toBe('only');
      expect(out.panes[0].colorId).not.toBe('c0');
    }

    // Empty window returns a fresh empty copy
    const empty = makeWindow([]);
    const emptyOut = reharm(empty, 7);
    expect(emptyOut).toEqual(empty);
    expect(emptyOut).not.toBe(empty);
  });
});
