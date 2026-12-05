import { colorById, PALETTE } from '../palette';
import type { DrawWindow, GlassWindow } from '../types';
import { drawRayBeam } from './beam';
import { drawBezel, traceRoundedRect } from './bezel';
import {
  drawBezelCaustics,
  drawLitBloom,
  drawSelection,
  resolveHitIntensities,
  type PreparedPane,
} from './bloom';
import { drawPaneGlass, drawStriaeOverlay, getPaneGeometry, type PaneGeometry } from './glass';
import { windowLayout } from './layout';
import { drawPaneLead } from './lead';
import {
  drawBassGlow,
  drawHatSparks,
  drawKickBackdropWash,
  drawKickBezelRim,
  PULSE_LIMITS,
  resolveBandPulse,
} from './pulse';

export { fromUnit, toUnit, windowLayout, type WindowLayout } from './layout';
export { PULSE_LIMITS } from './pulse';

/**
 * Draws the complete Glasswright stained-glass window to a Canvas 2D context.
 * Shared across screen, PNG card export, and video capture.
 */
export const drawWindow: DrawWindow = (ctx, win, opts) => {
  if (!ctx || !win || !opts) return;
  if (!Number.isFinite(opts.width) || !Number.isFinite(opts.height)) return;
  if (opts.width <= 0 || opts.height <= 0) return;

  const layout = windowLayout(opts.width, opts.height);
  const reducedMotion = Boolean(opts.reducedMotion);
  const panes = Array.isArray(win.panes) ? win.panes : [];
  const hits = Array.isArray(opts.hits) ? opts.hits : [];
  const angle = win.ray && Number.isFinite(win.ray.angle) ? win.ray.angle : 0;

  // Layer 1: Backdrop wall, stone bezel, backlit aperture wash + diamond quarry grid
  drawBezel(ctx, layout);

  if (layout.size <= 0) return;

  const pulse = resolveBandPulse(opts.bandPulse, reducedMotion);

  // Layer 1b (band kick): warm gold-white rim light on stone bezel & aperture edge
  if (pulse && pulse.kick > 0) {
    drawKickBezelRim(ctx, layout, pulse.kick);
  }

  const prepared: PreparedPane[] = [];
  const geoms: PaneGeometry[] = [];
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i];
    if (!pane || !Array.isArray(pane.points) || pane.points.length < 3) continue;
    const color = colorById(pane.colorId) ?? PALETTE[0];
    const geom = getPaneGeometry(pane);
    prepared.push({ pane, geom, colorHex: color.hex });
    geoms.push(geom);
  }

  const hitMap = resolveHitIntensities(hits, reducedMotion);

  // Layers 2-6a clipped to the square stone aperture
  ctx.save();
  traceRoundedRect(ctx, layout.x, layout.y, layout.size, layout.size, layout.apertureRadius);
  ctx.clip();

  // Band backdrop washes (between aperture backdrop and glass panes)
  if (pulse && pulse.kick > 0) {
    drawKickBackdropWash(ctx, layout, pulse.kick);
  }
  if (pulse && pulse.bass > 0) {
    drawBassGlow(ctx, layout, pulse.bass, opts.rayPos);
  }

  // Layers 2 & 4: Panes in strict z-order; lead came drawn immediately per pane
  for (let i = 0; i < prepared.length; i++) {
    const { geom, colorHex } = prepared[i];
    drawPaneGlass(ctx, layout, geom, colorHex);
    drawPaneLead(ctx, layout, geom);
  }

  // Layer 3: One shared antique-glass striae pass clipped to the union of panes
  drawStriaeOverlay(ctx, layout, geoms);

  // Layer 5: Sun ray beam (or static thin dashed guide in reducedMotion)
  drawRayBeam(ctx, layout, angle, opts.rayPos, reducedMotion);

  // Layer 6a: Lit-pane bloom & white intersection chord flash
  drawLitBloom(ctx, layout, prepared, hitMap, angle, opts.rayPos, reducedMotion);

  // Layer 6c (band hats): 4-point star glints above panes/bloom, under selection handles
  if (pulse && pulse.hat > PULSE_LIMITS.hatMinThreshold) {
    drawHatSparks(ctx, layout, pulse.hat, opts.rayPos);
  }

  ctx.restore();

  // Layer 6b: Coloured caustic spill onto the outer stone bezel
  drawBezelCaustics(ctx, layout, prepared, hitMap, reducedMotion);

  // Layer 7: Brass selection outline + 12px-equivalent vertex handles
  drawSelection(ctx, layout, prepared, opts.selectedPaneId);
};

/**
 * Renders a static thumbnail of `win` at `size x size` with `hits = []` and `rayPos = 0.5`.
 * Returns `null` when no Canvas 2D surface is available (e.g. headless Node).
 */
export function renderStillPng(
  win: GlassWindow,
  size: number,
): HTMLCanvasElement | OffscreenCanvas | null {
  if (!Number.isFinite(size) || size <= 0) return null;
  const dim = Math.max(1, Math.round(size));

  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const el = document.createElement('canvas');
    el.width = dim;
    el.height = dim;
    canvas = el;
  } else if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(dim, dim);
  }

  if (!canvas) return null;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null;
  if (!ctx) return null;

  drawWindow(ctx, win, {
    width: dim,
    height: dim,
    hits: [],
    rayPos: 0.5,
  });

  return canvas;
}
