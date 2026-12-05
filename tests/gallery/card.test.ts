import { describe, expect, it } from 'vitest';
import { computeNotes, litAt } from '../../src/engine';
import { defaultGroove, periodFor, withGroove } from '../../src/groove';
import {
  CARD_DEFAULT_HEIGHT,
  CARD_DEFAULT_WIDTH,
  computeCardLayout,
  drawCardFrame,
  peakHarmonyTime,
} from '../../src/gallery/card';
import { defaultTitleForWindow, windowChordNames } from '../../src/gallery/chords';
import type { GlassWindow } from '../../src/types';
import { createFakeCanvasContext } from '../render/fakeCtx';

function makeWindow(): GlassWindow {
  return withGroove(makeRawWindow(), defaultGroove());
}

function makeRawWindow(): GlassWindow {
  return {
    version: 1,
    scale: 'major',
    root: 60,
    richness: 'seventh',
    ray: { periodSec: 4, angle: 0 },
    groove: defaultGroove(),
    panes: [
      {
        id: 'right-most',
        colorId: 'c5', // Am7
        points: [
          { x: 0.7, y: 0.2 },
          { x: 0.9, y: 0.2 },
          { x: 0.9, y: 0.5 },
          { x: 0.7, y: 0.5 },
        ],
      },
      {
        id: 'left-most',
        colorId: 'c0', // Cmaj7
        points: [
          { x: 0.2, y: 0.15 },
          { x: 0.4, y: 0.15 },
          { x: 0.4, y: 0.45 },
          { x: 0.2, y: 0.45 },
        ],
      },
      {
        id: 'middle-big',
        colorId: 'c4', // G7
        points: [
          { x: 0.3, y: 0.3 },
          { x: 0.65, y: 0.3 },
          { x: 0.65, y: 0.85 },
          { x: 0.3, y: 0.85 },
        ],
      },
    ],
  };
}

describe('card layout, peakHarmonyTime, chord order, and rendering', () => {
  it('enforces 150px top and 300px bottom safe zones on 1080x1920 and scales cleanly to 720x1280', () => {
    const full = computeCardLayout(CARD_DEFAULT_WIDTH, CARD_DEFAULT_HEIGHT);
    expect(full.safeTop).toBe(150);
    expect(full.safeBottom).toBe(300);
    expect(full.sideMargin).toBe(80);
    expect(full.headerLabelY - full.headerLabelFontPx * 0.5).toBeGreaterThanOrEqual(full.safeTop);
    expect(full.heroX).toBeGreaterThanOrEqual(full.sideMargin);
    expect(full.heroX + full.heroSize).toBeLessThanOrEqual(full.width - full.sideMargin);
    expect(full.heroY).toBeGreaterThan(full.titleY);
    expect(full.chordsY).toBeGreaterThan(full.heroY + full.heroSize);
    expect(full.markY + full.markFontPx * 0.5).toBeLessThanOrEqual(full.contentBottom);

    const half = computeCardLayout(720, 1280);
    expect(half.safeTop).toBe(100);
    expect(half.safeBottom).toBe(200);
    expect(half.heroX).toBeGreaterThanOrEqual(half.sideMargin);
    expect(half.markY + half.markFontPx * 0.5).toBeLessThanOrEqual(half.contentBottom);
  });

  it('orders window chord names left-to-right and derives default titles', () => {
    const win = makeWindow();
    expect(windowChordNames(win)).toEqual(['Cmaj7', 'G7', 'Am7']);
    expect(defaultTitleForWindow(win)).toBe('Cmaj7 – G7 – Am7');
  });

  it('computes peakHarmonyTime deterministically at the moment of greatest lit pane area', () => {
    const emptyWin: GlassWindow = withGroove(
      {
        version: 1,
        scale: 'major',
        root: 60,
        richness: 'triad',
        ray: { periodSec: 4, angle: 0 },
        groove: defaultGroove(),
        panes: [],
      },
      defaultGroove(),
    );
    expect(peakHarmonyTime(emptyWin)).toBe(periodFor(defaultGroove()) / 2);

    const win = makeWindow();
    expect(win.ray.periodSec).toBe(periodFor(win.groove));
    const peakT = peakHarmonyTime(win);
    expect(peakT).toBeGreaterThanOrEqual(0);
    expect(peakT).toBeLessThan(win.ray.periodSec);
    expect(peakHarmonyTime(win)).toBe(peakT);

    // The engine's own notes must offer a moment with 2+ panes lit; the peak should land on such overlap
    const overlapExists = computeNotes(win).some(
      (n) => litAt(win, n.timeSec + 0.002).length >= 2,
    );
    expect(overlapExists).toBe(true);
    const hits = litAt(win, peakT);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...hits.map((h) => h.intensity))).toBeGreaterThan(0.5);
  });

  it('draws complete 9:16 card frames with and without title/date using fake Canvas2D', () => {
    const win = makeWindow();
    const { ctx, calls } = createFakeCanvasContext();

    drawCardFrame(ctx, win, {
      title: 'Winter Rose',
      dateLabel: 'DAILY COMMISSION · 2026-12-05',
      caption: 'Frosted glass chimes',
      showTitleAndDate: true,
      hits: litAt(win, peakHarmonyTime(win)),
      rayPos: 0.4,
      bandPulse: { kick: 0.6, bass: 0.4, hat: 0.3 },
    });

    const textWithTitle = calls
      .filter((c) => c.name === 'fillText')
      .map((c) => String(c.args[0]));
    expect(textWithTitle).toContain('Winter Rose');
    expect(textWithTitle).toContain('DAILY COMMISSION · 2026-12-05');
    expect(textWithTitle).toContain('Cmaj7 · G7 · Am7');
    expect(textWithTitle).toContain('LO-FI 82 BPM · C MAJOR · 7THS · 3 PANES');
    expect(textWithTitle).toContain('✦ GLASSWRIGHT');

    // D minor, ninths, 4 panes formatting check
    const dMinorWin = withGroove(
      {
        ...win,
        scale: 'minor',
        root: 62,
        richness: 'ninth',
        panes: [...win.panes, { ...win.panes[0], id: 'fourth-pane' }],
      },
      defaultGroove('lofi'),
    );
    const { ctx: dMinorCtx, calls: dMinorCalls } = createFakeCanvasContext();
    drawCardFrame(dMinorCtx, dMinorWin, {
      title: 'Dusk',
      dateLabel: 'ORIGINAL WINDOW',
    });
    const dMinorTexts = dMinorCalls
      .filter((c) => c.name === 'fillText')
      .map((c) => String(c.args[0]));
    expect(dMinorTexts).toContain('LO-FI 82 BPM · D MINOR · 9THS · 4 PANES');

    const { ctx: ctxNoHeader, calls: callsNoHeader } = createFakeCanvasContext();
    drawCardFrame(ctxNoHeader, win, {
      title: 'Winter Rose',
      dateLabel: 'DAILY COMMISSION · 2026-12-05',
      showTitleAndDate: false,
    });
    const textWithoutTitle = callsNoHeader
      .filter((c) => c.name === 'fillText')
      .map((c) => String(c.args[0]));
    expect(textWithoutTitle).not.toContain('Winter Rose');
    expect(textWithoutTitle).toContain('✦ GLASSWRIGHT');
  });
});
