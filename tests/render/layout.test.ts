import { describe, expect, it } from 'vitest';
import { fromUnit, toUnit, windowLayout } from '../../src/render/layout';

describe('render layout', () => {
  const sizes: Array<[number, number]> = [
    [390, 390],
    [640, 640],
    [390, 844],
    [1280, 800],
    [1080, 1920],
    [1920, 1080],
    [120, 64],
  ];

  it('centres a square aperture and stone bezel inside arbitrary aspect ratios', () => {
    for (const [w, h] of sizes) {
      const layout = windowLayout(w, h);
      expect(layout.width).toBe(w);
      expect(layout.height).toBe(h);
      expect(layout.size).toBeGreaterThan(0);
      expect(layout.frameSize).toBeGreaterThan(layout.size);
      expect(layout.frameSize).toBeLessThanOrEqual(Math.min(w, h));
      expect(layout.x).toBeCloseTo((w - layout.size) * 0.5, 6);
      expect(layout.y).toBeCloseTo((h - layout.size) * 0.5, 6);
      expect(layout.frameX).toBeCloseTo((w - layout.frameSize) * 0.5, 6);
      expect(layout.frameY).toBeCloseTo((h - layout.frameSize) * 0.5, 6);
      expect(layout.x - layout.frameX).toBeCloseTo(layout.bezelThickness, 6);
      expect(layout.y - layout.frameY).toBeCloseTo(layout.bezelThickness, 6);
    }
  });

  it('round-trips unit coordinates <-> pixel coordinates cleanly', () => {
    const samplePoints = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
      { x: 0.17, y: 0.83 },
      { x: -0.1, y: 1.25 },
    ];

    for (const [w, h] of sizes) {
      const layout = windowLayout(w, h);
      for (const p of samplePoints) {
        const px = fromUnit(layout, p);
        const back = toUnit(layout, px.x, px.y);
        expect(back.x).toBeCloseTo(p.x, 9);
        expect(back.y).toBeCloseTo(p.y, 9);
      }
    }
  });

  it('handles zero or negative dimensions safely', () => {
    const zero = windowLayout(0, 0);
    expect(zero.size).toBe(0);
    expect(toUnit(zero, 10, 20)).toEqual({ x: 0, y: 0 });

    const neg = windowLayout(-50, 200);
    expect(neg.size).toBe(0);
  });
});
