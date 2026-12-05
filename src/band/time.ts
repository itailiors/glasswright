import { periodFor, STYLES } from '../groove';
import type { Groove } from '../types';

/** Duration of one 16th-note step in seconds: 60 / bpm / 4. */
export function stepSec(groove: Pick<Groove, 'bpm'>): number {
  return 60 / groove.bpm / 4;
}

/** Duration of one 2-beat harmonic slot in seconds: 120 / bpm. */
export function slotSec(groove: Pick<Groove, 'bpm'>): number {
  return 120 / groove.bpm;
}

/** Number of 2-beat slots per loop: bars * 2. */
export function slotsPerLoop(groove: Pick<Groove, 'bars'>): number {
  return groove.bars * 2;
}

/** Number of 16th-note steps per loop: bars * 16. */
export function stepsPerLoop(groove: Pick<Groove, 'bars'>): number {
  return groove.bars * 16;
}

/**
 * Time in seconds of 16th-note step `i` within the loop, applying the style's swing to odd 16th steps.
 * `base = i * step`; if `i` is odd, adds `(swing - 0.5) * 2 * step`.
 */
export function stepTime(
  groove: Pick<Groove, 'style' | 'bpm' | 'bars'>,
  i: number,
  swingOverride?: number,
): number {
  const step = stepSec(groove);
  const swing = swingOverride ?? STYLES[groove.style].swing;
  const idx = Math.round(i);
  const base = idx * step;
  const isOdd = ((idx % 2) + 2) % 2 === 1;
  return isOdd ? base + (swing - 0.5) * 2 * step : base;
}

/** Wraps `t` into `[0, period)` cleanly. */
function wrapIntoLoop(t: number, period: number): number {
  const r = ((t % period) + period) % period;
  return r >= period ? 0 : r;
}

/**
 * Returns the nearest 16th-note step index in `[0, bars * 16)` to time `t` (with swing).
 * Uses cyclic distance across the loop boundary so times near `period` can snap to step 0.
 */
export function snapToStepIndex(
  groove: Pick<Groove, 'style' | 'bpm' | 'bars'>,
  t: number,
  swingOverride?: number,
): number {
  const period = periodFor(groove);
  const totalSteps = stepsPerLoop(groove);
  const tWrapped = wrapIntoLoop(t, period);

  let bestIdx = 0;
  let bestDist = Infinity;

  for (let i = 0; i < totalSteps; i++) {
    const st = stepTime(groove, i, swingOverride);
    const diff = Math.abs(tWrapped - st);
    const dist = Math.min(diff, period - diff);
    if (dist < bestDist - 1e-12) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  return bestIdx;
}

/** Snaps `t` (seconds) to the nearest 16th-note step time (including swing) in `[0, period)`. */
export function snapToStep(
  groove: Pick<Groove, 'style' | 'bpm' | 'bars'>,
  t: number,
  swingOverride?: number,
): number {
  return stepTime(groove, snapToStepIndex(groove, t, swingOverride), swingOverride);
}

/** Deterministic 32-bit PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes deterministic micro-timing (`dtSec`, capped to +-6 ms) and velocity multiplier (`velMult`,
 * capped to +-8%) from `groove.humanize`, a per-layer `salt`, and `stepIndex`.
 */
export function humanizeStep(
  humanizeSeed: number,
  salt: number,
  stepIndex: number,
  maxTimeSec: number,
  maxVelFrac = 0.08,
): { dtSec: number; velMult: number } {
  const combinedSeed =
    (Math.imul(humanizeSeed | 0, 0x9e3779b1) ^
      Math.imul(stepIndex + 1, 0x85ebca6b) ^
      salt) >>>
    0;
  const rand = mulberry32(combinedSeed);
  rand();
  const r1 = rand();
  const r2 = rand();

  const clampedTime = Math.min(0.006, Math.max(0, maxTimeSec));
  const clampedVel = Math.min(0.08, Math.max(0, maxVelFrac));

  return {
    dtSec: (r1 * 2 - 1) * clampedTime,
    velMult: 1 + (r2 * 2 - 1) * clampedVel,
  };
}

/** Clamps a time strictly into `[0, periodSec)` without wrapping step-0 negative offsets to the loop end. */
export function clampLoopTime(t: number, periodSec: number): number {
  if (t <= 0) return 0;
  if (t >= periodSec) return Math.max(0, periodSec - 1e-6);
  return t;
}
