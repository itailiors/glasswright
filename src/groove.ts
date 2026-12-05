import type { ChordStyleId, GlassWindow, Groove, StyleId } from './types';

/** Static metadata for each style. Pattern tables live in src/band; this is what the UI and defaults need. */
export type StyleMeta = {
  id: StyleId;
  name: string;
  bpm: number;
  /** Fraction of a 16th pair given to the first 16th: 0.5 = straight, 0.66 = triplet swing. */
  swing: number;
  chordStyle: ChordStyleId;
  /** Names of the four Variation feels, index = Groove.feel. */
  feels: readonly [string, string, string, string];
};

export const STYLE_IDS: readonly StyleId[] = ['lofi', 'house', 'neosoul', 'trap', 'pop', 'ambient'];

export const STYLES: Record<StyleId, StyleMeta> = {
  lofi: { id: 'lofi', name: 'Lo-fi', bpm: 82, swing: 0.58, chordStyle: 'broken', feels: ['Dusty', 'Late night', 'Rainy', 'Float'] },
  house: { id: 'house', name: 'House', bpm: 122, swing: 0.52, chordStyle: 'block', feels: ['Classic', 'Deep', 'Piano', 'Peak'] },
  neosoul: { id: 'neosoul', name: 'Neo-soul', bpm: 88, swing: 0.6, chordStyle: 'outsideIn', feels: ['Smooth', 'Pocket', 'Gospel', 'Sunday'] },
  trap: { id: 'trap', name: 'Trap', bpm: 140, swing: 0.5, chordStyle: 'arpUp', feels: ['Dark', 'Bounce', 'Rolling', 'Half-time'] },
  pop: { id: 'pop', name: 'Pop', bpm: 100, swing: 0.5, chordStyle: 'upDown', feels: ['Bright', 'Driving', 'Anthem', 'Soft'] },
  ambient: { id: 'ambient', name: 'Ambient', bpm: 70, swing: 0.5, chordStyle: 'arpUp', feels: ['Drift', 'Glass', 'Tide', 'Dawn'] },
};

export const BPM_MIN = 60;
export const BPM_MAX = 160;
/** Longest loop: 4 bars at 60 BPM. */
export const MAX_PERIOD_SEC = 16;

export const CHORD_STYLE_IDS: readonly ChordStyleId[] = ['block', 'arpUp', 'upDown', 'outsideIn', 'broken'];

export function defaultGroove(style: StyleId = 'lofi'): Groove {
  const meta = STYLES[style];
  return {
    style,
    bpm: meta.bpm,
    bars: 4,
    layers: { chords: true, arp: true, bass: true, drums: true },
    chordStyle: meta.chordStyle,
    feel: 0,
    humanize: 1,
  };
}

/** Loop length in seconds: bars * 4 beats * 60 / bpm. */
export function periodFor(g: Pick<Groove, 'bars' | 'bpm'>): number {
  return (g.bars * 4 * 60) / g.bpm;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Repairs any value into a valid Groove (missing or bad fields fall back to the style defaults). */
export function normalizeGroove(raw: unknown): Groove {
  const src = isObj(raw) ? raw : {};
  const style: StyleId = STYLE_IDS.includes(src.style as StyleId) ? (src.style as StyleId) : 'lofi';
  const base = defaultGroove(style);
  const bpm = typeof src.bpm === 'number' && Number.isFinite(src.bpm) ? Math.round(Math.min(BPM_MAX, Math.max(BPM_MIN, src.bpm))) : base.bpm;
  const bars: 2 | 4 = src.bars === 2 ? 2 : 4;
  const l = isObj(src.layers) ? src.layers : {};
  const flag = (v: unknown): boolean => (typeof v === 'boolean' ? v : true);
  const chordStyle: ChordStyleId = CHORD_STYLE_IDS.includes(src.chordStyle as ChordStyleId) ? (src.chordStyle as ChordStyleId) : base.chordStyle;
  const feelRaw = typeof src.feel === 'number' ? Math.trunc(src.feel) : 0;
  const feel = (feelRaw >= 0 && feelRaw <= 3 ? feelRaw : 0) as 0 | 1 | 2 | 3;
  const humanize = typeof src.humanize === 'number' && Number.isFinite(src.humanize) ? Math.trunc(src.humanize) : 1;
  return {
    style,
    bpm,
    bars,
    layers: { chords: flag(l.chords), arp: flag(l.arp), bass: flag(l.bass), drums: flag(l.drums) },
    chordStyle,
    feel,
    humanize,
  };
}

/**
 * Migrates any stored window (old drafts, gallery saves) to the current shape: fills `groove` with the Lo-fi defaults
 * when missing, repairs it, and derives ray.periodSec from it. Returns the input untouched in every other respect.
 * Run this BEFORE `windowIsValid` wherever a window is loaded. Returns null if the value is not window-like.
 */
export function normalizeWindow(raw: unknown): GlassWindow | null {
  if (!isObj(raw) || !Array.isArray(raw.panes)) return null;
  const groove = normalizeGroove(raw.groove);
  const ray = isObj(raw.ray) ? raw.ray : {};
  const angle = typeof ray.angle === 'number' && Number.isFinite(ray.angle) ? ray.angle : 0;
  return { ...(raw as unknown as GlassWindow), groove, ray: { angle, periodSec: periodFor(groove) } };
}

/** Returns a copy of `win` with a new groove and the derived ray period. */
export function withGroove(win: GlassWindow, groove: Groove): GlassWindow {
  const g = normalizeGroove(groove);
  return { ...win, groove: g, ray: { ...win.ray, periodSec: periodFor(g) } };
}
