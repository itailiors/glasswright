import { describe, expect, it } from 'vitest';
import {
  hasSelfIntersection,
  intersectPolygonWithLine,
  maxUnitSquareChord,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
  signedPolygonArea,
  sweepSpan,
  validatePane,
} from '../../src/engine/geometry';
import type { Point } from '../../src/types';

const SQUARE: Point[] = [
  { x: 0.2, y: 0.2 },
  { x: 0.6, y: 0.2 },
  { x: 0.6, y: 0.6 },
  { x: 0.2, y: 0.6 },
];

const U_SHAPE: Point[] = [
  { x: 0.1, y: 0.1 },
  { x: 0.8, y: 0.1 },
  { x: 0.8, y: 0.3 },
  { x: 0.3, y: 0.3 },
  { x: 0.3, y: 0.6 },
  { x: 0.8, y: 0.6 },
  { x: 0.8, y: 0.8 },
  { x: 0.1, y: 0.8 },
];

describe('geometry: area and centroid', () => {
  it('computes signed and unsigned area regardless of winding', () => {
    expect(signedPolygonArea(SQUARE)).toBeCloseTo(0.16, 10);
    expect(polygonArea(SQUARE)).toBeCloseTo(0.16, 10);
    expect(signedPolygonArea([...SQUARE].reverse())).toBeCloseTo(-0.16, 10);
    expect(polygonArea([...SQUARE].reverse())).toBeCloseTo(0.16, 10);

    const tri: Point[] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 0, y: 0.4 },
    ];
    expect(polygonArea(tri)).toBeCloseTo(0.1, 10);

    // Concave U-shape: outer 0.7x0.7 = 0.49 minus notch 0.5x0.3 = 0.15 -> 0.34
    expect(polygonArea(U_SHAPE)).toBeCloseTo(0.34, 10);
    expect(polygonArea([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toBe(0);
  });

  it('computes area-weighted centroid for convex and concave polygons', () => {
    const cSq = polygonCentroid(SQUARE);
    expect(cSq.x).toBeCloseTo(0.4, 10);
    expect(cSq.y).toBeCloseTo(0.4, 10);

    // L-shape: union of [0,1]x[0,0.5] (area 0.5, c=(0.5, 0.25)) and [0,0.5]x[0.5,1] (area 0.25, c=(0.25, 0.75))
    // Centroid = (5/12, 5/12)
    const lShape: Point[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 0.5 },
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 1 },
      { x: 0, y: 1 },
    ];
    const cL = polygonCentroid(lShape);
    expect(cL.x).toBeCloseTo(5 / 12, 10);
    expect(cL.y).toBeCloseTo(5 / 12, 10);
  });
});

describe('geometry: pointInPolygon', () => {
  it('handles interior, exterior, edges, vertices, and concave notch', () => {
    expect(pointInPolygon({ x: 0.4, y: 0.4 }, SQUARE)).toBe(true);
    expect(pointInPolygon({ x: 0.1, y: 0.4 }, SQUARE)).toBe(false);
    // On edge and vertex
    expect(pointInPolygon({ x: 0.2, y: 0.4 }, SQUARE)).toBe(true);
    expect(pointInPolygon({ x: 0.2, y: 0.2 }, SQUARE)).toBe(true);

    // Concave U-shape: inside top arm, inside bottom arm, inside spine, inside open notch
    expect(pointInPolygon({ x: 0.6, y: 0.2 }, U_SHAPE)).toBe(true);
    expect(pointInPolygon({ x: 0.6, y: 0.7 }, U_SHAPE)).toBe(true);
    expect(pointInPolygon({ x: 0.2, y: 0.45 }, U_SHAPE)).toBe(true);
    expect(pointInPolygon({ x: 0.5, y: 0.45 }, U_SHAPE)).toBe(false);
  });
});

describe('geometry: self-intersection and validatePane', () => {
  it('accepts simple polygons with 3..12 points and area >= 0.0008', () => {
    expect(validatePane(SQUARE)).toBe(true);
    expect(validatePane(U_SHAPE)).toBe(true);

    // Regular 12-gon
    const dodecagon: Point[] = Array.from({ length: 12 }, (_, i) => {
      const a = (i * 2 * Math.PI) / 12;
      return { x: 0.5 + 0.3 * Math.cos(a), y: 0.5 + 0.3 * Math.sin(a) };
    });
    expect(validatePane(dodecagon)).toBe(true);

    // Collinear intermediate vertex on straight edge is valid
    const triWithMid: Point[] = [
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.5, y: 0.8 },
    ];
    expect(hasSelfIntersection(triWithMid)).toBe(false);
    expect(validatePane(triWithMid)).toBe(true);
  });

  it('rejects self-intersecting, degenerate, tiny, out-of-range-count, and non-finite panes', () => {
    // Bowtie self-intersection
    const bowtie: Point[] = [
      { x: 0.1, y: 0.1 },
      { x: 0.8, y: 0.8 },
      { x: 0.8, y: 0.1 },
      { x: 0.1, y: 0.8 },
    ];
    expect(hasSelfIntersection(bowtie)).toBe(true);
    expect(validatePane(bowtie)).toBe(false);

    // Spike fold-back (adjacent edges retrace)
    const spike: Point[] = [
      { x: 0.1, y: 0.1 },
      { x: 0.6, y: 0.1 },
      { x: 0.4, y: 0.1 },
      { x: 0.3, y: 0.5 },
    ];
    expect(hasSelfIntersection(spike)).toBe(true);
    expect(validatePane(spike)).toBe(false);

    // Coincident adjacent vertex
    expect(
      validatePane([
        { x: 0.1, y: 0.1 },
        { x: 0.1, y: 0.1 },
        { x: 0.5, y: 0.1 },
        { x: 0.5, y: 0.5 },
      ]),
    ).toBe(false);

    // Too few / too many points
    expect(validatePane([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toBe(false);
    const tridecagon: Point[] = Array.from({ length: 13 }, (_, i) => {
      const a = (i * 2 * Math.PI) / 13;
      return { x: 0.5 + 0.3 * Math.cos(a), y: 0.5 + 0.3 * Math.sin(a) };
    });
    expect(validatePane(tridecagon)).toBe(false);

    // Area below 0.0008 (0.02 * 0.02 * 0.5 = 0.0002)
    expect(
      validatePane([
        { x: 0.1, y: 0.1 },
        { x: 0.12, y: 0.1 },
        { x: 0.1, y: 0.12 },
      ]),
    ).toBe(false);

    // Non-finite coordinate
    expect(
      validatePane([
        { x: 0.1, y: 0.1 },
        { x: Number.NaN, y: 0.2 },
        { x: 0.4, y: 0.4 },
      ]),
    ).toBe(false);
  });
});

describe('geometry: intersectPolygonWithLine', () => {
  it('returns 1 chord interval for convex square', () => {
    const intervals = intersectPolygonWithLine(SQUARE, { x: 1, y: 0 }, 0.4);
    expect(intervals).toHaveLength(1);
    expect(intervals[0][0]).toBeCloseTo(0.2, 9);
    expect(intervals[0][1]).toBeCloseTo(0.6, 9);
  });

  it('returns 2 sorted chord intervals across concave U-shape arms and 1 across spine', () => {
    // At x = 0.5, U_SHAPE has arms y in [0.1, 0.3] and [0.6, 0.8]
    const arms = intersectPolygonWithLine(U_SHAPE, { x: 1, y: 0 }, 0.5);
    expect(arms).toHaveLength(2);
    expect(arms[0][0]).toBeCloseTo(0.1, 9);
    expect(arms[0][1]).toBeCloseTo(0.3, 9);
    expect(arms[1][0]).toBeCloseTo(0.6, 9);
    expect(arms[1][1]).toBeCloseTo(0.8, 9);

    // At x = 0.2, U_SHAPE spine spans [0.1, 0.8]
    const spine = intersectPolygonWithLine(U_SHAPE, { x: 1, y: 0 }, 0.2);
    expect(spine).toHaveLength(1);
    expect(spine[0][0]).toBeCloseTo(0.1, 9);
    expect(spine[0][1]).toBeCloseTo(0.8, 9);
  });

  it('handles vertices exactly on the line (diamond center, grazing tip, reflex vertex)', () => {
    const diamond: Point[] = [
      { x: 0.5, y: 0.2 },
      { x: 0.8, y: 0.5 },
      { x: 0.5, y: 0.8 },
      { x: 0.2, y: 0.5 },
    ];
    // Vertical line x = 0.5 hits top and bottom vertices directly
    const mid = intersectPolygonWithLine(diamond, { x: 1, y: 0 }, 0.5);
    expect(mid).toHaveLength(1);
    expect(mid[0][0]).toBeCloseTo(0.2, 9);
    expect(mid[0][1]).toBeCloseTo(0.8, 9);

    // Grazing tip at x = 0.2 has zero chord length -> no non-degenerate chord
    expect(intersectPolygonWithLine(diamond, { x: 1, y: 0 }, 0.2)).toEqual([]);

    // Line through reflex vertices at x = 0.3 of U_SHAPE transitions from 1 chord to 2 chords
    const atReflex = intersectPolygonWithLine(U_SHAPE, { x: 1, y: 0 }, 0.3);
    expect(atReflex).toHaveLength(1);
    expect(atReflex[0][0]).toBeCloseTo(0.1, 9);
    expect(atReflex[0][1]).toBeCloseTo(0.8, 9);
  });

  it('handles edges parallel to and lying on the line', () => {
    // Line x = 0.2 lies right on left edge of SQUARE -> still 1 interior-boundary interval [0.2, 0.6]
    const onLeftEdge = intersectPolygonWithLine(SQUARE, { x: 1, y: 0 }, 0.2);
    expect(onLeftEdge).toHaveLength(1);
    expect(onLeftEdge[0][0]).toBeCloseTo(0.2, 9);
    expect(onLeftEdge[0][1]).toBeCloseTo(0.6, 9);

    // Line y = 0.3 passes through inner edge (0.8,0.3)->(0.3,0.3) and spine of U_SHAPE
    // With d = (0, 1), perp = (-1, 0), so u = -x -> [-0.8, -0.1]
    const alongNotchWall = intersectPolygonWithLine(U_SHAPE, { x: 0, y: 1 }, 0.3);
    expect(alongNotchWall).toHaveLength(1);
    expect(alongNotchWall[0][0]).toBeCloseTo(-0.8, 9);
    expect(alongNotchWall[0][1]).toBeCloseTo(-0.1, 9);
  });
});

describe('geometry: sweepSpan', () => {
  it('computes exact projected span at 0, pi/4, pi/2, and pi', () => {
    const s0 = sweepSpan(0);
    expect(s0.sMin).toBeCloseTo(0, 10);
    expect(s0.sMax).toBeCloseTo(1, 10);
    expect(maxUnitSquareChord(0)).toBeCloseTo(1, 10);

    const s45 = sweepSpan(Math.PI / 4);
    expect(s45.sMin).toBeCloseTo(0, 10);
    expect(s45.sMax).toBeCloseTo(Math.SQRT2, 10);
    expect(s45.span).toBeCloseTo(Math.SQRT2, 10);
    expect(maxUnitSquareChord(Math.PI / 4)).toBeCloseTo(Math.SQRT2, 10);

    const s90 = sweepSpan(Math.PI / 2);
    expect(s90.sMin).toBeCloseTo(0, 10);
    expect(s90.sMax).toBeCloseTo(1, 10);

    const s180 = sweepSpan(Math.PI);
    expect(s180.sMin).toBeCloseTo(-1, 10);
    expect(s180.sMax).toBeCloseTo(0, 10);
    expect(s180.span).toBeCloseTo(1, 10);
  });
});
