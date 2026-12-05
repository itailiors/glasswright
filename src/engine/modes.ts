import type { Richness, ScaleId } from '../types';

/** Semitone offsets from the key tonic for each 7-note church mode. */
export const MODES: Record<ScaleId, readonly [number, number, number, number, number, number, number]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};

export const RICHNESS_LEVELS: readonly Richness[] = ['triad', 'seventh', 'ninth'];

/** Type guard for valid 7-note mode identifiers. */
export function isScaleId(value: unknown): value is ScaleId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(MODES, value);
}

/** Type guard for valid chord richness levels. */
export function isRichness(value: unknown): value is Richness {
  return value === 'triad' || value === 'seventh' || value === 'ninth';
}

/** Normalizes any integer/number into a pitch class in 0..11. */
export function normalizePitchClass(n: number): number {
  const rounded = Math.round(n);
  return ((rounded % 12) + 12) % 12;
}
