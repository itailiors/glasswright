import { describe, expect, it } from 'vitest';
import { defaultGroove } from '../../src/groove';
import { PALETTE } from '../../src/palette';
import { drawWindow, renderStillPng } from '../../src/render';
import type { GlassWindow, Pane } from '../../src/types';
import { createFakeCanvasContext } from './fakeCtx';

function makeRectPane(id: string, colorId: string, x: number, y: number, w: number, h: number): Pane {
  return {
    id,
    colorId,
    points: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
  };
}

function makeWindow(panes: Pane[]): GlassWindow {
  return {
    version: 1,
    richness: 'seventh',
    scale: 'major',
    root: 60,
    ray: { periodSec: 4, angle: 0.25 },
    groove: defaultGroove(),
    panes,
  };
}

describe('drawWindow & renderStillPng', () => {
  it('draws without throwing for empty, 1-pane, 40-pane, concave, and edge-case inputs', () => {
    const emptyWin = makeWindow([]);
    const singleWin = makeWindow([makeRectPane('p0', 'c0', 0.2, 0.2, 0.4, 0.4)]);
    const concaveWin = makeWindow([
      {
        id: 'concave-1',
        colorId: 'c4',
        points: [
          { x: 0.2, y: 0.2 },
          { x: 0.75, y: 0.2 },
          { x: 0.45, y: 0.5 },
          { x: 0.75, y: 0.8 },
          { x: 0.2, y: 0.8 },
          { x: 0.3, y: 0.5 },
        ],
      },
    ]);
    const fortyWin = makeWindow(
      Array.from({ length: 40 }, (_, i) =>
        makeRectPane(
          `p-${i}`,
          PALETTE[i % PALETTE.length].id,
          (i % 8) * 0.1 + 0.05,
          Math.floor(i / 8) * 0.16 + 0.05,
          0.12,
          0.14,
        ),
      ),
    );

    for (const win of [emptyWin, singleWin, concaveWin, fortyWin]) {
      for (const reducedMotion of [false, true]) {
        const { ctx } = createFakeCanvasContext();
        expect(() =>
          drawWindow(ctx, win, {
            width: 640,
            height: 640,
            hits: [
              { paneId: win.panes[0]?.id ?? 'missing', intensity: 0.9 },
              { paneId: 'unknown-pane-id', intensity: 1.0 },
              { paneId: 'nan-pane', intensity: Number.NaN },
            ],
            rayPos: 0.45,
            selectedPaneId: win.panes[0]?.id ?? 'unknown-selected',
            reducedMotion,
          }),
        ).not.toThrow();
      }
    }

    // Zero size canvas guard
    const { ctx: zeroCtx, calls } = createFakeCanvasContext();
    drawWindow(zeroCtx, singleWin, { width: 0, height: 0, hits: [], rayPos: 0.5 });
    expect(calls).toHaveLength(0);
  });

  it('paints panes in strict z-order and draws lead for pane i before fills of pane i+1', () => {
    const win = makeWindow([
      makeRectPane('z0', 'c0', 0.1, 0.1, 0.35, 0.35),
      makeRectPane('z1', 'c1', 0.25, 0.25, 0.35, 0.35),
      makeRectPane('z2', 'c4', 0.4, 0.4, 0.35, 0.35),
    ]);
    const { ctx, calls } = createFakeCanvasContext();
    drawWindow(ctx, win, { width: 500, height: 500, hits: [], rayPos: 0.5 });

    // Locate the body fill (alpha 0.30, fillStyle === color.hex) and base lead stroke (#141219) for each pane.
    const bodyIdx = ['c0', 'c1', 'c4'].map((cid) => {
      const hex = PALETTE.find((c) => c.id === cid)!.hex;
      return calls.findIndex(
        (c) =>
          c.name === 'fill' &&
          c.state.globalCompositeOperation === 'source-over' &&
          Math.abs(c.state.globalAlpha - 0.3) < 1e-6 &&
          c.state.fillStyle === hex,
      );
    });

    const leadStrokeIndices = calls
      .map((c, idx) =>
        c.name === 'stroke' &&
        c.state.globalCompositeOperation === 'source-over' &&
        c.state.strokeStyle === '#141219'
          ? idx
          : -1,
      )
      .filter((idx) => idx >= 0);

    expect(bodyIdx[0]).toBeGreaterThan(-1);
    expect(bodyIdx[1]).toBeGreaterThan(bodyIdx[0]);
    expect(bodyIdx[2]).toBeGreaterThan(bodyIdx[1]);
    expect(leadStrokeIndices).toHaveLength(3);

    // Lead for pane i must be stroked after pane i's fills and before pane i+1's fills
    expect(leadStrokeIndices[0]).toBeGreaterThan(bodyIdx[0]);
    expect(leadStrokeIndices[0]).toBeLessThan(bodyIdx[1]);
    expect(leadStrokeIndices[1]).toBeGreaterThan(bodyIdx[1]);
    expect(leadStrokeIndices[1]).toBeLessThan(bodyIdx[2]);
    expect(leadStrokeIndices[2]).toBeGreaterThan(bodyIdx[2]);
  });

  it('enforces reducedMotion beam guide, capped bloom alpha, and no white chord flash', () => {
    const win = makeWindow([makeRectPane('p0', 'c0', 0.2, 0.2, 0.5, 0.5)]);

    const normal = createFakeCanvasContext();
    drawWindow(normal.ctx, win, {
      width: 500,
      height: 500,
      hits: [{ paneId: 'p0', intensity: 1 }],
      rayPos: 0.5,
      reducedMotion: false,
    });

    const reduced = createFakeCanvasContext();
    drawWindow(reduced.ctx, win, {
      width: 500,
      height: 500,
      hits: [{ paneId: 'p0', intensity: 1 }],
      rayPos: 0.5,
      reducedMotion: true,
    });

    // Normal mode has white chord flash stroke (#ffffff, screen blend, alpha 0.55)
    const normalFlash = normal.calls.some(
      (c) =>
        c.name === 'stroke' &&
        c.state.globalCompositeOperation === 'screen' &&
        c.state.strokeStyle === '#ffffff',
    );
    expect(normalFlash).toBe(true);

    // Reduced motion uses dashed guide, skips white chord flash, and caps lit bloom alpha <= 0.65 * 0.35
    expect(reduced.calls.some((c) => c.name === 'setLineDash')).toBe(true);
    const reducedFlash = reduced.calls.some(
      (c) =>
        c.name === 'stroke' &&
        c.state.globalCompositeOperation === 'screen' &&
        c.state.strokeStyle === '#ffffff',
    );
    expect(reducedFlash).toBe(false);

    const bloomFills = reduced.calls.filter(
      (c) =>
        c.name === 'fill' &&
        c.state.globalCompositeOperation === 'screen' &&
        typeof c.state.fillStyle === 'string',
    );
    expect(bloomFills.length).toBeGreaterThan(0);
    for (const bf of bloomFills) {
      expect(bf.state.globalAlpha).toBeLessThanOrEqual(0.65 * 0.35 + 1e-6);
    }
  });

  it('caches bezel, glass, and beam gradients across frames at constant dimensions', () => {
    const win = makeWindow([
      makeRectPane('p0', 'c0', 0.1, 0.1, 0.4, 0.4),
      makeRectPane('p1', 'c4', 0.3, 0.3, 0.4, 0.4),
    ]);
    const { ctx, gradients } = createFakeCanvasContext();

    drawWindow(ctx, win, {
      width: 640,
      height: 640,
      hits: [{ paneId: 'p0', intensity: 0.8 }],
      rayPos: 0.3,
    });
    const afterFrame1 = gradients.length;
    expect(afterFrame1).toBeGreaterThan(0);

    drawWindow(ctx, win, {
      width: 640,
      height: 640,
      hits: [{ paneId: 'p0', intensity: 0.5 }],
      rayPos: 0.6,
    });
    expect(gradients.length).toBe(afterFrame1);
  });

  it('renderStillPng returns null cleanly when DOM and OffscreenCanvas are absent', () => {
    const win = makeWindow([makeRectPane('p0', 'c0', 0.2, 0.2, 0.5, 0.5)]);
    const result = renderStillPng(win, 256);
    expect(result).toBeNull();
  });
});
