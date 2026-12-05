import type { Point } from '../types';

export const EPS = 1e-9;
export const MIN_PANE_POINTS = 3;
export const MAX_PANE_POINTS = 12;
export const MIN_PANE_AREA = 0.0008;

/** Sorted `[uStart, uEnd]` chord interval along unit perpendicular `(-d.y, d.x)`. */
export type ChordInterval = [number, number];

export type SweepSpan = {
  sMin: number;
  sMax: number;
  span: number;
  dir: Point;
  perp: Point;
};

/** Signed shoelace area of a polygon (0 if fewer than 3 vertices). */
export function signedPolygonArea(points: readonly Point[]): number {
  const n = points.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const q = points[(i + 1) % n];
    sum += p.x * q.y - q.x * p.y;
  }
  return 0.5 * sum;
}

/** Unsigned area of a polygon. */
export function polygonArea(points: readonly Point[]): number {
  return Math.abs(signedPolygonArea(points));
}

/** Area-weighted centroid of a simple polygon; falls back to vertex average if degenerate. */
export function polygonCentroid(points: readonly Point[]): Point {
  const n = points.length;
  if (n === 0) return { x: 0, y: 0 };

  let a2 = 0;
  let cxSum = 0;
  let cySum = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const q = points[(i + 1) % n];
    const cross = p.x * q.y - q.x * p.y;
    a2 += cross;
    cxSum += (p.x + q.x) * cross;
    cySum += (p.y + q.y) * cross;
  }

  if (Math.abs(a2) <= 1e-12) {
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i++) {
      sx += points[i].x;
      sy += points[i].y;
    }
    return { x: sx / n, y: sy / n };
  }

  return {
    x: cxSum / (3 * a2),
    y: cySum / (3 * a2),
  };
}

/** Returns true if point `p` lies on closed segment `[a, b]` within tolerance. */
export function isPointOnSegment(p: Point, a: Point, b: Point, eps = EPS): boolean {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const lenSq = abx * abx + aby * aby;

  if (lenSq <= eps * eps) {
    return apx * apx + apy * apy <= eps * eps;
  }

  const cross = abx * apy - aby * apx;
  if (cross * cross > eps * eps * lenSq) {
    return false;
  }

  const dot = apx * abx + apy * aby;
  const tol = eps * Math.sqrt(lenSq);
  return dot >= -tol && dot <= lenSq + tol;
}

/** Returns true if `point` is inside or on the boundary of `polygon`. */
export function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  const n = polygon.length;
  if (n < 3) return false;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    if (isPointOnSegment(point, polygon[j], polygon[i])) {
      return true;
    }
  }

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects =
      (yi > point.y) !== (yj > point.y) &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function orient(p: Point, q: Point, r: Point): number {
  return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);

  if (((o1 > EPS && o2 < -EPS) || (o1 < -EPS && o2 > EPS)) &&
      ((o3 > EPS && o4 < -EPS) || (o3 < -EPS && o4 > EPS))) {
    return true;
  }

  return (
    isPointOnSegment(c, a, b) ||
    isPointOnSegment(d, a, b) ||
    isPointOnSegment(a, c, d) ||
    isPointOnSegment(b, c, d)
  );
}

/** Returns true if polygon has zero-length edges, 180-degree fold-backs, or non-adjacent edge intersections. */
export function hasSelfIntersection(points: readonly Point[]): boolean {
  const n = points.length;
  if (n < 3) return false;

  // Reject coincident adjacent vertices (zero-length edges).
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    if (Math.hypot(b.x - a.x, b.y - a.y) <= EPS) {
      return true;
    }
  }

  // Reject 180-degree spike fold-backs where adjacent edges overlap along the same ray.
  // Collinear straight-through vertices have dot < 0 and remain valid.
  for (let i = 0; i < n; i++) {
    const prev = points[(i + n - 1) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const v1x = prev.x - curr.x;
    const v1y = prev.y - curr.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    const cross = Math.abs(v1x * v2y - v1y * v2x);
    const dot = v1x * v2x + v1y * v2y;
    if (cross <= EPS * len1 * len2 && dot > 0) {
      return true;
    }
  }

  // Check all non-adjacent edge pairs.
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j];
      const d = points[(j + 1) % n];
      if (segmentsIntersect(a, b, c, d)) {
        return true;
      }
    }
  }

  return false;
}

/** Validates pane point count (3..12), finite coordinates, simplicity, and minimum area (>= 0.0008). */
export function validatePane(points: readonly Point[]): boolean {
  if (!Array.isArray(points)) return false;
  if (points.length < MIN_PANE_POINTS || points.length > MAX_PANE_POINTS) {
    return false;
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return false;
    }
  }
  if (hasSelfIntersection(points)) {
    return false;
  }
  return polygonArea(points) >= MIN_PANE_AREA;
}

/** Computes exact projected sweep span of the unit square `[0,1]^2` along direction `angle`. */
export function sweepSpan(angle: number): SweepSpan {
  const dir: Point = { x: Math.cos(angle), y: Math.sin(angle) };
  const perp: Point = { x: -dir.y, y: dir.x };
  const s00 = 0;
  const s10 = dir.x;
  const s01 = dir.y;
  const s11 = dir.x + dir.y;
  const sMin = Math.min(s00, s10, s01, s11);
  const sMax = Math.max(s00, s10, s01, s11);
  return {
    sMin,
    sMax,
    span: sMax - sMin,
    dir,
    perp,
  };
}

/** Longest possible chord inside `[0,1]^2` perpendicular to `d = (cos angle, sin angle)`. */
export function maxUnitSquareChord(angle: number): number {
  const c = Math.abs(Math.cos(angle));
  const s = Math.abs(Math.sin(angle));
  return 1 / Math.max(c, s);
}

/**
 * Intersects a polygon with the infinite line `{ p : dot(p, d) = s }`,
 * returning sorted non-degenerate chord intervals `[uStart, uEnd]` along `perp = (-d.y, d.x)`.
 */
export function intersectPolygonWithLine(
  points: readonly Point[],
  d: Point,
  s: number,
): ChordInterval[] {
  const n = points.length;
  if (n < 3) return [];

  const dLen = Math.hypot(d.x, d.y);
  if (dLen <= EPS) return [];

  const dx = d.x / dLen;
  const dy = d.y / dLen;
  const ux = -dy;
  const uy = dx;

  const sv = new Array<number>(n);
  const uv = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const p = points[i];
    sv[i] = p.x * dx + p.y * dy;
    uv[i] = p.x * ux + p.y * uy;
  }

  const criticalU: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const di = sv[i] - s;
    const dj = sv[j] - s;
    const onI = Math.abs(di) <= EPS;
    const onJ = Math.abs(dj) <= EPS;

    if (onI && onJ) {
      criticalU.push(uv[i], uv[j]);
    } else if (onI) {
      criticalU.push(uv[i]);
    } else if (onJ) {
      criticalU.push(uv[j]);
    } else if ((di < 0 && dj > 0) || (di > 0 && dj < 0)) {
      const t = (s - sv[i]) / (sv[j] - sv[i]);
      criticalU.push(uv[i] + t * (uv[j] - uv[i]));
    }
  }

  if (criticalU.length < 2) return [];

  criticalU.sort((a, b) => a - b);
  const uniqueU: number[] = [criticalU[0]];
  for (let i = 1; i < criticalU.length; i++) {
    if (criticalU[i] - uniqueU[uniqueU.length - 1] > EPS) {
      uniqueU.push(criticalU[i]);
    }
  }

  if (uniqueU.length < 2) return [];

  const intervals: ChordInterval[] = [];
  for (let k = 0; k < uniqueU.length - 1; k++) {
    const u0 = uniqueU[k];
    const u1 = uniqueU[k + 1];
    if (u1 - u0 <= EPS) continue;

    const uMid = 0.5 * (u0 + u1);
    const pMid: Point = {
      x: s * dx + uMid * ux,
      y: s * dy + uMid * uy,
    };

    if (pointInPolygon(pMid, points)) {
      const last = intervals[intervals.length - 1];
      if (last && Math.abs(last[1] - u0) <= EPS) {
        last[1] = u1;
      } else {
        intervals.push([u0, u1]);
      }
    }
  }

  return intervals;
}
