import { computeAll, filterLayers } from '../band';
import { normalizeGroove, periodFor, STYLES } from '../groove';
import type { GlassWindow, Layer, NoteEvent, ScaleId } from '../types';
import { formatKeyName, windowChordsInTimeOrder } from './chords';

export const MIDI_TICKS_PER_QUARTER = 480;
export const MIDI_DRUM_TICKS = 60;

export type WindowToMidiOptions = {
  loops?: number;
};

const MODE_DISPLAY_NAMES: Record<ScaleId, string> = {
  major: 'Major',
  minor: 'Minor',
  dorian: 'Dorian',
  lydian: 'Lydian',
  mixolydian: 'Mixolydian',
  phrygian: 'Phrygian',
};

type LayerTrackSpec = {
  layer: Layer;
  name: string;
  channel: number;
};

const LAYER_TRACK_SPECS: readonly LayerTrackSpec[] = [
  { layer: 'chords', name: 'Chords', channel: 0 },
  { layer: 'arp', name: 'Arp', channel: 1 },
  { layer: 'bass', name: 'Bass', channel: 2 },
  { layer: 'drums', name: 'Drums', channel: 9 },
];

const utf8Encoder = new TextEncoder();

type RawMidiEvent = {
  tick: number;
  order: number;
  noteKey: number;
  seq: number;
  bytes: number[];
};

/**
 * Encodes a non-negative integer as a MIDI Variable-Length Quantity (VLQ).
 */
export function encodeVlq(value: number): number[] {
  let v = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  const bytes = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.reverse();
  return bytes;
}

function pushUint32BE(out: number[], value: number): void {
  const v = value >>> 0;
  out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function pushUint16BE(out: number[], value: number): void {
  const v = value & 0xffff;
  out.push((v >>> 8) & 0xff, v & 0xff);
}

function metaTextEvent(metaType: number, text: string): number[] {
  const encoded = utf8Encoder.encode(text);
  const lenBytes = encodeVlq(encoded.length);
  const out = [0xff, metaType & 0x7f, ...lenBytes];
  for (let i = 0; i < encoded.length; i++) {
    out.push(encoded[i]);
  }
  return out;
}

function serializeTrackEvents(events: RawMidiEvent[]): number[] {
  events.sort(
    (a, b) =>
      a.tick - b.tick || a.order - b.order || a.noteKey - b.noteKey || a.seq - b.seq,
  );

  const trackBytes: number[] = [];
  let prevTick = 0;
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = ev.tick;
    const vlq = encodeVlq(delta);
    for (let j = 0; j < vlq.length; j++) {
      trackBytes.push(vlq[j]);
    }
    for (let j = 0; j < ev.bytes.length; j++) {
      trackBytes.push(ev.bytes[j]);
    }
  }

  // End of Track meta event (delta 0, 0xFF 0x2F 0x00)
  trackBytes.push(0x00, 0xff, 0x2f, 0x00);
  return trackBytes;
}

function buildConductorTrack(
  win: GlassWindow,
  bpm: number,
  styleName: string,
): number[] {
  const usPerQuarter = Math.round(60_000_000 / bpm);
  const keyName = formatKeyName(win?.root ?? 60);
  const modeName = MODE_DISPLAY_NAMES[win?.scale] ?? String(win?.scale ?? 'Major');
  const chords = windowChordsInTimeOrder(win);
  const chordText =
    chords.length > 0
      ? chords.map((c) => `${c.name} (${c.symbol})`).join(' - ')
      : 'Empty window';
  const summaryText = `${styleName} ${bpm} BPM | ${keyName} ${modeName} | ${chordText}`;

  const events: RawMidiEvent[] = [];
  let seq = 0;

  events.push({
    tick: 0,
    order: 0,
    noteKey: 0,
    seq: seq++,
    bytes: metaTextEvent(0x03, 'Glasswright'),
  });

  events.push({
    tick: 0,
    order: 0,
    noteKey: 1,
    seq: seq++,
    bytes: [
      0xff,
      0x51,
      0x03,
      (usPerQuarter >>> 16) & 0xff,
      (usPerQuarter >>> 8) & 0xff,
      usPerQuarter & 0xff,
    ],
  });

  // 4/4 time signature: nn=4, dd=2 (2^2 = 4), cc=24 MIDI clocks/metronome click, bb=8 thirty-second notes/quarter
  events.push({
    tick: 0,
    order: 0,
    noteKey: 2,
    seq: seq++,
    bytes: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08],
  });

  events.push({
    tick: 0,
    order: 0,
    noteKey: 3,
    seq: seq++,
    bytes: metaTextEvent(0x01, summaryText),
  });

  return serializeTrackEvents(events);
}

function buildLayerTrack(
  spec: LayerTrackSpec,
  eventsForLayer: readonly NoteEvent[],
  loops: number,
  ticksPerSec: number,
  periodTicks: number,
): number[] {
  const events: RawMidiEvent[] = [];
  let seq = 0;

  events.push({
    tick: 0,
    order: 0,
    noteKey: 0,
    seq: seq++,
    bytes: metaTextEvent(0x03, spec.name),
  });

  const noteOnStatus = 0x90 | (spec.channel & 0x0f);
  const noteOffStatus = 0x80 | (spec.channel & 0x0f);
  const isDrums = spec.layer === 'drums';

  type Placed = { start: number; end: number; note: number; velocity: number };
  const placed: Placed[] = [];
  for (let loopIdx = 0; loopIdx < loops; loopIdx++) {
    const loopOffsetTicks = loopIdx * periodTicks;
    const loopEndTicks = (loopIdx + 1) * periodTicks;
    for (let i = 0; i < eventsForLayer.length; i++) {
      const ev = eventsForLayer[i];
      const startTick = loopOffsetTicks + Math.max(0, Math.round(ev.timeSec * ticksPerSec));
      const durTicks = isDrums
        ? MIDI_DRUM_TICKS
        : Math.max(1, Math.round(ev.durationSec * ticksPerSec));
      // Tails never run past the end of the loop they belong to.
      const endTick = Math.max(startTick + 1, Math.min(startTick + durTicks, loopEndTicks));
      placed.push({
        start: startTick,
        end: endTick,
        note: Math.min(127, Math.max(0, Math.round(ev.midi))),
        velocity: Math.min(127, Math.max(1, Math.round(ev.velocity * 127))),
      });
    }
  }

  // The same pitch must never overlap itself (NoteOn, NoteOn, NoteOff, NoteOff truncates notes in DAWs).
  placed.sort((a, b) => a.start - b.start || a.note - b.note);
  const lastByPitch = new Map<number, Placed>();
  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    const prev = lastByPitch.get(p.note);
    if (prev && prev.end > p.start) prev.end = Math.max(prev.start + 1, p.start);
    lastByPitch.set(p.note, p);
  }

  for (let i = 0; i < placed.length; i++) {
    const p = placed[i];
    events.push({
      tick: p.start,
      order: 2,
      noteKey: p.note,
      seq: seq++,
      bytes: [noteOnStatus, p.note, p.velocity],
    });
    events.push({
      tick: p.end,
      order: 1,
      noteKey: p.note,
      seq: seq++,
      bytes: [noteOffStatus, p.note, 0],
    });
  }

  return serializeTrackEvents(events);
}

/**
 * Converts a `GlassWindow` into a Standard MIDI File (Format 1, 480 TPQ, window BPM):
 * - Track 0 (Conductor): track name `'Glasswright'`, tempo meta, 4/4 time signature, and style/key/chords text meta.
 * - Track 1 (`Chords`, ch 0), Track 2 (`Arp`, ch 1), Track 3 (`Bass`, ch 2), Track 4 (`Drums`, ch 9).
 * Muted or empty tracks are omitted. Repeats the loop `loops` times (default 2).
 */
export function windowToMidi(
  win: GlassWindow,
  opts: WindowToMidiOptions = {},
): Uint8Array<ArrayBuffer> {
  const loops = Math.max(1, Math.floor(Number.isFinite(opts.loops) ? (opts.loops as number) : 2));
  const groove = normalizeGroove(win?.groove);
  const bpm = groove.bpm;
  const styleName = STYLES[groove.style]?.name ?? groove.style;
  const ticksPerSec = (bpm / 60) * MIDI_TICKS_PER_QUARTER;
  const periodTicks = Math.round(periodFor(groove) * ticksPerSec);

  const tracks: number[][] = [buildConductorTrack(win, bpm, styleName)];

  const activeEvents = filterLayers(computeAll(win), groove.layers);
  const grouped: Record<Layer, NoteEvent[]> = {
    chords: [],
    arp: [],
    bass: [],
    drums: [],
  };
  for (let i = 0; i < activeEvents.length; i++) {
    const ev = activeEvents[i];
    grouped[ev.layer ?? 'chords'].push(ev);
  }

  for (let i = 0; i < LAYER_TRACK_SPECS.length; i++) {
    const spec = LAYER_TRACK_SPECS[i];
    if (!groove.layers[spec.layer]) continue;
    const layerEvents = grouped[spec.layer];
    if (layerEvents.length === 0) continue;
    tracks.push(buildLayerTrack(spec, layerEvents, loops, ticksPerSec, periodTicks));
  }

  const fileBytes: number[] = [];
  // MThd header chunk
  fileBytes.push(0x4d, 0x54, 0x68, 0x64);
  pushUint32BE(fileBytes, 6);
  pushUint16BE(fileBytes, 1); // format 1
  pushUint16BE(fileBytes, tracks.length);
  pushUint16BE(fileBytes, MIDI_TICKS_PER_QUARTER);

  // MTrk chunks
  for (let i = 0; i < tracks.length; i++) {
    const trackBytes = tracks[i];
    fileBytes.push(0x4d, 0x54, 0x72, 0x6b);
    pushUint32BE(fileBytes, trackBytes.length);
    for (let j = 0; j < trackBytes.length; j++) {
      fileBytes.push(trackBytes[j]);
    }
  }

  const out = new Uint8Array(new ArrayBuffer(fileBytes.length));
  out.set(fileBytes);
  return out;
}

/**
 * Packages `windowToMidi` bytes into an `audio/midi` Blob.
 */
export function midiBlobForWindow(win: GlassWindow, opts?: WindowToMidiOptions): Blob {
  return new Blob([windowToMidi(win, opts)], { type: 'audio/midi' });
}

/**
 * Triggers a browser download for `blob` under filename `name`.
 * Safe no-op returning `false` in non-DOM environments.
 */
export function downloadBlob(name: string, blob: Blob): boolean {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return false;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  link.style.display = 'none';

  const parent = document.body ?? document.documentElement;
  if (parent) {
    parent.appendChild(link);
  }
  link.click();
  if (link.parentNode) {
    link.parentNode.removeChild(link);
  }

  setTimeout(() => {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }, 1000);

  return true;
}
