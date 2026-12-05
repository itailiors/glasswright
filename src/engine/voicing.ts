import type { Richness } from '../types';
import { toneCountForRichness } from './chords';
import { isRichness, normalizePitchClass } from './modes';

export const VOICING_MIN_MIDI = 52;
export const VOICING_MAX_MIDI = 84;
export const ROOT_MIN_MIDI = 55;
export const ROOT_MAX_MIDI = 66;

/**
 * Voices a chord's pitch classes into MIDI notes within `[52, 84]`, using `centroidY`
 * (`0` top .. `1` bottom) to pick inversion (higher on the window = higher inversion).
 * Pure & deterministic.
 */
export function voiceChord(
  pitchClasses: readonly number[],
  richness: Richness,
  centroidY: number,
): number[] {
  const validRichness: Richness = isRichness(richness) ? richness : 'seventh';
  const targetCount = toneCountForRichness(validRichness);
  const tones = pitchClasses.slice(0, targetCount);
  if (tones.length === 0) return [];

  const rootPc = normalizePitchClass(tones[0]);
  const rootMidi = ROOT_MIN_MIDI + ((rootPc - (ROOT_MIN_MIDI % 12) + 12) % 12);

  const notes: number[] = [rootMidi];
  for (let i = 1; i < tones.length; i++) {
    const pc = normalizePitchClass(tones[i]);
    const prev = notes[i - 1];
    let delta = (pc - (prev % 12) + 12) % 12;
    if (delta === 0) delta = 12;
    notes.push(prev + delta);
  }

  const nTones = notes.length;
  const clampedY = Number.isFinite(centroidY) ? Math.min(1, Math.max(0, centroidY)) : 0.5;
  const k = Math.max(0, Math.min(nTones - 1, Math.floor((1 - clampedY) * nTones)));

  for (let i = 0; i < k; i++) {
    notes[i] += 12;
  }
  notes.sort((a, b) => a - b);

  while (notes.length > 0 && notes[0] < VOICING_MIN_MIDI) {
    for (let i = 0; i < notes.length; i++) {
      notes[i] += 12;
    }
  }

  while (notes.length > 0 && notes[notes.length - 1] > VOICING_MAX_MIDI) {
    if (notes[0] - 12 >= VOICING_MIN_MIDI) {
      for (let i = 0; i < notes.length; i++) {
        notes[i] -= 12;
      }
    } else {
      notes.pop();
    }
  }

  return notes;
}
