import { describe, expect, it } from 'vitest';
import { snapToStep, stepSec, stepTime } from '../../src/band';
import { defaultGroove, periodFor } from '../../src/groove';
import type { Groove } from '../../src/types';

function makeGroove(bpm: number, bars: 2 | 4, style: Groove['style'] = 'lofi'): Groove {
  return {
    ...defaultGroove(style),
    bpm,
    bars,
  };
}

describe('band time: stepTime and snapToStep', () => {
  it('computes exact even and swung odd 16th-note times for swing 0.5, 0.58, and 0.66', () => {
    const g = makeGroove(120, 2, 'pop'); // step = 60 / 120 / 4 = 0.125s
    const step = stepSec(g);
    expect(step).toBeCloseTo(0.125, 10);

    // Straight (0.5): every step is i * step
    for (let i = 0; i < 32; i++) {
      expect(stepTime(g, i, 0.5)).toBeCloseTo(i * step, 10);
    }

    // Swing 0.58 (Lo-fi): odd steps delayed by (0.58 - 0.5) * 2 * step = 0.16 * step
    expect(stepTime(g, 0, 0.58)).toBeCloseTo(0, 10);
    expect(stepTime(g, 1, 0.58)).toBeCloseTo(1.16 * step, 10);
    expect(stepTime(g, 2, 0.58)).toBeCloseTo(2 * step, 10);
    expect(stepTime(g, 3, 0.58)).toBeCloseTo(3.16 * step, 10);

    // Swing 0.66 (triplet feel): odd steps delayed by 0.32 * step
    expect(stepTime(g, 1, 0.66)).toBeCloseTo(1.32 * step, 10);
    expect(stepTime(g, 5, 0.66)).toBeCloseTo(5.32 * step, 10);
  });

  it('snaps arbitrary times to nearest 16th (incl. swing) and is strictly idempotent', () => {
    for (const swing of [0.5, 0.58, 0.66]) {
      for (const bpm of [60, 82, 122, 160]) {
        const g = makeGroove(bpm, 4);
        const period = periodFor(g);

        // Every grid step snaps back to itself (idempotence)
        for (let i = 0; i < 64; i++) {
          const st = stepTime(g, i, swing);
          const s1 = snapToStep(g, st, swing);
          const s2 = snapToStep(g, s1, swing);
          expect(s1).toBeCloseTo(st, 10);
          expect(s2).toBeCloseTo(s1, 10);
        }

        // Small perturbations around each grid step snap back to that step
        const step = stepSec(g);
        for (let i = 0; i < 64; i++) {
          const st = stepTime(g, i, swing);
          const near = snapToStep(g, st + 0.1 * step, swing);
          expect(near).toBeCloseTo(st, 10);
        }

        // Boundary wrap: time very close to period wraps to step 0
        expect(snapToStep(g, period - 0.001, swing)).toBe(0);
      }
    }
  });
});
