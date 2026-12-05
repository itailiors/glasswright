import type { WindowLayout } from './layout';

type BezelCache = {
  width: number;
  height: number;
  wallGrad: CanvasGradient;
  bezelGrad: CanvasGradient;
  apertureGrad: CanvasGradient;
};

const bezelCacheByCtx = new WeakMap<CanvasRenderingContext2D, BezelCache>();

/** Traces a rounded rectangle path using quadratic corner curves. */
export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function getBezelGradients(ctx: CanvasRenderingContext2D, layout: WindowLayout): BezelCache {
  const cached = bezelCacheByCtx.get(ctx);
  if (cached && cached.width === layout.width && cached.height === layout.height) {
    return cached;
  }

  const cx = layout.x + layout.size * 0.5;
  const cy = layout.y + layout.size * 0.5;
  const wallOuterR = Math.max(1, Math.hypot(layout.width, layout.height) * 0.58);
  const wallGrad = ctx.createRadialGradient(cx, cy, layout.size * 0.15, cx, cy, wallOuterR);
  wallGrad.addColorStop(0, '#1c1929');
  wallGrad.addColorStop(0.55, '#12101a');
  wallGrad.addColorStop(1, '#0b0a10');

  const bezelGrad = ctx.createLinearGradient(
    layout.frameX,
    layout.frameY,
    layout.frameX + layout.frameSize,
    layout.frameY + layout.frameSize,
  );
  bezelGrad.addColorStop(0, '#221f2e');
  bezelGrad.addColorStop(0.45, '#14121c');
  bezelGrad.addColorStop(1, '#09080d');

  const apertureGrad = ctx.createRadialGradient(
    cx,
    cy,
    layout.size * 0.04,
    cx,
    cy,
    Math.max(1, layout.size * 0.72),
  );
  apertureGrad.addColorStop(0, '#242034');
  apertureGrad.addColorStop(0.75, '#1b1828');
  apertureGrad.addColorStop(1, '#151320');

  const entry: BezelCache = {
    width: layout.width,
    height: layout.height,
    wallGrad,
    bezelGrad,
    apertureGrad,
  };
  bezelCacheByCtx.set(ctx, entry);
  return entry;
}

/**
 * Layer 1: Backdrop wall radial gradient, bevelled stone bezel, and
 * backlit dusk wash with clear-quarry diamond lead lines inside the aperture.
 */
export function drawBezel(ctx: CanvasRenderingContext2D, layout: WindowLayout): void {
  const { width, height, frameX, frameY, frameSize, bezelThickness, x, y, size, apertureRadius, unitScale } =
    layout;
  const grads = getBezelGradients(ctx, layout);

  // 1a. Outer obsidian wall
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = grads.wallGrad;
  ctx.fillRect(0, 0, width, height);

  if (size <= 0) {
    ctx.restore();
    return;
  }

  // 1b. Stone bezel with bevel and outer hairline seam
  const outerRadius = apertureRadius + bezelThickness * 0.55;
  traceRoundedRect(ctx, frameX, frameY, frameSize, frameSize, outerRadius);
  ctx.fillStyle = grads.bezelGrad;
  ctx.fill();

  ctx.strokeStyle = '#2a2638';
  ctx.lineWidth = Math.max(1, 1.4 * unitScale);
  ctx.stroke();

  // Subtle top-left stone bevel highlight
  const bevelInset = Math.max(1, bezelThickness * 0.14);
  traceRoundedRect(
    ctx,
    frameX + bevelInset,
    frameY + bevelInset,
    frameSize - bevelInset * 2,
    frameSize - bevelInset * 2,
    Math.max(0, outerRadius - bevelInset),
  );
  ctx.strokeStyle = 'rgba(255, 250, 240, 0.08)';
  ctx.lineWidth = Math.max(1, 1.5 * unitScale);
  ctx.stroke();

  // Recessed inner shadow collar around aperture
  const collarExpand = Math.max(1, bezelThickness * 0.12);
  traceRoundedRect(
    ctx,
    x - collarExpand,
    y - collarExpand,
    size + collarExpand * 2,
    size + collarExpand * 2,
    apertureRadius + collarExpand,
  );
  ctx.strokeStyle = 'rgba(5, 4, 8, 0.72)';
  ctx.lineWidth = Math.max(1.5, bezelThickness * 0.24);
  ctx.stroke();

  // 1c. Backlit dusk wash + subtle clear-quarry diamond grid inside aperture
  traceRoundedRect(ctx, x, y, size, size, apertureRadius);
  ctx.clip();

  ctx.fillStyle = grads.apertureGrad;
  ctx.fillRect(x, y, size, size);

  const pitch = size * 0.1;
  if (pitch > 2) {
    ctx.beginPath();
    for (let d = -size; d <= size * 2; d += pitch) {
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d + size, y + size);
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d - size, y + size);
    }
    ctx.strokeStyle = '#2e2940';
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = Math.max(0.75, 1.2 * unitScale);
    ctx.stroke();
  }

  ctx.restore();
}
