import { sweepSpan } from '../engine/geometry';
import type { Point } from '../types';
import { fromUnit, type WindowLayout } from './layout';

export type RayLine = {
  s: number;
  dir: Point;
  perp: Point;
  centerUnit: Point;
};

/**
 * Computes the infinite line `{ p : dot(p, dir) = s }` for `rayPos` in `[0, 1]`
 * across the unit square `[0, 1]^2` along `angle`.
 */
export function rayLineAt(angle: number, rayPos: number): RayLine {
  const safeAngle = Number.isFinite(angle) ? angle : 0;
  const pos = Number.isFinite(rayPos) ? Math.max(0, Math.min(1, rayPos)) : 0;
  const spanInfo = sweepSpan(safeAngle);
  const s = spanInfo.sMin + pos * spanInfo.span;
  const uCenter = 0.5 * spanInfo.perp.x + 0.5 * spanInfo.perp.y;
  const centerUnit: Point = {
    x: s * spanInfo.dir.x + uCenter * spanInfo.perp.x,
    y: s * spanInfo.dir.y + uCenter * spanInfo.perp.y,
  };
  return {
    s,
    dir: spanInfo.dir,
    perp: spanInfo.perp,
    centerUnit,
  };
}

type BeamGradCache = {
  size: number;
  grad: CanvasGradient;
};

const beamGradCacheByCtx = new WeakMap<CanvasRenderingContext2D, BeamGradCache>();

function getBeamGradient(ctx: CanvasRenderingContext2D, size: number): CanvasGradient {
  const cached = beamGradCacheByCtx.get(ctx);
  if (cached && cached.size === size) {
    return cached.grad;
  }

  const sc = Math.max(0.5, size / 500);
  const wake = 38 * sc;
  const feather = 14 * sc;
  const grad = ctx.createLinearGradient(-wake, 0, feather, 0);
  const coreStop = wake / (wake + feather);

  grad.addColorStop(0, 'rgba(255, 248, 230, 0)');
  grad.addColorStop(Math.max(0.05, coreStop * 0.55), 'rgba(255, 236, 188, 0.14)');
  grad.addColorStop(coreStop, 'rgba(255, 248, 230, 0.65)');
  grad.addColorStop(1, 'rgba(255, 248, 230, 0)');

  beamGradCacheByCtx.set(ctx, { size, grad });
  return grad;
}

/**
 * Layer 5: Sweeping sun-ray beam (or static thin dashed guide under `reducedMotion`).
 */
export function drawRayBeam(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  angle: number,
  rayPos: number,
  reducedMotion: boolean,
): void {
  if (layout.size <= 0) return;

  const line = rayLineAt(angle, rayPos);
  const centerPx = fromUnit(layout, line.centerUnit);
  const sc = Math.max(0.5, layout.size / 500);
  const halfLen = layout.size * 1.1;

  ctx.save();
  ctx.translate(centerPx.x, centerPx.y);
  ctx.rotate(Number.isFinite(angle) ? angle : 0);

  if (reducedMotion) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#e6b966';
    ctx.lineWidth = Math.max(1.2, 1.5 * sc);
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([6 * sc, 5 * sc]);
    }
    ctx.beginPath();
    ctx.moveTo(0, -halfLen);
    ctx.lineTo(0, halfLen);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Trailing wake + feathered leading edge
  const wake = 38 * sc;
  const feather = 14 * sc;
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 1;
  ctx.fillStyle = getBeamGradient(ctx, layout.size);
  ctx.fillRect(-wake, -halfLen, wake + feather, halfLen * 2);

  // Subtle prismatic fringes: +3px cool cyan leading, -3px warm amber trailing
  ctx.lineWidth = Math.max(1, 2 * sc);
  ctx.strokeStyle = 'rgba(124, 232, 255, 0.18)';
  ctx.beginPath();
  ctx.moveTo(3 * sc, -halfLen);
  ctx.lineTo(3 * sc, halfLen);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 210, 120, 0.22)';
  ctx.beginPath();
  ctx.moveTo(-3 * sc, -halfLen);
  ctx.lineTo(-3 * sc, halfLen);
  ctx.stroke();

  // Warm white beam core
  ctx.strokeStyle = '#fff8e6';
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = Math.max(1.5, 3 * sc);
  ctx.beginPath();
  ctx.moveTo(0, -halfLen);
  ctx.lineTo(0, halfLen);
  ctx.stroke();

  ctx.restore();
}
