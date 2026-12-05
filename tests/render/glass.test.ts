import { describe, expect, it } from 'vitest';
import { pointInPolygon } from '../../src/engine/geometry';
import {
  computeJitteredEdges,
  computePaneBubbles,
  EDGE_JITTER_MAX,
  shiftLightness,
} from '../../src/render/glass';
import { generateStriaePixels } from '../../src/render/noise';
import type { Point } from '../../src/types';

const SQUARE: Point[] = [
  { x: 0.1, y: 0.1 },
  { x: 0.5, y: 0.1 },
  { x: 0.5, y: 0.5 },
  { x: 0.1, y: 0.5 },
];

// Concave crescent whose centroid lies outside the polygon.
const CONCAVE_CRESCENT: Point[] = [
  { x: 0.2, y: 0.2 },
  { x: 0.7, y: 0.2 },
  { x: 0.38, y: 0.5 },
  { x: 0.7, y: 0.8 },
  { x: 0.2, y: 0.8 },
  { x: 0.28, y: 0.5 },
];

// Narrow sliver triangle
const THIN_SLIVER: Point[] = [
  { x: 0.1, y: 0.1 },
  { x: 0.9, y: 0.14 },
  { x: 0.12, y: 0.16 },
];

describe('render glass geometry & imperfections', () => {
  it('computes deterministic edge jitter bounded by +-0.0012 unit', () => {
    const e1 = computeJitteredEdges('pane-42', SQUARE);
    const e2 = computeJitteredEdges('pane-42', SQUARE);
    const e3 = computeJitteredEdges('pane-99', SQUARE);

    expect(e1).toEqual(e2);
    expect(e1).not.toEqual(e3);
    expect(e1).toHaveLength(SQUARE.length);

    for (const edge of e1) {
      const mx = (edge.a.x + edge.b.x) * 0.5;
      const my = (edge.a.y + edge.b.y) * 0.5;
      const disp = Math.hypot(edge.ctrl.x - mx, edge.ctrl.y - my);
      expect(disp).toBeLessThanOrEqual(EDGE_JITTER_MAX + 1e-12);
    }
  });

  it('places 2..5 deterministic air bubbles strictly inside convex, concave, and thin polygons', () => {
    const cases: Array<[string, Point[]]> = [
      ['convex-a', SQUARE],
      ['concave-b', CONCAVE_CRESCENT],
      ['sliver-c', THIN_SLIVER],
    ];

    for (const [id, pts] of cases) {
      const b1 = computePaneBubbles(id, pts);
      const b2 = computePaneBubbles(id, pts);
      expect(b1).toEqual(b2);
      expect(b1.length).toBeGreaterThanOrEqual(2);
      expect(b1.length).toBeLessThanOrEqual(5);

      for (const bubble of b1) {
        expect(pointInPolygon({ x: bubble.x, y: bubble.y }, pts)).toBe(true);
        expect(bubble.rx).toBeGreaterThanOrEqual(0.0016);
        expect(bubble.rx).toBeLessThanOrEqual(0.004);
      }
    }
  });

  it('generates deterministic antique-glass striae pixel buffer', () => {
    const p1 = generateStriaePixels(64, 7);
    const p2 = generateStriaePixels(64, 7);
    const p3 = generateStriaePixels(64, 13);

    expect(p1).toHaveLength(64 * 64 * 4);
    expect(p1).toEqual(p2);
    expect(p1).not.toEqual(p3);
  });

  it('shifts lightness cleanly without exceeding bounds', () => {
    expect(shiftLightness('#2448a8', 14)).toMatch(/^#[0-9a-f]{6}$/);
    expect(shiftLightness('#f2e0a8', 28, 0.92)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
