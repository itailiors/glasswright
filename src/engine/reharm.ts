import { periodFor } from '../groove';
import { colorById, PALETTE } from '../palette';
import type { Reharm, Substitutions } from '../types';
import { chordFor } from './chords';

type TonalFunction = 'tonic' | 'subdominant' | 'dominant';

function tonalFunctionForDegree(degree: number): TonalFunction {
  if (degree === 0 || degree === 2 || degree === 5) return 'tonic';
  if (degree === 1 || degree === 3) return 'subdominant';
  return 'dominant';
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Returns up to 3 other colour ids that can substitute for `colorId` in `win`,
 * ranked by shared pitch classes descending, then same tonal function, then lower colour index.
 */
export const substitutions: Substitutions = (win, colorId) => {
  const targetColor = colorById(colorId);
  const targetChord = chordFor(win, colorId);
  const targetPcs = new Set(targetChord.pitchClasses);
  const targetFn = tonalFunctionForDegree(targetColor ? targetColor.degree : 0);

  const candidates: Array<{ id: string; shared: number; sameFn: number; index: number }> = [];

  for (let i = 0; i < PALETTE.length; i++) {
    const c = PALETTE[i];
    if (c.id === colorId) continue;

    const candChord = chordFor(win, c.id);
    const seen = new Set<number>();
    let shared = 0;
    for (let j = 0; j < candChord.pitchClasses.length; j++) {
      const pc = candChord.pitchClasses[j];
      if (!seen.has(pc) && targetPcs.has(pc)) {
        seen.add(pc);
        shared++;
      }
    }

    const sameFn = tonalFunctionForDegree(c.degree) === targetFn ? 1 : 0;
    candidates.push({ id: c.id, shared, sameFn, index: i });
  }

  candidates.sort((a, b) => b.shared - a.shared || b.sameFn - a.sameFn || a.index - b.index);
  return candidates.slice(0, 3).map((c) => c.id);
};

/**
 * Returns a new `GlassWindow` with ~60% of panes (at least 1 if any exist) swapped to one of
 * their top-3 harmonic substitutions, deterministic per `seed`. Never mutates `win`.
 */
export const reharm: Reharm = (win, seed) => {
  const rand = mulberry32(seed);
  const paneCount = win.panes.length;

  const swapMask = new Array<boolean>(paneCount).fill(false);
  let swapCount = 0;
  for (let i = 0; i < paneCount; i++) {
    if (rand() < 0.6) {
      swapMask[i] = true;
      swapCount++;
    }
  }

  if (paneCount > 0 && swapCount === 0) {
    const forcedIdx = Math.floor(rand() * paneCount);
    swapMask[forcedIdx] = true;
  }

  const nextPanes = win.panes.map((pane, i) => {
    const points = pane.points.map((pt) => ({ x: pt.x, y: pt.y }));
    if (!swapMask[i]) {
      return {
        id: pane.id,
        colorId: pane.colorId,
        points,
      };
    }

    const subs = substitutions(win, pane.colorId);
    const nextColorId = subs.length > 0 ? subs[Math.floor(rand() * subs.length)] : pane.colorId;
    return {
      id: pane.id,
      colorId: nextColorId,
      points,
    };
  });

  return {
    ...win,
    version: win.version,
    panes: nextPanes,
    scale: win.scale,
    root: win.root,
    richness: win.richness,
    groove: win.groove
      ? {
          ...win.groove,
          layers: { ...win.groove.layers },
        }
      : win.groove,
    ray: {
      periodSec: win.groove ? periodFor(win.groove) : win.ray.periodSec,
      angle: win.ray.angle,
    },
  };
};
