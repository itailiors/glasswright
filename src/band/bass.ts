import { normalizePitchClass } from '../engine/modes';
import { periodFor } from '../groove';
import type { GlassWindow, NoteEvent } from '../types';
import { STYLE_REGISTRY, type BassHitSpec, type BassToneKind } from './patterns';
import { clampLoopTime, humanizeStep, slotSec, stepSec, stepTime } from './time';
import type { Slot } from './timeline';

export const BASS_MIN_MIDI = 28;
export const BASS_MAX_MIDI = 48;

const BASS_SALT = 0x42415353;

/** Folds any MIDI note by octaves into the sub-bass range `[28, 48]`. */
export function foldToBassRange(midi: number): number {
  let m = Math.round(midi);
  while (m < BASS_MIN_MIDI) m += 12;
  while (m > BASS_MAX_MIDI) m -= 12;
  return m;
}

/** Places a chord's root pitch class comfortably in `[33, 44]` (`A1..G#2`). */
export function bassRootMidi(rootMidi: number): number {
  const pc = normalizePitchClass(rootMidi);
  return 33 + ((pc - (33 % 12) + 12) % 12);
}

function resolveBassMidi(
  tone: BassToneKind,
  slot: Slot,
  nextSlot: Slot | undefined,
): number {
  const root = bassRootMidi(slot.chord.rootMidi);
  const pcs = slot.chord.pitchClasses;
  const rootPc = normalizePitchClass(pcs[0] ?? slot.chord.rootMidi);

  switch (tone) {
    case 'root':
      return foldToBassRange(root);

    case 'fifth': {
      const fifthPc = pcs.length >= 3 ? normalizePitchClass(pcs[2]) : (rootPc + 7) % 12;
      const offset = (fifthPc - rootPc + 12) % 12;
      return foldToBassRange(root + offset);
    }

    case 'third': {
      const thirdPc = pcs.length >= 2 ? normalizePitchClass(pcs[1]) : (rootPc + 4) % 12;
      const offset = (thirdPc - rootPc + 12) % 12;
      return foldToBassRange(root + offset);
    }

    case 'seventh': {
      if (pcs.length >= 4) {
        const seventhPc = normalizePitchClass(pcs[3]);
        const offset = (seventhPc - rootPc + 12) % 12;
        return foldToBassRange(root + offset);
      }
      return foldToBassRange(root + 10);
    }

    case 'octave': {
      const octUp = root + 12;
      if (octUp <= BASS_MAX_MIDI) return octUp;
      const octDown = root - 12;
      if (octDown >= BASS_MIN_MIDI) return octDown;
      return root;
    }

    case 'approach': {
      if (
        nextSlot &&
        (nextSlot.chord.rootMidi !== slot.chord.rootMidi ||
          nextSlot.chord.symbol !== slot.chord.symbol)
      ) {
        const nextRoot = bassRootMidi(nextSlot.chord.rootMidi);
        const candidate = nextRoot > root ? nextRoot - 1 : nextRoot + 1;
        if (candidate !== root && candidate >= BASS_MIN_MIDI && candidate <= BASS_MAX_MIDI) {
          return candidate;
        }
        const alt = nextRoot - 1;
        if (alt >= BASS_MIN_MIDI && alt <= BASS_MAX_MIDI) return alt;
        return foldToBassRange(nextRoot + 1);
      }
      const oct = root + 12;
      return oct <= BASS_MAX_MIDI ? oct : root;
    }
  }
}

/**
 * Generates the bass layer (`voice: 'sub'`, `layer: 'bass'`, MIDI strictly in `28..48`).
 * Follows the slot chord root at each note's time and truncates any note straddling a slot chord change.
 */
export function generateBass(win: GlassWindow, timeline: readonly Slot[]): NoteEvent[] {
  if (timeline.length === 0) return [];

  const { groove } = win;
  const period = periodFor(groove);
  const step = stepSec(groove);
  const sSec = slotSec(groove);
  const pattern = STYLE_REGISTRY[groove.style].bass[groove.feel];
  const numSlots = timeline.length;

  const events: NoteEvent[] = [];

  for (let bar = 0; bar < groove.bars; bar++) {
    const rawHits = bar % 2 === 0 ? pattern.barA : pattern.barB;
    const hits: BassHitSpec[] = rawHits.slice();

    const firstSlotIdx = bar * 2;
    const secondSlotIdx = bar * 2 + 1;
    const midBarChange =
      Boolean(pattern.anchorMidBarChordChange) &&
      secondSlotIdx < numSlots &&
      timeline[secondSlotIdx].chord.symbol !== timeline[firstSlotIdx].chord.symbol;

    if (midBarChange && !hits.some((h) => h.step === 8)) {
      hits.push({ step: 8, tone: 'root', gateSteps: 2, velocity: 0.81 });
    }
    hits.sort((a, b) => a.step - b.step);

    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      const globalStep = bar * 16 + hit.step;
      const slotIdx = Math.min(numSlots - 1, Math.floor(globalStep / 8));
      const slot = timeline[slotIdx];
      const nextSlot = numSlots > 1 ? timeline[(slotIdx + 1) % numSlots] : undefined;

      const baseTime = stepTime(groove, globalStep);
      const { dtSec, velMult } = humanizeStep(groove.humanize, BASS_SALT, globalStep, 0.004, 0.08);
      const slotStart = slotIdx * sSec;
      const slotEnd = (slotIdx + 1) * sSec;
      const timeSec = clampLoopTime(
        Math.max(slotStart, Math.min(slotEnd - 1e-4, baseTime + dtSec)),
        period,
      );

      const midi = resolveBassMidi(hit.tone, slot, nextSlot);
      const maxVel = groove.style === 'ambient' ? 0.8 : 0.9;
      const velocity = Math.min(maxVel, Math.max(0.7, hit.velocity * velMult));

      let endLimit = period;
      for (let s = slotIdx + 1; s < numSlots; s++) {
        if (
          timeline[s].chord.rootMidi !== slot.chord.rootMidi ||
          timeline[s].chord.symbol !== slot.chord.symbol
        ) {
          endLimit = Math.min(endLimit, timeline[s].startSec);
          break;
        }
      }
      if (i + 1 < hits.length) {
        const nextHitTime = stepTime(groove, bar * 16 + hits[i + 1].step);
        if (nextHitTime > timeSec) {
          endLimit = Math.min(endLimit, nextHitTime - 0.005);
        }
      }

      const rawDur = hit.gateSteps * step;
      const durationSec = Math.max(0.001, Math.min(rawDur, endLimit - timeSec));

      events.push({
        paneId: 'band:bass',
        timeSec,
        durationSec,
        midi,
        velocity,
        voice: 'sub',
        chord: slot.chord.symbol,
        layer: 'bass',
      });
    }
  }

  return events;
}
