import type { Point } from '../types';

export type WindowLayout = {
  width: number;
  height: number;
  frameX: number;
  frameY: number;
  frameSize: number;
  bezelThickness: number;
  x: number;
  y: number;
  size: number;
  apertureRadius: number;
  unitScale: number;
};

/**
 * Computes the centred square aperture and stone bezel rect inside `width x height`.
 * Unit-square coordinates `[0, 1]^2` map onto `[x, x + size] x [y, y + size]`.
 */
export function windowLayout(width: number, height: number): WindowLayout {
  const w = Number.isFinite(width) ? Math.max(0, width) : 0;
  const h = Number.isFinite(height) ? Math.max(0, height) : 0;
  const minDim = Math.min(w, h);

  const outerMargin = minDim * 0.035;
  const bezelThickness = minDim * 0.03;
  const size = Math.max(0, minDim - 2 * (outerMargin + bezelThickness));
  const frameSize = size + 2 * bezelThickness;

  const frameX = (w - frameSize) * 0.5;
  const frameY = (h - frameSize) * 0.5;
  const x = (w - size) * 0.5;
  const y = (h - size) * 0.5;

  return {
    width: w,
    height: h,
    frameX,
    frameY,
    frameSize,
    bezelThickness,
    x,
    y,
    size,
    apertureRadius: size * 0.014,
    unitScale: size / 1000,
  };
}

/** Maps canvas pixel coordinates `(px, py)` into unit-square coordinates. */
export function toUnit(layout: WindowLayout, px: number, py: number): Point {
  if (layout.size <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: (px - layout.x) / layout.size,
    y: (py - layout.y) / layout.size,
  };
}

/** Maps a unit-square point `p` into canvas pixel coordinates. */
export function fromUnit(layout: WindowLayout, p: Point): Point {
  return {
    x: layout.x + p.x * layout.size,
    y: layout.y + p.y * layout.size,
  };
}
