import {
  BPM_MAX,
  BPM_MIN,
  CHORD_STYLE_IDS,
  STYLES,
  normalizeGroove,
} from '../groove';
import type { ChordStyleId, Groove, Layer, StyleId } from '../types';

export const CHORD_STYLE_LABELS: Readonly<Record<ChordStyleId, string>> = {
  block: 'Block',
  arpUp: 'Arpeggio up',
  upDown: 'Up-down',
  outsideIn: 'Outside-in',
  broken: 'Broken',
};

export const CHORD_STYLE_OPTIONS: ReadonlyArray<{ id: ChordStyleId; label: string }> =
  CHORD_STYLE_IDS.map((id) => ({
    id,
    label: CHORD_STYLE_LABELS[id],
  }));

export const LAYER_IDS: readonly Layer[] = ['chords', 'arp', 'bass', 'drums'];

export const LAYER_LABELS: Readonly<Record<Layer, string>> = {
  chords: 'Chords',
  arp: 'Arp',
  bass: 'Bass',
  drums: 'Drums',
};

export const DROP_ANNOUNCEMENT = 'Drop queued';

/** Returns a new Groove applying a style's default BPM, chordStyle, and feel 0 while preserving bars and layers. */
export function styleChangeGroove(current: Groove, style: StyleId): Groove {
  const meta = STYLES[style];
  return {
    style,
    bpm: meta.bpm,
    bars: current.bars,
    layers: { ...current.layers },
    chordStyle: meta.chordStyle,
    feel: 0,
    humanize: current.humanize,
  };
}

/** Returns a new Groove with `feel` stepped 0 -> 1 -> 2 -> 3 -> 0. */
export function stepFeelGroove(current: Groove): Groove {
  const nextFeel = ((current.feel + 1) % 4) as 0 | 1 | 2 | 3;
  return {
    ...current,
    layers: { ...current.layers },
    feel: nextFeel,
  };
}

/** Returns a new Groove with the given layer boolean toggled immutably. */
export function toggleLayerGroove(current: Groove, layer: Layer): Groove {
  return {
    ...current,
    layers: {
      ...current.layers,
      [layer]: !current.layers[layer],
    },
  };
}

/** Returns a new Groove with BPM clamped to [BPM_MIN, BPM_MAX] and rounded. */
export function setBpmGroove(current: Groove, bpm: number): Groove {
  const safeBpm = Number.isFinite(bpm)
    ? Math.round(Math.min(BPM_MAX, Math.max(BPM_MIN, bpm)))
    : current.bpm;
  return normalizeGroove({
    ...current,
    bpm: safeBpm,
    layers: { ...current.layers },
  });
}

/** Returns a new Groove with loop length set to 2 or 4 bars. */
export function setBarsGroove(current: Groove, bars: 2 | 4): Groove {
  return {
    ...current,
    bars: bars === 2 ? 2 : 4,
    layers: { ...current.layers },
  };
}

/** Returns a new Groove with chord style updated. */
export function setChordStyleGroove(current: Groove, chordStyle: ChordStyleId): Groove {
  return {
    ...current,
    chordStyle,
    layers: { ...current.layers },
  };
}

/** Returns the human-readable name for the groove's current feel index. */
export function feelName(groove: Pick<Groove, 'style' | 'feel'>): string {
  return STYLES[groove.style].feels[groove.feel];
}

export function announceStyleChange(style: StyleId, bpm: number): string {
  return `Style ${STYLES[style].name}, ${bpm} BPM`;
}

export function announceFeelChange(style: StyleId, feel: 0 | 1 | 2 | 3): string {
  return `Feel ${STYLES[style].feels[feel]}`;
}

/** Builds a concise aria-live announcement describing the diff between two grooves. */
export function describeGrooveChange(prev: Groove, next: Groove): string {
  if (next.style !== prev.style) {
    return announceStyleChange(next.style, next.bpm);
  }
  if (next.feel !== prev.feel) {
    return announceFeelChange(next.style, next.feel);
  }
  if (next.bpm !== prev.bpm) {
    return `${next.bpm} BPM`;
  }
  if (next.bars !== prev.bars) {
    return `${next.bars} bars`;
  }
  if (next.chordStyle !== prev.chordStyle) {
    return `Chord style ${CHORD_STYLE_LABELS[next.chordStyle]}`;
  }
  for (const layer of LAYER_IDS) {
    if (next.layers[layer] !== prev.layers[layer]) {
      return `${LAYER_LABELS[layer]} ${next.layers[layer] ? 'on' : 'off'}`;
    }
  }
  return announceStyleChange(next.style, next.bpm);
}

export function layerAriaLabel(layer: Layer, active: boolean): string {
  return `${LAYER_LABELS[layer]} layer, ${active ? 'on' : 'off'}`;
}

export function feelAriaLabel(groove: Pick<Groove, 'style' | 'feel'>): string {
  return `Variation feel: ${feelName(groove)}. Press for next feel`;
}

export function bpmAriaLabel(bpm: number): string {
  return `Tempo ${bpm} BPM`;
}

export function barsAriaLabel(bars: 2 | 4, selected: boolean): string {
  return `${bars} bars loop${selected ? ', selected' : ''}`;
}

export type PlaybackState = {
  audioUnlocked: boolean;
  isPlaying: boolean;
};

export type PlaybackEvent = 'STAGE_TAP' | 'CONTROL_GESTURE' | 'TOGGLE_PLAY';

export type PlaybackTransition = {
  state: PlaybackState;
  shouldUnlock: boolean;
  shouldStart: boolean;
  shouldStop: boolean;
  consumeStageTap: boolean;
};

export function createInitialPlaybackState(): PlaybackState {
  return {
    audioUnlocked: false,
    isPlaying: false,
  };
}

/**
 * Pure playback state machine: the first user tap/gesture unlocks audio and starts
 * playback immediately without adding a vertex on the first stage tap.
 */
export function transitionPlayback(
  prev: PlaybackState,
  event: PlaybackEvent,
): PlaybackTransition {
  if (!prev.audioUnlocked) {
    return {
      state: { audioUnlocked: true, isPlaying: true },
      shouldUnlock: true,
      shouldStart: true,
      shouldStop: false,
      consumeStageTap: event === 'STAGE_TAP',
    };
  }

  if (event === 'TOGGLE_PLAY') {
    const nextPlaying = !prev.isPlaying;
    return {
      state: { audioUnlocked: true, isPlaying: nextPlaying },
      shouldUnlock: false,
      shouldStart: nextPlaying,
      shouldStop: !nextPlaying,
      consumeStageTap: false,
    };
  }

  return {
    state: prev,
    shouldUnlock: false,
    shouldStart: false,
    shouldStop: false,
    consumeStageTap: false,
  };
}
