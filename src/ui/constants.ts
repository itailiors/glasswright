import { chordFor } from '../engine';
import type { GlassColor, GlassWindow, Point, Richness, ScaleId, VoiceId } from '../types';

export const DEFAULT_SCALE: ScaleId = 'major';
export const DEFAULT_ROOT = 60;
export const DEFAULT_RICHNESS: Richness = 'ninth';

export const VOICE_GLYPH: Readonly<Record<VoiceId, string>> = {
  pad: '○',
  pluck: '◇',
  bell: '✦',
  rhodes: '◈',
  kick: '●',
  snare: '✕',
  hat: '·',
  clap: '✧',
  sub: '▽',
};

export const SCALE_OPTIONS: ReadonlyArray<{ id: ScaleId; label: string; shortLabel: string }> = [
  { id: 'major', label: 'Major', shortLabel: 'Maj' },
  { id: 'minor', label: 'Minor', shortLabel: 'Min' },
  { id: 'dorian', label: 'Dorian', shortLabel: 'Dor' },
  { id: 'lydian', label: 'Lydian', shortLabel: 'Lyd' },
  { id: 'mixolydian', label: 'Mixolydian', shortLabel: 'Mix' },
  { id: 'phrygian', label: 'Phrygian', shortLabel: 'Phr' },
];

export type SwatchLabelInfo = {
  colorId: string;
  symbol: string;
  name: string;
  glyph: string;
  ariaLabel: string;
  title: string;
};

/** Computes chord symbol, concrete chord name, voice glyph, and accessible labels for a colour swatch. */
export function swatchLabel(
  win: GlassWindow,
  color: GlassColor,
  locked = false,
): SwatchLabelInfo {
  const chord = chordFor(win, color.id);
  const glyph = VOICE_GLYPH[color.voice];
  const baseAria = `${color.name}: ${chord.symbol}, ${chord.name}, ${color.voice}`;
  return {
    colorId: color.id,
    symbol: chord.symbol,
    name: chord.name,
    glyph,
    ariaLabel: locked ? `${baseAria}, locked by commission` : baseAria,
    title: `${color.name}: ${chord.name} (${chord.symbol}, ${color.voice})`,
  };
}

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'] as const;

export function formatMidiNote(midi: number): string {
  const m = Math.round(midi);
  const name = NOTE_NAMES[((m % 12) + 12) % 12];
  const octave = Math.floor(m / 12) - 1;
  return `${name}${octave}`;
}

export const ROOT_OPTIONS: ReadonlyArray<{ midi: number; label: string }> = Array.from(
  { length: 24 },
  (_, idx) => {
    const midi = 48 + idx; // C3..B4
    return { midi, label: formatMidiNote(midi) };
  },
);

/** Open bottom-right quadrant triangle shown during onboarding draw hint. */
export const GHOST_TRIANGLE_POINTS: readonly Point[] = [
  { x: 0.60, y: 0.60 },
  { x: 0.84, y: 0.64 },
  { x: 0.70, y: 0.86 },
];
