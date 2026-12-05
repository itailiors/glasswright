import { computeChordHits } from '../engine';
import type { ChordHit, GlassWindow } from '../types';
import { slotSec, slotsPerLoop, snapToStepIndex } from './time';

/** One 2-beat harmonic slot in the loop, holding the active chord for bass and arp. */
export type Slot = {
  slotIndex: number;
  startSec: number;
  chord: ChordHit;
};

/**
 * Splits the loop into `bars * 2` harmonic slots of 2 beats each.
 * Each slot selects the ChordHit inside it with the largest pane area (tie-break: highest `z`).
 * Empty slots hold the previous slot's chord; slots before the first hit wrap around to the last hit's chord.
 * Returns `[]` if the window produces no chord hits.
 */
export function chordTimeline(win: GlassWindow): Slot[] {
  const hits = computeChordHits(win);
  if (hits.length === 0) return [];

  const numSlots = slotsPerLoop(win.groove);
  const sSec = slotSec(win.groove);
  const winners = new Array<ChordHit | undefined>(numSlots);

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    const stepIdx = snapToStepIndex(win.groove, hit.timeSec);
    const slotIdx = Math.min(numSlots - 1, Math.max(0, Math.floor(stepIdx / 8)));
    const prev = winners[slotIdx];
    if (
      !prev ||
      hit.area > prev.area + 1e-12 ||
      (Math.abs(hit.area - prev.area) <= 1e-12 && hit.z > prev.z)
    ) {
      winners[slotIdx] = hit;
    }
  }

  let wrapChord: ChordHit | undefined;
  for (let s = numSlots - 1; s >= 0; s--) {
    if (winners[s]) {
      wrapChord = winners[s];
      break;
    }
  }
  if (!wrapChord) return [];

  let current = wrapChord;
  const timeline: Slot[] = new Array(numSlots);
  for (let s = 0; s < numSlots; s++) {
    const w = winners[s];
    if (w) current = w;
    timeline[s] = {
      slotIndex: s,
      startSec: s * sSec,
      chord: current,
    };
  }

  return timeline;
}
