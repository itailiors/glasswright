import { describe, expect, it } from 'vitest';
import { defaultGroove } from '../src/groove';
import { PALETTE } from '../src/palette';
import type { GlassWindow } from '../src/types';

describe('contract', () => {
  it('accepts an empty window', () => {
    const w: GlassWindow = { version: 1, panes: [], scale: 'major', richness: 'seventh', root: 60, ray: { periodSec: 8, angle: 0 }, groove: defaultGroove() };
    expect(w.panes).toHaveLength(0);
  });
  it('palette has 8 unique slots with degrees 0..7', () => {
    expect(PALETTE.map((c) => c.id)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']);
    expect(PALETTE.map((c) => c.degree)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });
});
