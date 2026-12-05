import { chordFor, computeNotes, polygonCentroid, validatePane } from '../engine';
import { normalizeGroove, periodFor, STYLES } from '../groove';
import { colorById } from '../palette';
import type { GlassColor, GlassWindow, Richness, ScaleId } from '../types';

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const MODE_LABELS: Record<ScaleId, string> = {
  major: 'Major',
  minor: 'Minor',
  dorian: 'Dorian',
  lydian: 'Lydian',
  mixolydian: 'Mixolydian',
  phrygian: 'Phrygian',
};

const SPEC_RICHNESS_LABELS: Record<Richness, string> = {
  triad: 'TRIADS',
  seventh: '7THS',
  ninth: '9THS',
};

/**
 * Formats a MIDI root note into pitch-class name without octave (e.g. `62` -> `D`).
 */
export function formatKeyName(midi: number): string {
  const m = Number.isFinite(midi) ? Math.round(midi) : 60;
  const pc = ((m % 12) + 12) % 12;
  return NOTE_NAMES[pc];
}

/**
 * Formats a MIDI root note into pitch-class + octave (e.g. `60` -> `C4`).
 */
export function formatRootLabel(midi: number): string {
  const m = Number.isFinite(midi) ? Math.round(midi) : 60;
  const pc = ((m % 12) + 12) % 12;
  const octave = Math.floor(m / 12) - 1;
  return `${NOTE_NAMES[pc]}${octave}`;
}

/**
 * Returns the chord names of valid panes in left-to-right spatial order (centroid x, then y),
 * collapsing immediate consecutive duplicates while preserving non-consecutive repeats.
 */
export function windowChordNames(win: GlassWindow): string[] {
  if (!win || !Array.isArray(win.panes)) return [];

  const positioned: Array<{ x: number; y: number; index: number; name: string }> = [];
  for (let i = 0; i < win.panes.length; i++) {
    const pane = win.panes[i];
    if (!pane || !colorById(pane.colorId) || !validatePane(pane.points)) continue;
    const centroid = polygonCentroid(pane.points);
    const chord = chordFor(win, pane.colorId);
    positioned.push({ x: centroid.x, y: centroid.y, index: i, name: chord.name });
  }

  positioned.sort((a, b) => a.x - b.x || a.y - b.y || a.index - b.index);

  const names: string[] = [];
  for (let i = 0; i < positioned.length; i++) {
    const name = positioned[i].name;
    if (names.length === 0 || names[names.length - 1] !== name) {
      names.push(name);
    }
  }
  return names;
}

/**
 * Returns unique chords triggered by `computeNotes(win)` in order of first appearance in the cycle.
 */
export function windowChordsInTimeOrder(
  win: GlassWindow,
): Array<{ name: string; symbol: string }> {
  if (!win || !Array.isArray(win.panes)) return [];

  const paneColorMap = new Map<string, string>();
  for (let i = 0; i < win.panes.length; i++) {
    const pane = win.panes[i];
    if (pane && typeof pane.id === 'string') {
      paneColorMap.set(pane.id, pane.colorId);
    }
  }

  const notes = computeNotes(win);
  const seen = new Set<string>();
  const result: Array<{ name: string; symbol: string }> = [];

  for (let i = 0; i < notes.length; i++) {
    const ev = notes[i];
    const colorId = paneColorMap.get(ev.paneId);
    if (!colorId) continue;
    const chord = chordFor(win, colorId);
    const key = `${chord.name}|${chord.symbol}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ name: chord.name, symbol: chord.symbol });
    }
  }

  return result;
}

/**
 * Builds a concise default save title from the first few chord names (e.g. `'Cmaj7 – G7 – Am7'`).
 */
export function defaultTitleForWindow(win: GlassWindow, maxChords = 4): string {
  const names = windowChordNames(win);
  if (names.length === 0) return 'Untitled Window';
  return names.slice(0, Math.max(1, maxChords)).join(' – ');
}

/**
 * Returns distinct `GlassColor` entries used in `win.panes`, ordered left-to-right by first pane appearance.
 */
export function usedColorsInWindow(win: GlassWindow): GlassColor[] {
  if (!win || !Array.isArray(win.panes)) return [];

  const positioned: Array<{ x: number; y: number; index: number; color: GlassColor }> = [];
  for (let i = 0; i < win.panes.length; i++) {
    const pane = win.panes[i];
    if (!pane) continue;
    const color = colorById(pane.colorId);
    if (!color) continue;
    const centroid =
      Array.isArray(pane.points) && pane.points.length >= 3
        ? polygonCentroid(pane.points)
        : { x: 0.5, y: 0.5 };
    positioned.push({ x: centroid.x, y: centroid.y, index: i, color });
  }

  positioned.sort((a, b) => a.x - b.x || a.y - b.y || a.index - b.index);

  const seen = new Set<string>();
  const colors: GlassColor[] = [];
  for (let i = 0; i < positioned.length; i++) {
    const c = positioned[i].color;
    if (!seen.has(c.id)) {
      seen.add(c.id);
      colors.push(c);
    }
  }
  return colors;
}

export type WindowSpecLabels = {
  styleLabel: string;
  bpmLabel: string;
  styleBpmLabel: string;
  keyLabel: string;
  modeLabel: string;
  keyModeLabel: string;
  richnessLabel: string;
  paneCountLabel: string;
  periodLabel: string;
};

/**
 * Formats style, BPM, key, mode, richness, pane count, and ray period for export footers.
 */
export function formatWindowSpec(win: GlassWindow): WindowSpecLabels {
  const groove = normalizeGroove(win.groove);
  const styleLabel = (STYLES[groove.style]?.name ?? groove.style).toUpperCase();
  const bpmLabel = `${groove.bpm} BPM`;
  const styleBpmLabel = `${styleLabel} ${bpmLabel}`;
  const keyLabel = formatRootLabel(win.root);
  const keyName = formatKeyName(win.root);
  const modeLabel = (MODE_LABELS[win.scale] ?? win.scale).toUpperCase();
  const keyModeLabel = `${keyName} ${modeLabel}`;
  const richnessLabel = SPEC_RICHNESS_LABELS[win.richness] ?? String(win.richness).toUpperCase();
  const count = Array.isArray(win.panes) ? win.panes.length : 0;
  const paneCountLabel = count === 1 ? '1 PANE' : `${count} PANES`;
  const period = win.groove
    ? periodFor(groove)
    : win.ray && Number.isFinite(win.ray.periodSec) && win.ray.periodSec > 0
      ? win.ray.periodSec
      : 4;
  const periodLabel = `${period.toFixed(1)}s`;
  return {
    styleLabel,
    bpmLabel,
    styleBpmLabel,
    keyLabel,
    modeLabel,
    keyModeLabel,
    richnessLabel,
    paneCountLabel,
    periodLabel,
  };
}

/**
 * Converts a window title into a safe lowercase filename stem.
 */
export function slugifyFilename(title: string, fallback = 'glasswright-window'): string {
  const clean = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}
