import { describe, expect, it, vi } from 'vitest';
import { hasSelfIntersection, litAt, validatePane } from '../../src/engine';
import { defaultGroove, periodFor } from '../../src/groove';
import type { GlassWindow, Pane, Point } from '../../src/types';
import {
  FREEHAND_EPSILON,
  KEYBOARD_MOVE_STEP,
  KEYBOARD_MOVE_STEP_SHIFT,
  convexHull,
  createHitsCache,
  createPresetShape,
  cycleOverlappingPaneId,
  douglasPeucker,
  findPanesAtPoint,
  keyboardMoveDelta,
  simplifyFreehandStroke,
  snapPoint,
  stagePixelToUnit,
  stageUnitToPixel,
  translatePolygonClamped,
} from '../../src/ui/geometry';

describe('stage pointer <-> unit mapping', () => {
  it('round-trips unit coordinates and applies 0.065 bezel / 0.87 aperture', () => {
    const side = 500;
    expect(stageUnitToPixel({ x: 0, y: 0 }, side)).toEqual({ x: 32.5, y: 32.5 });
    expect(stageUnitToPixel({ x: 1, y: 1 }, side)).toEqual({ x: 467.5, y: 467.5 });

    const pts: Point[] = [
      { x: 0, y: 0 },
      { x: 0.25, y: 0.75 },
      { x: 0.5, y: 0.5 },
      { x: 0.91, y: 0.13 },
    ];
    for (const p of pts) {
      const px = stageUnitToPixel(p, side);
      const back = stagePixelToUnit(px.x, px.y, side);
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }

    expect(stagePixelToUnit(100, 100, 0)).toEqual({ x: 0, y: 0 });
  });
});

describe('douglasPeucker & convex hull repair', () => {
  it('simplifies noisy strokes to 3..12 vertices and preserves closed loop shape', () => {
    // 40-point noisy circle stroke
    const circleStroke: Point[] = Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return {
        x: 0.5 + 0.25 * Math.cos(a) + (i % 2 === 0 ? 0.004 : -0.004),
        y: 0.5 + 0.25 * Math.sin(a),
      };
    });
    const simplified = simplifyFreehandStroke(circleStroke, FREEHAND_EPSILON);
    expect(simplified.length).toBeGreaterThanOrEqual(3);
    expect(simplified.length).toBeLessThanOrEqual(12);
    expect(validatePane(simplified)).toBe(true);

    const line = douglasPeucker(
      [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.005 },
        { x: 1, y: 0 },
      ],
      0.02,
    );
    expect(line).toHaveLength(2);
  });

  it('repairs self-intersecting strokes via convex hull', () => {
    // Figure-8 / bowtie stroke
    const bowtie: Point[] = [
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.8, y: 0.2 },
      { x: 0.2, y: 0.8 },
    ];
    expect(hasSelfIntersection(bowtie)).toBe(true);
    const repaired = simplifyFreehandStroke(bowtie, FREEHAND_EPSILON);
    expect(repaired.length).toBeGreaterThanOrEqual(3);
    expect(hasSelfIntersection(repaired)).toBe(false);
    expect(validatePane(repaired)).toBe(true);

    const hull = convexHull([
      { x: 0.2, y: 0.2 },
      { x: 0.5, y: 0.5 },
      { x: 0.8, y: 0.2 },
      { x: 0.8, y: 0.8 },
      { x: 0.2, y: 0.8 },
    ]);
    expect(hull).toHaveLength(4);
  });
});

describe('magnetic snapping priorities', () => {
  const side = 400; // 1px = 1/(400*0.88) = 0.0028409 unit
  const panes: Pane[] = [
    {
      id: 'p1',
      colorId: 'c0',
      points: [
        { x: 0.5, y: 0.2 },
        { x: 0.8, y: 0.2 },
        { x: 0.8, y: 0.5 },
        { x: 0.5, y: 0.5 },
      ],
    },
  ];

  it('prioritizes vertex (18px) over edge (12px) over border/midline (10px)', () => {
    // Near vertex (0.5, 0.2) within 18px (say ~10px away) while also near midline x=0.5
    const nearVertex = stagePixelToUnit(
      stageUnitToPixel({ x: 0.5, y: 0.2 }, side).x + 8,
      stageUnitToPixel({ x: 0.5, y: 0.2 }, side).y + 8,
      side,
    );
    const vRes = snapPoint(nearVertex, panes, side);
    expect(vRes.snapped).toBe(true);
    expect(vRes.kind).toBe('vertex');
    expect(vRes.point).toEqual({ x: 0.5, y: 0.2 });

    // Near horizontal edge y=0.2 at x=0.65 (far from vertices, within 12px of edge)
    const nearEdge = stagePixelToUnit(
      stageUnitToPixel({ x: 0.65, y: 0.2 }, side).x,
      stageUnitToPixel({ x: 0.65, y: 0.2 }, side).y - 8,
      side,
    );
    const eRes = snapPoint(nearEdge, panes, side);
    expect(eRes.snapped).toBe(true);
    expect(eRes.kind).toBe('edge');
    expect(eRes.point.x).toBeCloseTo(0.65, 5);
    expect(eRes.point.y).toBeCloseTo(0.2, 5);

    // Near midline x=0.5 far from pane (at y=0.85, within 10px of x=0.5)
    const nearMid = stagePixelToUnit(
      stageUnitToPixel({ x: 0.5, y: 0.85 }, side).x + 6,
      stageUnitToPixel({ x: 0.5, y: 0.85 }, side).y,
      side,
    );
    const mRes = snapPoint(nearMid, panes, side);
    expect(mRes.snapped).toBe(true);
    expect(mRes.kind).toBe('midline');
    expect(mRes.point.x).toBe(0.5);

    // Near border x=0 within 10px
    const nearBorder = stagePixelToUnit(
      stageUnitToPixel({ x: 0, y: 0.85 }, side).x + 5,
      stageUnitToPixel({ x: 0, y: 0.85 }, side).y,
      side,
    );
    const bRes = snapPoint(nearBorder, panes, side);
    expect(bRes.snapped).toBe(true);
    expect(bRes.kind).toBe('border');
    expect(bRes.point.x).toBe(0);
  });
});

describe('overlapping pane cycling & keyboard helpers', () => {
  const panes: Pane[] = [
    {
      id: 'big',
      colorId: 'c0',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.1 },
        { x: 0.9, y: 0.9 },
        { x: 0.1, y: 0.9 },
      ],
    },
    {
      id: 'med',
      colorId: 'c1',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.7, y: 0.2 },
        { x: 0.7, y: 0.7 },
        { x: 0.2, y: 0.7 },
      ],
    },
    {
      id: 'small',
      colorId: 'c4',
      points: [
        { x: 0.3, y: 0.3 },
        { x: 0.5, y: 0.3 },
        { x: 0.5, y: 0.5 },
        { x: 0.3, y: 0.5 },
      ],
    },
  ];

  it('cycles overlapping panes smallest-area first', () => {
    const pt = { x: 0.4, y: 0.4 };
    expect(findPanesAtPoint(pt, panes).map((p) => p.id)).toEqual(['small', 'med', 'big']);
    const first = cycleOverlappingPaneId(pt, panes, null);
    expect(first).toBe('small');
    const second = cycleOverlappingPaneId(pt, panes, first);
    expect(second).toBe('med');
    const third = cycleOverlappingPaneId(pt, panes, second);
    expect(third).toBe('big');
    const wrap = cycleOverlappingPaneId(pt, panes, third);
    expect(wrap).toBe('small');
  });

  it('computes keyboard step deltas, clamped translation, and valid preset shapes', () => {
    expect(keyboardMoveDelta('ArrowRight', false)).toEqual({ x: KEYBOARD_MOVE_STEP, y: 0 });
    expect(keyboardMoveDelta('ArrowUp', true)).toEqual({ x: 0, y: -KEYBOARD_MOVE_STEP_SHIFT });
    expect(keyboardMoveDelta('KeyA', false)).toBeNull();

    const moved = translatePolygonClamped(
      [
        { x: 0.7, y: 0.7 },
        { x: 0.95, y: 0.7 },
        { x: 0.95, y: 0.95 },
      ],
      0.5,
      0.5,
    );
    expect(moved[1].x).toBe(1);
    expect(moved[0].x).toBeCloseTo(0.75, 6); // Shape preserved

    for (const preset of ['triangle', 'square', 'hexagon'] as const) {
      const pts = createPresetShape(preset);
      expect(validatePane(pts)).toBe(true);
    }
  });
});

describe('createHitsCache', () => {
  it('matches engine litAt output while computing notes once per window object identity', () => {
    const groove = defaultGroove();
    const periodSec = periodFor(groove);
    const win: GlassWindow = {
      version: 1,
      scale: 'major',
      root: 60,
      richness: 'seventh',
      ray: { periodSec, angle: 0.3 },
      groove,
      panes: [
        {
          id: 'p1',
          colorId: 'c0',
          points: [
            { x: 0.2, y: 0.2 },
            { x: 0.5, y: 0.2 },
            { x: 0.35, y: 0.6 },
          ],
        },
        {
          id: 'p2',
          colorId: 'c4',
          points: [
            { x: 0.55, y: 0.3 },
            { x: 0.85, y: 0.3 },
            { x: 0.7, y: 0.75 },
          ],
        },
      ],
    };

    const spy = vi.fn((w: GlassWindow) => {
      // Delegate to real engine via litAt equivalence by importing computeNotes dynamically?
      // Better: pass real computeNotes wrapped in spy
      return cachedCompute(w);
    });
    const realCache = createHitsCache();
    const cachedCompute = (w: GlassWindow) => realCache.getNotes(w);

    const cache = createHitsCache(spy);
    for (const t of [0, 0.5, 1.2, 2.4, 3.7]) {
      expect(cache.litAt(win, t)).toEqual(litAt(win, t));
    }
    expect(spy).toHaveBeenCalledTimes(1);

    const win2: GlassWindow = { ...win, ray: { periodSec, angle: 0.5 } };
    cache.litAt(win2, 1.0);
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
