import { describe, expect, it } from 'vitest';
import { chordTimeline } from '../../src/band';
import { defaultGroove, periodFor } from '../../src/groove';
import { PALETTE } from '../../src/palette';
import type { GlassWindow, Pane } from '../../src/types';

function makeRectPane(id: string, colorId: string, x0: number, x1: number, y0 = 0.2, y1 = 0.6): Pane {
  return {
    id,
    colorId,
    points: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  };
}

function makeWin(panes: Pane[], bars: 2 | 4 = 4): GlassWindow {
  const groove = { ...defaultGroove('lofi'), bars };
  return {
    version: 1,
    panes,
    scale: 'major',
    root: 60,
    richness: 'ninth',
    groove,
    ray: { periodSec: periodFor(groove), angle: 0 },
  };
}

describe('band timeline: chordTimeline', () => {
  it('returns [] when window has no valid panes', () => {
    expect(chordTimeline(makeWin([]))).toEqual([]);
  });

  it('holds previous chord through empty slots and wraps around to the last hit before slot 0', () => {
    // Hit 1 around x=0.30 (4 bars = 8 slots -> slot 2)
    // Hit 2 around x=0.78 (4 bars = 8 slots -> slot 6)
    // Slots 0,1 before first hit must wrap to Hit 2's chord (c4).
    // Slots 2,3,4,5 hold Hit 1 (c1). Slots 6,7 hold Hit 2 (c4).
    const panes = [
      makeRectPane('p1', 'c1', 0.3, 0.4),
      makeRectPane('p2', 'c4', 0.78, 0.88),
    ];
    const tl = chordTimeline(makeWin(panes, 4));
    expect(tl).toHaveLength(8);
    expect(tl.map((s) => s.slotIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);

    expect(tl[0].chord.paneId).toBe('p2');
    expect(tl[1].chord.paneId).toBe('p2');
    expect(tl[2].chord.paneId).toBe('p1');
    expect(tl[3].chord.paneId).toBe('p1');
    expect(tl[4].chord.paneId).toBe('p1');
    expect(tl[5].chord.paneId).toBe('p1');
    expect(tl[6].chord.paneId).toBe('p2');
    expect(tl[7].chord.paneId).toBe('p2');
  });

  it('picks largest area in a slot and breaks equal-area ties by highest z', () => {
    // Two panes in slot 0: small high-z vs large low-z -> large wins
    const smallTop = makeRectPane('smallTop', 'c2', 0.02, 0.06, 0.1, 0.2);
    const largeBottom = makeRectPane('largeBottom', 'c3', 0.04, 0.12, 0.3, 0.8);
    const tlArea = chordTimeline(makeWin([largeBottom, smallTop], 4));
    expect(tlArea[0].chord.paneId).toBe('largeBottom');

    // Equal area panes in slot 0 at slightly different 16th steps (0.01 vs 0.05) -> higher z wins
    const eqLow = makeRectPane('eqLow', 'c0', 0.01, 0.06, 0.1, 0.4);
    const eqHigh = makeRectPane('eqHigh', 'c5', 0.05, 0.1, 0.5, 0.8);
    const tlTie = chordTimeline(makeWin([eqLow, eqHigh], 4));
    expect(tlTie[0].chord.paneId).toBe('eqHigh');
  });

  it('yields exactly bars * 2 slots and at most bars * 2 distinct chord changes on a dense 12-pane window', () => {
    const densePanes: Pane[] = Array.from({ length: 12 }, (_, i) => {
      const x0 = 0.02 + i * 0.075;
      const y0 = (i % 3) * 0.25 + 0.05;
      return makeRectPane(`d${i}`, PALETTE[i % PALETTE.length].id, x0, x0 + 0.06, y0, y0 + 0.2);
    });

    for (const bars of [2, 4] as const) {
      const tl = chordTimeline(makeWin(densePanes, bars));
      expect(tl).toHaveLength(bars * 2);

      let changes = 0;
      for (let i = 1; i < tl.length; i++) {
        if (tl[i].chord.paneId !== tl[i - 1].chord.paneId) changes++;
      }
      expect(changes).toBeLessThanOrEqual(bars * 2);
    }
  });
});
