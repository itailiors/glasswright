import type { BandPulse } from '../types';
import { traceRoundedRect } from './bezel';
import type { WindowLayout } from './layout';
import { mulberry32 } from './prng';

/**
 * Flash-safety alpha ceilings and geometry constants for band-driven visuals.
 * Caller supplies smooth 0..1 envelopes (`audio.bandPulse()`); clamping each
 * effect here guarantees broad aperture washes stay <= 10% full-range
 * luminance change even at kick = 1.
 */
export const PULSE_LIMITS = {
  kickRimMaxAlpha: 0.28,
  kickWashMaxAlpha: 0.10,
  bassGlowMaxAlpha: 0.22,
  bassGlowHeightFraction: 0.35,
  hatMinThreshold: 0.05,
  hatSparkMaxAlpha: 0.70,
  hatMaxSparks: 14,
  hatSparkMinSizeFraction: 0.01,
  hatSparkMaxSizeFraction: 0.025,
  hatRaySteps: 96,
  maxRegionLuminanceDelta: 0.10,
} as const;

export type HatSpark = {
  x: number;
  y: number;
  sizeFraction: number;
  alpha: number;
};

type PulseGradCache = {
  x: number;
  y: number;
  size: number;
  kickWashGrad?: CanvasGradient;
  bassGlowGrad?: CanvasGradient;
};

const pulseGradCacheByCtx = new WeakMap<CanvasRenderingContext2D, PulseGradCache>();

function clampPulseValue(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampRayPos(rayPos: number): number {
  if (!Number.isFinite(rayPos)) return 0;
  return Math.max(0, Math.min(1, rayPos));
}

function getPulseGradCache(ctx: CanvasRenderingContext2D, layout: WindowLayout): PulseGradCache {
  let cache = pulseGradCacheByCtx.get(ctx);
  if (!cache || cache.x !== layout.x || cache.y !== layout.y || cache.size !== layout.size) {
    cache = { x: layout.x, y: layout.y, size: layout.size };
    pulseGradCacheByCtx.set(ctx, cache);
  }
  return cache;
}

function getKickWashGradient(ctx: CanvasRenderingContext2D, layout: WindowLayout): CanvasGradient {
  const cache = getPulseGradCache(ctx, layout);
  if (cache.kickWashGrad) return cache.kickWashGrad;

  const cx = layout.x + layout.size * 0.5;
  const cy = layout.y + layout.size * 0.5;
  const grad = ctx.createRadialGradient(
    cx,
    cy,
    layout.size * 0.02,
    cx,
    cy,
    Math.max(1, layout.size * 0.72),
  );
  grad.addColorStop(0, 'rgba(255, 244, 214, 1)');
  grad.addColorStop(0.55, 'rgba(255, 232, 178, 0.45)');
  grad.addColorStop(1, 'rgba(255, 224, 160, 0)');

  cache.kickWashGrad = grad;
  return grad;
}

function getBassGlowGradient(ctx: CanvasRenderingContext2D, layout: WindowLayout): CanvasGradient {
  const cache = getPulseGradCache(ctx, layout);
  if (cache.bassGlowGrad) return cache.bassGlowGrad;

  const h = layout.size * PULSE_LIMITS.bassGlowHeightFraction;
  const bottomY = layout.y + layout.size;
  const topY = bottomY - h;
  const grad = ctx.createLinearGradient(layout.x, bottomY, layout.x, topY);
  grad.addColorStop(0, 'rgba(168, 36, 24, 1)');
  grad.addColorStop(0.38, 'rgba(224, 118, 28, 0.78)');
  grad.addColorStop(0.72, 'rgba(232, 168, 37, 0.32)');
  grad.addColorStop(1, 'rgba(232, 168, 37, 0)');

  cache.bassGlowGrad = grad;
  return grad;
}

function hashStepIndex(step: number, index: number): number {
  let h = (Math.imul(step | 0, 0x9e3779b1) ^ Math.imul((index + 1) | 0, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Sanitizes and clamps `pulse` inputs; returns `null` when `reducedMotion` is true,
 * `pulse` is absent, or all channels are inactive.
 */
export function resolveBandPulse(
  pulse: BandPulse | undefined,
  reducedMotion: boolean,
): BandPulse | null {
  if (reducedMotion || !pulse) return null;
  const kick = clampPulseValue(pulse.kick);
  const bass = clampPulseValue(pulse.bass);
  const hat = clampPulseValue(pulse.hat);
  if (kick === 0 && bass === 0 && hat <= PULSE_LIMITS.hatMinThreshold) {
    return null;
  }
  return { kick, bass, hat };
}

/**
 * Draws a warm gold-white rim light along the stone bezel and aperture edge on kick.
 * Pure light modulation — no geometry scaling or movement.
 */
export function drawKickBezelRim(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  kick: number,
): void {
  const k = clampPulseValue(kick);
  if (layout.size <= 0 || k <= 0) return;

  const { frameX, frameY, frameSize, bezelThickness, x, y, size, apertureRadius, unitScale } = layout;
  const outerRadius = apertureRadius + bezelThickness * 0.55;
  const bevelInset = Math.max(1, bezelThickness * 0.14);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.lineJoin = 'round';

  // Stone bezel rim light
  traceRoundedRect(
    ctx,
    frameX + bevelInset,
    frameY + bevelInset,
    frameSize - bevelInset * 2,
    frameSize - bevelInset * 2,
    Math.max(0, outerRadius - bevelInset),
  );
  ctx.strokeStyle = '#ffefc8';
  ctx.globalAlpha = k * PULSE_LIMITS.kickRimMaxAlpha * 0.85;
  ctx.lineWidth = Math.max(1.2, 2.2 * unitScale);
  ctx.stroke();

  // Aperture edge rim light
  traceRoundedRect(ctx, x, y, size, size, apertureRadius);
  ctx.strokeStyle = '#fff5d6';
  ctx.globalAlpha = k * PULSE_LIMITS.kickRimMaxAlpha;
  ctx.lineWidth = Math.max(1.5, bezelThickness * 0.22);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws a soft radial warm-white wash from the aperture centre to lift the backdrop on kick.
 */
export function drawKickBackdropWash(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  kick: number,
): void {
  const k = clampPulseValue(kick);
  if (layout.size <= 0 || k <= 0) return;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = k * PULSE_LIMITS.kickWashMaxAlpha;
  ctx.fillStyle = getKickWashGradient(ctx, layout);
  ctx.fillRect(layout.x, layout.y, layout.size, layout.size);
  ctx.restore();
}

/**
 * Draws a low, wide amber-to-deep-red glow along the bottom ~35% of the aperture
 * with a deterministic shimmer driven by time-free inputs.
 */
export function drawBassGlow(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  bass: number,
  rayPos: number,
): void {
  const b = clampPulseValue(bass);
  if (layout.size <= 0 || b <= 0) return;

  const safeRayPos = clampRayPos(rayPos);
  const h = layout.size * PULSE_LIMITS.bassGlowHeightFraction;
  const topY = layout.y + layout.size - h;
  const shimmer = 0.86 + 0.14 * (0.5 + 0.5 * Math.sin(safeRayPos * Math.PI * 4 + b * Math.PI * 2));
  const alpha = Math.min(PULSE_LIMITS.bassGlowMaxAlpha, b * PULSE_LIMITS.bassGlowMaxAlpha * shimmer);

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = getBassGlowGradient(ctx, layout);
  ctx.fillRect(layout.x, topY, layout.size, h);
  ctx.restore();
}

/**
 * Computes deterministic 4-point star glint specs strictly inside the unit aperture `[0, 1]^2`.
 */
export function computeHatSparks(hat: number, rayPos: number): HatSpark[] {
  const h = clampPulseValue(hat);
  if (h <= PULSE_LIMITS.hatMinThreshold) return [];

  const count = Math.round(h * PULSE_LIMITS.hatMaxSparks);
  if (count <= 0) return [];

  const safeRayPos = clampRayPos(rayPos);
  const step = Math.floor(safeRayPos * PULSE_LIMITS.hatRaySteps);
  const margin = 0.04;
  const span = 1 - margin * 2;
  const sizeSpan = PULSE_LIMITS.hatSparkMaxSizeFraction - PULSE_LIMITS.hatSparkMinSizeFraction;

  const sparks: HatSpark[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const rng = mulberry32(hashStepIndex(step, i));
    const x = margin + rng() * span;
    const y = margin + rng() * span;
    const sizeFraction = PULSE_LIMITS.hatSparkMinSizeFraction + rng() * sizeSpan;
    const alpha = Math.min(
      PULSE_LIMITS.hatSparkMaxAlpha,
      h * PULSE_LIMITS.hatSparkMaxAlpha * (0.55 + rng() * 0.45),
    );
    sparks[i] = { x, y, sizeFraction, alpha };
  }
  return sparks;
}

/**
 * Draws tiny white-gold 4-point star glints inside the aperture when `hat > 0.05`.
 */
export function drawHatSparks(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  hat: number,
  rayPos: number,
): void {
  if (layout.size <= 0) return;
  const sparks = computeHatSparks(hat, rayPos);
  if (sparks.length === 0) return;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = '#fff6d9';

  for (let i = 0; i < sparks.length; i++) {
    const s = sparks[i];
    const cx = layout.x + s.x * layout.size;
    const cy = layout.y + s.y * layout.size;
    const outerR = s.sizeFraction * layout.size * 0.5;
    const innerR = outerR * 0.24;

    ctx.globalAlpha = s.alpha;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    ctx.lineTo(cx + innerR, cy - innerR);
    ctx.lineTo(cx + outerR, cy);
    ctx.lineTo(cx + innerR, cy + innerR);
    ctx.lineTo(cx, cy + outerR);
    ctx.lineTo(cx - innerR, cy + innerR);
    ctx.lineTo(cx - outerR, cy);
    ctx.lineTo(cx - innerR, cy - innerR);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}
