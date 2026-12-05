import {
  EPS,
  MAX_PANE_POINTS,
  computeNotes,
  hasSelfIntersection,
  pointInPolygon,
  polygonArea,
  wrapPhase,
} from '../engine';
import { periodFor } from '../groove';
import type { ComputeNotes, GlassWindow, NoteEvent, Pane, Point, RayHit } from '../types';

/** Must match src/render/layout.ts: margin 0.035 + bezel 0.03 per side on a square canvas. */
export const STAGE_BEZEL_FRACTION = 0.065;
export const STAGE_APERTURE_FRACTION = 0.87;

export const FREEHAND_TRAVEL_THRESHOLD_PX = 48;
export const FREEHAND_EPSILON = 0.022;
export const MIN_TAP_VERTEX_SPACING = 0.035;
export const CLOSE_VERTEX_RADIUS_PX = 24;
export const VERTEX_HIT_RADIUS_PX = 22; // 44x44px hit target
export const TOUCH_VERTEX_OFFSET_PX = 28;

export const SNAP_VERTEX_PX = 18;
export const SNAP_EDGE_PX = 12;
export const SNAP_GUIDE_PX = 10;

export const KEYBOARD_MOVE_STEP = 0.02;
export const KEYBOARD_MOVE_STEP_SHIFT = 0.08;

/** Maps square canvas pixel coordinates `(px, py)` into unit-square coordinates `[0, 1]^2`. */
export function stagePixelToUnit(px: number, py: number, side: number): Point {
  if (!Number.isFinite(side) || side <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: (px / side - STAGE_BEZEL_FRACTION) / STAGE_APERTURE_FRACTION,
    y: (py / side - STAGE_BEZEL_FRACTION) / STAGE_APERTURE_FRACTION,
  };
}

/** Maps unit-square coordinates `p` into square canvas pixel coordinates. */
export function stageUnitToPixel(p: Point, side: number): Point {
  if (!Number.isFinite(side) || side <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: (STAGE_BEZEL_FRACTION + p.x * STAGE_APERTURE_FRACTION) * side,
    y: (STAGE_BEZEL_FRACTION + p.y * STAGE_APERTURE_FRACTION) * side,
  };
}

/** Converts a pixel distance to unit-square delta. */
export function pxToUnitDelta(px: number, side: number): number {
  if (!Number.isFinite(side) || side <= 0) return 0;
  return px / (side * STAGE_APERTURE_FRACTION);
}

/** Converts a unit-square delta to canvas pixels. */
export function unitToPxDelta(unit: number, side: number): number {
  if (!Number.isFinite(side) || side <= 0) return 0;
  return unit * side * STAGE_APERTURE_FRACTION;
}

export function clampUnit(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

export function clampPoint(p: Point): Point {
  return { x: clampUnit(p.x), y: clampUnit(p.y) };
}

/** Translates a polygon by `(dx, dy)` clamped so every vertex stays inside `[0, 1]^2` without squashing shape. */
export function translatePolygonClamped(
  points: readonly Point[],
  dx: number,
  dy: number,
): Point[] {
  if (points.length === 0) return [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const clampedDx = Math.min(1 - maxX, Math.max(-minX, dx));
  const clampedDy = Math.min(1 - maxY, Math.max(-minY, dy));
  return points.map((p) => ({
    x: clampUnit(p.x + clampedDx),
    y: clampUnit(p.y + clampedDy),
  }));
}

function perpendicularDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPS * EPS) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const cross = Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx);
  return cross / Math.sqrt(lenSq);
}

/** Standard Ramer-Douglas-Peucker polyline simplification. */
export function douglasPeucker(points: readonly Point[], epsilon: number): Point[] {
  const n = points.length;
  if (n <= 2) return points.map((p) => ({ x: p.x, y: p.y }));

  let maxDist = -1;
  let index = 0;
  const start = points[0];
  const end = points[n - 1];

  for (let i = 1; i < n - 1; i++) {
    const d = perpendicularDistance(points[i], start, end);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilon) {
    const left = douglasPeucker(points.slice(0, index + 1), epsilon);
    const right = douglasPeucker(points.slice(index), epsilon);
    return left.slice(0, -1).concat(right);
  }

  return [{ x: start.x, y: start.y }, { x: end.x, y: end.y }];
}

function cross2(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Andrew's monotone chain convex hull returning CCW simple polygon vertices. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = points
    .map((p) => ({ x: p.x, y: p.y }))
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  // Deduplicate exact/near-identical sorted points
  const unique: Point[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const prev = unique[unique.length - 1];
    if (!prev || Math.hypot(sorted[i].x - prev.x, sorted[i].y - prev.y) > 1e-6) {
      unique.push(sorted[i]);
    }
  }

  if (unique.length <= 2) return unique;

  const lower: Point[] = [];
  for (let i = 0; i < unique.length; i++) {
    const p = unique[i];
    while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], p) <= EPS) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point[] = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i];
    while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], p) <= EPS) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function pruneClosePoints(points: readonly Point[], minDist: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (out.length === 0 || Math.hypot(p.x - out[out.length - 1].x, p.y - out[out.length - 1].y) >= minDist) {
      out.push({ x: p.x, y: p.y });
    }
  }
  if (
    out.length > 2 &&
    Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) < minDist
  ) {
    out.pop();
  }
  return out;
}

function reduceToMaxPoints(points: readonly Point[], maxPoints: number): Point[] {
  const pts = points.map((p) => ({ x: p.x, y: p.y }));
  while (pts.length > maxPoints && pts.length > 3) {
    let minArea = Infinity;
    let removeIdx = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i + n - 1) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const triArea = Math.abs(cross2(prev, curr, next)) * 0.5;
      if (triArea < minArea) {
        minArea = triArea;
        removeIdx = i;
      }
    }
    pts.splice(removeIdx, 1);
  }
  return pts;
}

function simplifyClosedLoop(pts: readonly Point[], epsilon: number): Point[] {
  if (pts.length <= 3) return pts.map((p) => ({ x: p.x, y: p.y }));
  // Split at vertex farthest from pts[0] so closed strokes don't collapse to 2 points.
  let farthestIdx = 1;
  let maxDist = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > maxDist) {
      maxDist = d;
      farthestIdx = i;
    }
  }

  const firstHalf = douglasPeucker(pts.slice(0, farthestIdx + 1), epsilon);
  const secondHalf = douglasPeucker(pts.slice(farthestIdx).concat([pts[0]]), epsilon);
  const combined = firstHalf.slice(0, -1).concat(secondHalf.slice(0, -1));
  return pruneClosePoints(combined, 0.015);
}

/**
 * Simplifies a freehand pointer stroke into 3..12 simple polygon vertices within `[0, 1]^2`.
 * Self-intersecting simplified polygons are repaired to their convex hull.
 */
export function simplifyFreehandStroke(
  rawPoints: readonly Point[],
  epsilon = FREEHAND_EPSILON,
): Point[] {
  const cleaned = pruneClosePoints(rawPoints, 0.005);
  if (cleaned.length < 3) return [];

  let eps = epsilon;
  let simplified = simplifyClosedLoop(cleaned, eps);

  for (let attempt = 0; attempt < 12 && simplified.length > MAX_PANE_POINTS; attempt++) {
    eps *= 1.25;
    simplified = simplifyClosedLoop(cleaned, eps);
  }

  if (simplified.length > MAX_PANE_POINTS) {
    simplified = reduceToMaxPoints(simplified, MAX_PANE_POINTS);
  }

  simplified = simplified.map(clampPoint);
  simplified = pruneClosePoints(simplified, 0.012);

  if (simplified.length >= 3 && hasSelfIntersection(simplified)) {
    simplified = convexHull(simplified);
    if (simplified.length > MAX_PANE_POINTS) {
      simplified = reduceToMaxPoints(simplified, MAX_PANE_POINTS);
    }
  }

  return simplified;
}

export type SnapKind = 'vertex' | 'edge' | 'border' | 'midline';

export type SnapResult = {
  point: Point;
  snapped: boolean;
  kind: SnapKind | null;
};

export type SnapExclude = {
  paneId?: string;
  vertexIndex?: number;
  extraVertices?: readonly Point[];
};

function closestPointOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPS * EPS) return { x: a.x, y: a.y };
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/**
 * Magnetic snapping with strict priority:
 * 1. Existing vertices (18px)
 * 2. Existing edges (12px)
 * 3. Frame borders 0/1 and midlines 0.5 (10px)
 */
export function snapPoint(
  raw: Point,
  panes: readonly Pane[],
  side: number,
  exclude?: SnapExclude,
): SnapResult {
  const clamped = clampPoint(raw);
  const vertexRadius = pxToUnitDelta(SNAP_VERTEX_PX, side);
  const edgeRadius = pxToUnitDelta(SNAP_EDGE_PX, side);
  const guideRadius = pxToUnitDelta(SNAP_GUIDE_PX, side);

  // 1. Existing vertices (+ optional draft vertices)
  let bestVertex: Point | null = null;
  let bestVertexDist = vertexRadius;

  for (let pIdx = 0; pIdx < panes.length; pIdx++) {
    const pane = panes[pIdx];
    const skipWholePane = exclude?.paneId === pane.id && exclude.vertexIndex === undefined;
    if (skipWholePane) continue;

    for (let vIdx = 0; vIdx < pane.points.length; vIdx++) {
      if (exclude?.paneId === pane.id && exclude.vertexIndex === vIdx) continue;
      const v = pane.points[vIdx];
      const d = Math.hypot(clamped.x - v.x, clamped.y - v.y);
      if (d <= bestVertexDist) {
        bestVertexDist = d;
        bestVertex = v;
      }
    }
  }

  if (exclude?.extraVertices) {
    for (let i = 0; i < exclude.extraVertices.length; i++) {
      const v = exclude.extraVertices[i];
      const d = Math.hypot(clamped.x - v.x, clamped.y - v.y);
      if (d <= bestVertexDist) {
        bestVertexDist = d;
        bestVertex = v;
      }
    }
  }

  if (bestVertex) {
    return { point: clampPoint(bestVertex), snapped: true, kind: 'vertex' };
  }

  // 2. Existing edges
  let bestEdgePoint: Point | null = null;
  let bestEdgeDist = edgeRadius;

  for (let pIdx = 0; pIdx < panes.length; pIdx++) {
    const pane = panes[pIdx];
    const skipWholePane = exclude?.paneId === pane.id && exclude.vertexIndex === undefined;
    if (skipWholePane) continue;

    const n = pane.points.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (
        exclude?.paneId === pane.id &&
        exclude.vertexIndex !== undefined &&
        (i === exclude.vertexIndex || j === exclude.vertexIndex)
      ) {
        continue;
      }
      const proj = closestPointOnSegment(clamped, pane.points[i], pane.points[j]);
      const d = Math.hypot(clamped.x - proj.x, clamped.y - proj.y);
      if (d <= bestEdgeDist) {
        bestEdgeDist = d;
        bestEdgePoint = proj;
      }
    }
  }

  if (bestEdgePoint) {
    return { point: clampPoint(bestEdgePoint), snapped: true, kind: 'edge' };
  }

  // 3. Frame borders (0, 1) and midlines (0.5)
  const guides = [0, 0.5, 1] as const;
  let snapX = clamped.x;
  let snapY = clamped.y;
  let bestDx = guideRadius;
  let bestDy = guideRadius;
  let hitBorder = false;
  let hitMidline = false;

  for (let i = 0; i < guides.length; i++) {
    const g = guides[i];
    const dx = Math.abs(clamped.x - g);
    if (dx <= bestDx) {
      bestDx = dx;
      snapX = g;
      if (g === 0.5) hitMidline = true;
      else hitBorder = true;
    }
    const dy = Math.abs(clamped.y - g);
    if (dy <= bestDy) {
      bestDy = dy;
      snapY = g;
      if (g === 0.5) hitMidline = true;
      else hitBorder = true;
    }
  }

  if (hitBorder || hitMidline) {
    return {
      point: { x: snapX, y: snapY },
      snapped: true,
      kind: hitBorder ? 'border' : 'midline',
    };
  }

  return { point: clamped, snapped: false, kind: null };
}

/** Returns panes containing `point`, ordered smallest-area first (higher z-index breaks ties). */
export function findPanesAtPoint(point: Point, panes: readonly Pane[]): Pane[] {
  const hits: Array<{ pane: Pane; area: number; zIndex: number }> = [];
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i];
    if (pointInPolygon(point, pane.points)) {
      hits.push({ pane, area: polygonArea(pane.points), zIndex: i });
    }
  }
  hits.sort((a, b) => {
    if (Math.abs(a.area - b.area) > 1e-7) return a.area - b.area;
    return b.zIndex - a.zIndex;
  });
  return hits.map((h) => h.pane);
}

/** Selects smallest-area pane under `point`, cycling through overlapping panes on repeated taps. */
export function cycleOverlappingPaneId(
  point: Point,
  panes: readonly Pane[],
  currentSelectedId: string | null,
): string | null {
  const hits = findPanesAtPoint(point, panes);
  if (hits.length === 0) return null;
  if (currentSelectedId) {
    const idx = hits.findIndex((p) => p.id === currentSelectedId);
    if (idx >= 0) {
      return hits[(idx + 1) % hits.length].id;
    }
  }
  return hits[0].id;
}

/** Finds closest vertex index within `hitRadiusPx`, or `-1`. */
export function findVertexHandleAt(
  px: number,
  py: number,
  pane: Pane,
  side: number,
  hitRadiusPx = VERTEX_HIT_RADIUS_PX,
): number {
  let bestIdx = -1;
  let bestDist = hitRadiusPx;
  for (let i = 0; i < pane.points.length; i++) {
    const pt = stageUnitToPixel(pane.points[i], side);
    const d = Math.hypot(px - pt.x, py - pt.y);
    if (d <= bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

const TWO_PI = Math.PI * 2;

export function normalizeAngle(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  const r = ((rad % TWO_PI) + TWO_PI) % TWO_PI;
  return r >= TWO_PI ? 0 : r;
}

export function angleFromStageCenter(px: number, py: number, side: number): number {
  const half = side * 0.5;
  return normalizeAngle(Math.atan2(py - half, px - half));
}

export function angleHandlePosition(angle: number, side: number): Point {
  const half = side * 0.5;
  const radius = side * 0.47;
  return {
    x: half + Math.cos(angle) * radius,
    y: half + Math.sin(angle) * radius,
  };
}

export function keyboardMoveDelta(key: string, shiftKey: boolean): Point | null {
  const step = shiftKey ? KEYBOARD_MOVE_STEP_SHIFT : KEYBOARD_MOVE_STEP;
  switch (key) {
    case 'ArrowLeft':
      return { x: -step, y: 0 };
    case 'ArrowRight':
      return { x: step, y: 0 };
    case 'ArrowUp':
      return { x: 0, y: -step };
    case 'ArrowDown':
      return { x: 0, y: step };
    default:
      return null;
  }
}

export type ShapePreset = 'triangle' | 'square' | 'hexagon';

/** Creates a centered simple polygon preset in unit coordinates for keyboard shape insertion. */
export function createPresetShape(
  preset: ShapePreset,
  center: Point = { x: 0.5, y: 0.5 },
  radius = 0.16,
): Point[] {
  const r = Math.min(0.42, Math.max(0.05, radius));
  const cx = clampUnit(center.x);
  const cy = clampUnit(center.y);
  const count = preset === 'triangle' ? 3 : preset === 'square' ? 4 : 6;
  const startAngle = preset === 'square' ? -Math.PI / 4 : -Math.PI / 2;
  const pts: Point[] = [];
  for (let i = 0; i < count; i++) {
    const a = startAngle + (i * TWO_PI) / count;
    pts.push({
      x: clampUnit(cx + Math.cos(a) * r),
      y: clampUnit(cy + Math.sin(a) * r),
    });
  }
  return pts;
}

export type HitsCache = {
  getNotes(win: GlassWindow): NoteEvent[];
  litAt(win: GlassWindow, t: number): RayHit[];
};

/**
 * Per-window-identity memoised `computeNotes` + `litAt` evaluator so the 60fps render loop
 * avoids recomputing polygon sweep geometry every frame.
 */
export function createHitsCache(computeFn: ComputeNotes = computeNotes): HitsCache {
  const cache = new WeakMap<GlassWindow, NoteEvent[]>();

  const getNotes = (win: GlassWindow): NoteEvent[] => {
    let notes = cache.get(win);
    if (!notes) {
      notes = computeFn(win);
      cache.set(win, notes);
    }
    return notes;
  };

  const litAt = (win: GlassWindow, t: number): RayHit[] => {
    const periodSec = win?.groove ? periodFor(win.groove) : win?.ray?.periodSec;
    if (
      !win ||
      !win.ray ||
      !Number.isFinite(t) ||
      !Number.isFinite(periodSec) ||
      periodSec <= 0
    ) {
      return [];
    }

    const tNorm = wrapPhase(t, periodSec);
    const events = getNotes(win);
    if (events.length === 0) return [];

    const latestByPane = new Map<string, { dt: number; durationSec: number }>();

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.layer !== undefined && ev.layer !== 'chords') continue;
      const dt = wrapPhase(tNorm - ev.timeSec, periodSec);
      const prev = latestByPane.get(ev.paneId);
      if (
        !prev ||
        dt < prev.dt - EPS ||
        (Math.abs(dt - prev.dt) <= EPS && ev.durationSec > prev.durationSec)
      ) {
        latestByPane.set(ev.paneId, { dt, durationSec: ev.durationSec });
      }
    }

    const hits: RayHit[] = [];
    for (const [paneId, { dt, durationSec }] of latestByPane.entries()) {
      if (dt > durationSec * 1.5) continue;
      const intensity = dt === 0 ? 1 : Math.exp((-3.2 * dt) / durationSec);
      if (intensity > 0.01) {
        hits.push({ paneId, intensity });
      }
    }

    hits.sort((a, b) => (a.paneId < b.paneId ? -1 : a.paneId > b.paneId ? 1 : 0));
    return hits;
  };

  return { getNotes, litAt };
}
