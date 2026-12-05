import {
  intersectPolygonWithLine,
  pointInPolygon,
  polygonCentroid,
  signedPolygonArea,
} from '../engine/geometry';
import type { Pane, Point } from '../types';
import type { WindowLayout } from './layout';
import { getStriaePattern } from './noise';
import { prngFromId, prngInt, prngRange } from './prng';

export const EDGE_JITTER_MAX = 0.0012;

export type JitteredEdge = {
  a: Point;
  ctrl: Point;
  b: Point;
};

export type PaneBubble = {
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
};

export type PaneGeometry = {
  edges: JitteredEdge[];
  cwEdges: JitteredEdge[];
  bubbles: PaneBubble[];
  centroid: Point;
};

type Rgb = { r: number; g: number; b: number };
type Hsl = { h: number; s: number; l: number };

const hexRgbCache = new Map<string, Rgb>();
const shiftHexCache = new Map<string, string>();
const rgbaCache = new Map<string, string>();

function parseHex(hex: string): Rgb {
  const cached = hexRgbCache.get(hex);
  if (cached) return cached;

  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  let r = 200;
  let g = 200;
  let b = 220;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  }
  if (!Number.isFinite(r)) r = 200;
  if (!Number.isFinite(g)) g = 200;
  if (!Number.isFinite(b)) b = 220;

  const rgb = { r, g, b };
  hexRgbCache.set(hex, rgb);
  return rgb;
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;

  if (max === min) {
    return { h: 0, s: 0, l };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  return { h: h / 6, s, l };
}

function hueToRgb(p: number, q: number, t: number): number {
  let tn = t;
  if (tn < 0) tn += 1;
  if (tn > 1) tn -= 1;
  if (tn < 1 / 6) return p + (q - p) * 6 * tn;
  if (tn < 1 / 2) return q;
  if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
  return p;
}

function hslToHex(h: number, s: number, l: number): string {
  let r: number;
  let g: number;
  let b: number;
  if (s === 0) {
    r = g = b = l;
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hueToRgb(p, q, h + 1 / 3);
    g = hueToRgb(p, q, h);
    b = hueToRgb(p, q, h - 1 / 3);
  }
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Shifts a hex colour's HSL lightness by `deltaPercent` (clamped inside `[0.04, maxLightness]`). */
export function shiftLightness(hex: string, deltaPercent: number, maxLightness = 0.96): string {
  const key = `${hex}:${deltaPercent}:${maxLightness}`;
  const cached = shiftHexCache.get(key);
  if (cached) return cached;

  const { r, g, b } = parseHex(hex);
  const hsl = rgbToHsl(r, g, b);
  const nextL = Math.max(0.04, Math.min(maxLightness, hsl.l + deltaPercent / 100));
  const out = hslToHex(hsl.h, hsl.s, nextL);
  shiftHexCache.set(key, out);
  return out;
}

/** Formats `hex` with an explicit alpha channel `0..1`. */
export function hexToRgba(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  const key = `${hex}:${a.toFixed(3)}`;
  const cached = rgbaCache.get(key);
  if (cached) return cached;

  const { r, g, b } = parseHex(hex);
  const out = `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  rgbaCache.set(key, out);
  return out;
}

/**
 * Perturbs each edge midpoint along its perpendicular normal using a deterministic
 * PRNG hashed from `paneId`, bounded by `EDGE_JITTER_MAX` (`0.0012` unit).
 */
export function computeJitteredEdges(paneId: string, points: readonly Point[]): JitteredEdge[] {
  const n = points.length;
  if (n < 3) return [];

  const rng = prngFromId(`${paneId}:jitter`);
  const edges: JitteredEdge[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;

    const rawOffset = (rng() * 2 - 1) * EDGE_JITTER_MAX;
    if (len <= 1e-7) {
      edges[i] = { a, ctrl: { x: mx, y: my }, b };
      continue;
    }

    const maxSafe = Math.min(EDGE_JITTER_MAX, len * 0.15);
    const offset = Math.max(-maxSafe, Math.min(maxSafe, rawOffset));
    const nx = -dy / len;
    const ny = dx / len;
    edges[i] = {
      a,
      ctrl: { x: mx + nx * offset, y: my + ny * offset },
      b,
    };
  }

  return edges;
}

function reverseEdges(edges: readonly JitteredEdge[]): JitteredEdge[] {
  const n = edges.length;
  const out: JitteredEdge[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const e = edges[n - 1 - i];
    out[i] = { a: e.b, ctrl: e.ctrl, b: e.a };
  }
  return out;
}

function findInteriorPointsScan(points: readonly Point[], count: number, rng: () => number): Point[] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const candidates: Point[] = [];
  const steps = 11;
  for (let k = 1; k < steps; k++) {
    const frac = k / steps;
    const sy = minY + (maxY - minY) * frac;
    const horiz = intersectPolygonWithLine(points, { x: 0, y: 1 }, sy);
    for (let h = 0; h < horiz.length; h++) {
      const [u0, u1] = horiz[h];
      // For d=(0,1), perp=(-1,0), so x = -u.
      const pt = { x: -0.5 * (u0 + u1), y: sy };
      if (pointInPolygon(pt, points)) candidates.push(pt);
    }

    const sx = minX + (maxX - minX) * frac;
    const vert = intersectPolygonWithLine(points, { x: 1, y: 0 }, sx);
    for (let v = 0; v < vert.length; v++) {
      const [u0, u1] = vert[v];
      // For d=(1,0), perp=(0,1), so y = u.
      const pt = { x: sx, y: 0.5 * (u0 + u1) };
      if (pointInPolygon(pt, points)) candidates.push(pt);
    }
  }

  if (candidates.length === 0) {
    const c = polygonCentroid(points);
    if (pointInPolygon(c, points)) candidates.push(c);
  }

  const picked: Point[] = [];
  if (candidates.length > 0) {
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(rng() * candidates.length);
      picked.push(candidates[idx]);
    }
  }
  return picked;
}

/**
 * Generates 2..5 deterministic air-bubble highlights strictly inside `points`.
 */
export function computePaneBubbles(paneId: string, points: readonly Point[]): PaneBubble[] {
  if (points.length < 3) return [];

  const rng = prngFromId(`${paneId}:bubbles`);
  const count = prngInt(rng, 2, 5);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  const bubbles: PaneBubble[] = [];
  for (let b = 0; b < count; b++) {
    let pt: Point | null = null;
    for (let attempt = 0; attempt < 64; attempt++) {
      const candidate = {
        x: prngRange(rng, minX, maxX),
        y: prngRange(rng, minY, maxY),
      };
      if (pointInPolygon(candidate, points)) {
        pt = candidate;
        break;
      }
    }

    if (!pt) {
      const fallback = findInteriorPointsScan(points, 1, rng);
      if (fallback.length > 0) {
        pt = fallback[0];
      }
    }

    if (!pt) continue;
    const rx = prngRange(rng, 0.0016, 0.004);
    const ry = rx * prngRange(rng, 0.55, 1.0);
    const rotation = prngRange(rng, 0, Math.PI);
    bubbles.push({ x: pt.x, y: pt.y, rx, ry, rotation });
  }

  return bubbles;
}

type CachedPaneGeom = {
  id: string;
  points: Point[];
  geom: PaneGeometry;
};

const paneGeomCache = new WeakMap<readonly Point[], CachedPaneGeom>();

function pointsEqual(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].x !== b[i].x || a[i].y !== b[i].y) return false;
  }
  return true;
}

/** Returns cached jittered edges, interior bubbles, and centroid for `pane`. */
export function getPaneGeometry(pane: Pane): PaneGeometry {
  const cached = paneGeomCache.get(pane.points);
  if (cached && cached.id === pane.id && pointsEqual(cached.points, pane.points)) {
    return cached.geom;
  }

  const edges = computeJitteredEdges(pane.id, pane.points);
  const area = signedPolygonArea(pane.points);
  const cwEdges = area < 0 ? reverseEdges(edges) : edges;
  const bubbles = computePaneBubbles(pane.id, pane.points);
  const centroid = polygonCentroid(pane.points);
  const geom: PaneGeometry = { edges, cwEdges, bubbles, centroid };

  paneGeomCache.set(pane.points, {
    id: pane.id,
    points: pane.points.map((p) => ({ x: p.x, y: p.y })),
    geom,
  });

  return geom;
}

/** Appends a closed pane subpath with quadratic jittered edges to the current path. */
export function appendPanePath(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  edges: readonly JitteredEdge[],
): void {
  if (edges.length === 0) return;
  const { x, y, size } = layout;
  const first = edges[0].a;
  ctx.moveTo(x + first.x * size, y + first.y * size);
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    ctx.quadraticCurveTo(x + e.ctrl.x * size, y + e.ctrl.y * size, x + e.b.x * size, y + e.b.y * size);
  }
  ctx.closePath();
}

/** Begins a fresh path for a pane's jittered polygon. */
export function tracePanePath(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  edges: readonly JitteredEdge[],
): void {
  ctx.beginPath();
  appendPanePath(ctx, layout, edges);
}

type GlassGradCache = {
  x: number;
  y: number;
  size: number;
  grads: Map<string, CanvasGradient>;
};

const glassGradCacheByCtx = new WeakMap<CanvasRenderingContext2D, GlassGradCache>();

function getGlassGradient(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  colorHex: string,
): CanvasGradient {
  let cache = glassGradCacheByCtx.get(ctx);
  if (!cache || cache.x !== layout.x || cache.y !== layout.y || cache.size !== layout.size) {
    cache = { x: layout.x, y: layout.y, size: layout.size, grads: new Map() };
    glassGradCacheByCtx.set(ctx, cache);
  }

  const existing = cache.grads.get(colorHex);
  if (existing) return existing;

  // 35° diagonal from top-left toward bottom-right across the aperture.
  const rad = (35 * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = layout.x + layout.size * 0.5;
  const cy = layout.y + layout.size * 0.5;
  const halfDiag = layout.size * 0.62;

  const grad = ctx.createLinearGradient(
    cx - cos * halfDiag,
    cy - sin * halfDiag,
    cx + cos * halfDiag,
    cy + sin * halfDiag,
  );
  grad.addColorStop(0, shiftLightness(colorHex, 14));
  grad.addColorStop(0.5, colorHex);
  grad.addColorStop(1, shiftLightness(colorHex, -18));

  cache.grads.set(colorHex, grad);
  return grad;
}

/**
 * Layer 2 for a single pane:
 * - Translucent body under-layer (alpha 0.30, source-over)
 * - Backlit 35° top fill (alpha 0.78, screen)
 * - Clipped inner-edge shadow stroke + 2-5 tiny air-bubble highlights
 */
export function drawPaneGlass(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  geom: PaneGeometry,
  colorHex: string,
): void {
  if (geom.edges.length < 3) return;

  // 2a. Translucent body under-layer
  tracePanePath(ctx, layout, geom.edges);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = colorHex;
  ctx.fill();

  // 2b. Backlit top fill with 35° gradient and screen overlap
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.78;
  ctx.fillStyle = getGlassGradient(ctx, layout, colorHex);
  ctx.fill();

  // 2c. Clipped inner-edge kiln shadow + air-seed bubbles
  ctx.save();
  tracePanePath(ctx, layout, geom.edges);
  ctx.clip();

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.lineWidth = Math.max(2, 14 * layout.unitScale);
  ctx.lineJoin = 'round';
  ctx.stroke();

  if (geom.bubbles.length > 0) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    const { x, y, size } = layout;
    const hasEllipse = typeof ctx.ellipse === 'function';
    for (let i = 0; i < geom.bubbles.length; i++) {
      const b = geom.bubbles[i];
      const bx = x + b.x * size;
      const by = y + b.y * size;
      const rx = Math.max(0.8, b.rx * size);
      const ry = Math.max(0.6, b.ry * size);
      ctx.beginPath();
      if (hasEllipse) {
        ctx.ellipse(bx, by, rx, ry, b.rotation, 0, Math.PI * 2);
      } else {
        ctx.arc(bx, by, rx, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Layer 3: Antique rolled-glass striae applied once over the union of all panes.
 */
export function drawStriaeOverlay(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  geoms: readonly PaneGeometry[],
): void {
  if (geoms.length === 0 || layout.size <= 0) return;

  const pattern = getStriaePattern(ctx);
  if (!pattern) return;

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < geoms.length; i++) {
    appendPanePath(ctx, layout, geoms[i].cwEdges);
  }
  ctx.clip('nonzero');

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = pattern;
  ctx.fillRect(layout.x, layout.y, layout.size, layout.size);
  ctx.restore();
}
