import { describe, expect, it } from 'vitest';
import { hashString, mulberry32, prngFromId, prngInt, prngRange } from '../../src/render/prng';

describe('render prng', () => {
  it('hashes strings deterministically to unsigned 32-bit integers', () => {
    const h1 = hashString('pane-cobalt-1');
    const h2 = hashString('pane-cobalt-1');
    const h3 = hashString('pane-cobalt-2');

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(Number.isInteger(h1)).toBe(true);
    expect(h1).toBeGreaterThanOrEqual(0);
    expect(h1).toBeLessThan(2 ** 32);
  });

  it('produces deterministic sequences in [0, 1)', () => {
    const a = prngFromId('alpha-shard');
    const b = prngFromId('alpha-shard');
    const c = prngFromId('beta-shard');

    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    const seqC = Array.from({ length: 20 }, () => c());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('supports bounded float and integer ranges', () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const f = prngRange(rng, -0.0012, 0.0012);
      expect(f).toBeGreaterThanOrEqual(-0.0012);
      expect(f).toBeLessThan(0.0012);

      const n = prngInt(rng, 2, 5);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(5);
    }
  });
});
