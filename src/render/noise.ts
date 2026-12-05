import { mulberry32 } from './prng';

export const STRIAE_SIZE = 256;

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function periodicGrid(fx: number, fy: number, rng: () => number): Float32Array {
  const grid = new Float32Array(fx * fy);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rng();
  }
  return grid;
}

function samplePeriodic(grid: Float32Array, fx: number, fy: number, u: number, v: number): number {
  const gx = u * fx;
  const gy = v * fy;
  const x0 = Math.floor(gx) % fx;
  const y0 = Math.floor(gy) % fy;
  const x1 = (x0 + 1) % fx;
  const y1 = (y0 + 1) % fy;
  const tx = smoothstep(gx - Math.floor(gx));
  const ty = smoothstep(gy - Math.floor(gy));

  const v00 = grid[y0 * fx + x0];
  const v10 = grid[y0 * fx + x1];
  const v01 = grid[y1 * fx + x0];
  const v11 = grid[y1 * fx + x1];

  const nx0 = v00 + tx * (v10 - v00);
  const nx1 = v01 + tx * (v11 - v01);
  return nx0 + ty * (nx1 - nx0);
}

/**
 * Generates seamless tileable RGBA pixels simulating rolled antique glass striae.
 * Pure & deterministic so it can be verified in Node without a DOM.
 */
export function generateStriaePixels(size = STRIAE_SIZE, seed = 7): Uint8ClampedArray {
  const dim = Math.max(1, Math.floor(size));
  const rng = mulberry32(seed);
  const fx1 = 5;
  const fy1 = 12;
  const fx2 = 10;
  const fy2 = 24;
  const g1 = periodicGrid(fx1, fy1, rng);
  const g2 = periodicGrid(fx2, fy2, rng);

  const data = new Uint8ClampedArray(dim * dim * 4);
  for (let py = 0; py < dim; py++) {
    const v = py / dim;
    for (let px = 0; px < dim; px++) {
      const u = px / dim;
      const n1 = samplePeriodic(g1, fx1, fy1, u, v);
      const n2 = samplePeriodic(g2, fx2, fy2, u, v);
      const n = n1 * 0.68 + n2 * 0.32;

      const idx = (py * dim + px) * 4;
      if (n > 0.5) {
        const strength = (n - 0.5) * 2;
        data[idx] = 255;
        data[idx + 1] = 252;
        data[idx + 2] = 244;
        data[idx + 3] = Math.round(strength * 0.15 * 255);
      } else {
        const strength = (0.5 - n) * 2;
        data[idx] = 12;
        data[idx + 1] = 10;
        data[idx + 2] = 20;
        data[idx + 3] = Math.round(strength * 0.14 * 255);
      }
    }
  }
  return data;
}

type StriaeSource = HTMLCanvasElement | OffscreenCanvas;

let cachedStriaeCanvas: StriaeSource | null | undefined;
const patternByCtx = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();

function getStriaeSource(): StriaeSource | null {
  if (cachedStriaeCanvas !== undefined) {
    return cachedStriaeCanvas;
  }

  let canvas: StriaeSource | null = null;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const el = document.createElement('canvas');
    el.width = STRIAE_SIZE;
    el.height = STRIAE_SIZE;
    canvas = el;
  } else if (typeof OffscreenCanvas !== 'undefined') {
    canvas = new OffscreenCanvas(STRIAE_SIZE, STRIAE_SIZE);
  }

  if (!canvas) {
    cachedStriaeCanvas = null;
    return null;
  }

  const offCtx = canvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!offCtx) {
    cachedStriaeCanvas = null;
    return null;
  }

  const pixels = generateStriaePixels(STRIAE_SIZE, 7);
  if (typeof ImageData !== 'undefined') {
    const imageData = new ImageData(new Uint8ClampedArray(pixels), STRIAE_SIZE, STRIAE_SIZE);
    offCtx.putImageData(imageData, 0, 0);
  } else if (typeof offCtx.createImageData === 'function') {
    const imageData = offCtx.createImageData(STRIAE_SIZE, STRIAE_SIZE);
    imageData.data.set(pixels);
    offCtx.putImageData(imageData, 0, 0);
  }

  cachedStriaeCanvas = canvas;
  return cachedStriaeCanvas;
}

/**
 * Returns a cached repeating `CanvasPattern` for antique glass striae,
 * building the offscreen noise canvas at most once per module.
 */
export function getStriaePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (patternByCtx.has(ctx)) {
    return patternByCtx.get(ctx) ?? null;
  }

  const source = getStriaeSource();
  if (!source || typeof ctx.createPattern !== 'function') {
    patternByCtx.set(ctx, null);
    return null;
  }

  const pattern = ctx.createPattern(source, 'repeat');
  patternByCtx.set(ctx, pattern);
  return pattern;
}
