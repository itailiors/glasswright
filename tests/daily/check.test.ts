import { describe, expect, it } from 'vitest';
import {
  CHECK_REASONS,
  checkWindowAgainst,
  commissionFor,
  starterWindowFor,
} from '../../src/daily';
import { windowIsValid } from '../../src/engine';
import { defaultGroove, periodFor } from '../../src/groove';
import type { Commission, GlassWindow, Pane } from '../../src/types';

function makePane(id: string, colorId: string, offset = 0): Pane {
  const x = 0.1 + offset * 0.05;
  return {
    id,
    colorId,
    points: [
      { x, y: 0.1 },
      { x: x + 0.1, y: 0.1 },
      { x: x + 0.1, y: 0.25 },
      { x, y: 0.25 },
    ],
  };
}

function makeCommission(overrides: Partial<Commission> = {}): Commission {
  return {
    date: '2026-12-01',
    title: 'Test Commission',
    blurb: 'A test commission.',
    scale: 'major',
    root: 60,
    maxPanes: 5,
    allowedColorIds: ['c0', 'c1', 'c2', 'c4'],
    shareCaption: 'Glasswright',
    ...overrides,
  };
}

describe('starterWindowFor', () => {
  it('builds a valid empty window seeded with the commission scale and root', () => {
    const c = commissionFor('2026-12-05');
    const win = starterWindowFor(c);

    expect(win.version).toBe(1);
    expect(win.panes).toEqual([]);
    expect(win.scale).toBe(c.scale);
    expect(win.root).toBe(c.root);
    expect(win.richness).toBe('seventh');
    expect(win.ray).toEqual({ periodSec: periodFor(defaultGroove()), angle: 0 });
    expect(windowIsValid(win)).toBe(true);
  });
});

describe('checkWindowAgainst', () => {
  it('does not complete on the untouched starter panes alone', () => {
    const c = makeCommission({ maxPanes: 5, allowedColorIds: ['c0', 'c1', 'c2', 'c4'] });
    const win: GlassWindow = {
      ...starterWindowFor(c),
      panes: [
        makePane('starter-1', 'c0', 0),
        makePane('starter-2', 'c1', 1),
        makePane('starter-3', 'c4', 2),
      ],
    };
    const res = checkWindowAgainst(win, c);
    expect(res.ok).toBe(false);
    expect(res.reasons).toContain(CHECK_REASONS.noPlayerPane);
  });

  it('passes when pane count, allowed colours, and distinct chords satisfy the commission', () => {
    const c = makeCommission({ maxPanes: 5, allowedColorIds: ['c0', 'c1', 'c2', 'c4'] });
    const win: GlassWindow = {
      ...starterWindowFor(c),
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c1', 1),
        makePane('p3', 'c4', 2),
      ],
    };

    expect(checkWindowAgainst(win, c)).toEqual({ ok: true, reasons: [] });
  });

  it('allows the window mode and root to differ from the commission suggestion', () => {
    const c = makeCommission({ scale: 'major', root: 60 });
    const win: GlassWindow = {
      ...starterWindowFor(c),
      scale: 'phrygian',
      root: 65,
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c1', 1),
        makePane('p3', 'c2', 2),
      ],
    };

    expect(checkWindowAgainst(win, c)).toEqual({ ok: true, reasons: [] });
  });

  it('rejects too few panes', () => {
    const c = makeCommission({ maxPanes: 6 });
    const win: GlassWindow = {
      ...starterWindowFor(c),
      panes: [makePane('p1', 'c0', 0), makePane('p2', 'c1', 1)],
    };

    const res = checkWindowAgainst(win, c);
    expect(res.ok).toBe(false);
    expect(res.reasons).toContain(CHECK_REASONS.tooFewPanes);
  });

  it('rejects too many panes', () => {
    const c = makeCommission({ maxPanes: 4 });
    const win: GlassWindow = {
      ...starterWindowFor(c),
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c1', 1),
        makePane('p3', 'c2', 2),
        makePane('p4', 'c4', 3),
        makePane('p5', 'c0', 4),
      ],
    };

    const res = checkWindowAgainst(win, c);
    expect(res.ok).toBe(false);
    expect(res.reasons).toContain(CHECK_REASONS.tooManyPanes);
  });

  it('rejects forbidden colours', () => {
    const c = makeCommission({ maxPanes: 5, allowedColorIds: ['c0', 'c1', 'c2'] });
    const win: GlassWindow = {
      ...starterWindowFor(c),
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c1', 1),
        makePane('p3', 'c7', 2),
      ],
    };

    const res = checkWindowAgainst(win, c);
    expect(res.ok).toBe(false);
    expect(res.reasons).toContain(CHECK_REASONS.forbiddenColor);
  });

  it('enforces 3 distinct chords when maxPanes >= 4 and 2 distinct chords when maxPanes < 4', () => {
    const c4 = makeCommission({ maxPanes: 4, allowedColorIds: ['c0', 'c1', 'c2', 'c4'] });
    const twoChordWin: GlassWindow = {
      ...starterWindowFor(c4),
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c1', 1),
        makePane('p3', 'c0', 2),
      ],
    };
    const res4 = checkWindowAgainst(twoChordWin, c4);
    expect(res4.ok).toBe(false);
    expect(res4.reasons).toContain(CHECK_REASONS.tooFewChordsThree);

    const c3 = makeCommission({ maxPanes: 3, allowedColorIds: ['c0', 'c1', 'c2', 'c4'] });
    expect(checkWindowAgainst(twoChordWin, c3)).toEqual({ ok: true, reasons: [] });

    const oneChordWin: GlassWindow = {
      ...starterWindowFor(c3),
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c0', 1),
        makePane('p3', 'c0', 2),
      ],
    };
    const res3 = checkWindowAgainst(oneChordWin, c3);
    expect(res3.ok).toBe(false);
    expect(res3.reasons).toContain(CHECK_REASONS.tooFewChordsTwo);
  });

  it('handles 2-pane and 2-colour limit templates without soft-locking', () => {
    const twoPaneLimit = makeCommission({ maxPanes: 2, allowedColorIds: ['c0', 'c3'] });
    const win2: GlassWindow = {
      ...starterWindowFor(twoPaneLimit),
      panes: [makePane('p1', 'c0', 0), makePane('p2', 'c3', 1)],
    };
    expect(checkWindowAgainst(win2, twoPaneLimit)).toEqual({ ok: true, reasons: [] });

    const twoColorLimit = makeCommission({ maxPanes: 6, allowedColorIds: ['c0', 'c4'] });
    const win6: GlassWindow = {
      ...starterWindowFor(twoColorLimit),
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c4', 1),
        makePane('p3', 'c0', 2),
      ],
    };
    expect(checkWindowAgainst(win6, twoColorLimit)).toEqual({ ok: true, reasons: [] });
  });

  it('flags invalid windows', () => {
    const c = makeCommission();
    const invalidWin: GlassWindow = {
      ...starterWindowFor(c),
      scale: 'not-a-mode' as unknown as GlassWindow['scale'],
      panes: [
        makePane('p1', 'c0', 0),
        makePane('p2', 'c1', 1),
        makePane('p3', 'c2', 2),
      ],
    };

    const res = checkWindowAgainst(invalidWin, c);
    expect(res.ok).toBe(false);
    expect(res.reasons).toContain(CHECK_REASONS.invalidWindow);
  });
});
