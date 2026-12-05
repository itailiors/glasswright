import { computeNotes } from '../engine';
import type { ComputeAll, Groove, Layer, NoteEvent } from '../types';
import { generateArp } from './arp';
import { generateBass } from './bass';
import { generateDrums } from './drums';
import { chordTimeline } from './timeline';

export { stepTime, snapToStep, stepSec, slotSec, slotsPerLoop, stepsPerLoop } from './time';
export { chordTimeline, type Slot } from './timeline';
export { STYLE_REGISTRY } from './patterns';
export { BASS_MIN_MIDI, BASS_MAX_MIDI, foldToBassRange, bassRootMidi, generateBass } from './bass';
export { generateDrums } from './drums';
export { ARP_MIN_MIDI, ARP_MAX_MIDI, generateArp } from './arp';

const LAYER_ORDER: Record<Layer, number> = {
  drums: 0,
  bass: 1,
  chords: 2,
  arp: 3,
};

function cmpStr(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Filters a NoteEvent list by `groove.layers` toggles.
 * Missing `layer` defaults to `'chords'`.
 */
export function filterLayers(events: readonly NoteEvent[], layers: Groove['layers']): NoteEvent[] {
  return events.filter((ev) => layers[ev.layer ?? 'chords']);
}

/**
 * Computes every layer's events for one loop (`chords` + `arp` + `bass` + `drums`),
 * quantized and swung, sorted by `timeSec`. Ignores `win.groove.layers` (call `filterLayers` to filter).
 * Returns `[]` when the window produces no chord hits. Pure & deterministic.
 */
export const computeAll: ComputeAll = (win) => {
  const timeline = chordTimeline(win);
  if (timeline.length === 0) return [];

  const chords = computeNotes(win);
  const arp = generateArp(win, timeline);
  const bass = generateBass(win, timeline);
  const drums = generateDrums(win, timeline);

  const all: NoteEvent[] = [...chords, ...arp, ...bass, ...drums];
  all.sort(
    (a, b) =>
      a.timeSec - b.timeSec ||
      LAYER_ORDER[a.layer ?? 'chords'] - LAYER_ORDER[b.layer ?? 'chords'] ||
      a.midi - b.midi ||
      cmpStr(a.paneId, b.paneId),
  );
  return all;
};
