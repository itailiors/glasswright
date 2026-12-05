import { describe, expect, it } from 'vitest';
import { computeAll } from '../../src/band';
import { defaultGroove, periodFor, withGroove } from '../../src/groove';
import {
  MIDI_DRUM_TICKS,
  MIDI_TICKS_PER_QUARTER,
  encodeVlq,
  windowToMidi,
} from '../../src/gallery/midi';
import type { GlassWindow } from '../../src/types';

type ParsedMidiEvent =
  | {
      kind: 'meta';
      absTick: number;
      deltaTick: number;
      metaType: number;
      data: Uint8Array;
      text?: string;
    }
  | {
      kind: 'channel';
      absTick: number;
      deltaTick: number;
      status: number;
      type: number;
      channel: number;
      data1: number;
      data2: number;
    };

type ParsedTrack = {
  trackLength: number;
  events: ParsedMidiEvent[];
  endOfTrackAtEnd: boolean;
  trackName?: string;
};

type ParsedSmf = {
  format: number;
  numTracks: number;
  division: number;
  tracks: ParsedTrack[];
};

const utf8Decoder = new TextDecoder();

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    (bytes[offset + 1] << 16) +
    (bytes[offset + 2] << 8) +
    bytes[offset + 3]
  );
}

function readVlq(bytes: Uint8Array, offset: number): { value: number; nextOffset: number } {
  let value = 0;
  let pos = offset;
  for (let i = 0; i < 4; i++) {
    const b = bytes[pos++];
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) {
      return { value, nextOffset: pos };
    }
  }
  throw new Error('VLQ exceeded 4 bytes');
}

function parseSmf(bytes: Uint8Array): ParsedSmf {
  const headerTag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (headerTag !== 'MThd') throw new Error(`Bad MThd header: ${headerTag}`);
  const headerLen = readUint32BE(bytes, 4);
  if (headerLen !== 6) throw new Error(`Unexpected header length: ${headerLen}`);
  const format = readUint16BE(bytes, 8);
  const numTracks = readUint16BE(bytes, 10);
  const division = readUint16BE(bytes, 12);

  let pos = 14;
  const tracks: ParsedTrack[] = [];

  for (let t = 0; t < numTracks; t++) {
    const trackTag = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    if (trackTag !== 'MTrk') throw new Error(`Bad MTrk header at track ${t}: ${trackTag}`);
    const trackLength = readUint32BE(bytes, pos + 4);
    const trackStart = pos + 8;
    const trackEnd = trackStart + trackLength;
    if (trackEnd > bytes.length) {
      throw new Error(`Track ${t} truncated: expected ${trackEnd}, got ${bytes.length}`);
    }

    let cur = trackStart;
    let absTick = 0;
    const events: ParsedMidiEvent[] = [];

    while (cur < trackEnd) {
      const delta = readVlq(bytes, cur);
      cur = delta.nextOffset;
      absTick += delta.value;
      const status = bytes[cur++];

      if (status === 0xff) {
        const metaType = bytes[cur++];
        const len = readVlq(bytes, cur);
        cur = len.nextOffset;
        const data = bytes.slice(cur, cur + len.value);
        cur += len.value;
        events.push({
          kind: 'meta',
          absTick,
          deltaTick: delta.value,
          metaType,
          data,
          text: metaType === 0x01 || metaType === 0x03 ? utf8Decoder.decode(data) : undefined,
        });
      } else if ((status & 0xf0) === 0x90 || (status & 0xf0) === 0x80) {
        const data1 = bytes[cur++];
        const data2 = bytes[cur++];
        events.push({
          kind: 'channel',
          absTick,
          deltaTick: delta.value,
          status,
          type: status & 0xf0,
          channel: status & 0x0f,
          data1,
          data2,
        });
      } else {
        throw new Error(`Unsupported status byte 0x${status.toString(16)}`);
      }
    }

    const last = events[events.length - 1];
    const endOfTrackAtEnd =
      Boolean(last && last.kind === 'meta' && last.metaType === 0x2f && last.data.length === 0);
    const nameMeta = events.find(
      (e): e is Extract<ParsedMidiEvent, { kind: 'meta' }> => e.kind === 'meta' && e.metaType === 0x03,
    );

    tracks.push({
      trackLength,
      events,
      endOfTrackAtEnd,
      trackName: nameMeta?.text,
    });
    pos = trackEnd;
  }

  if (pos !== bytes.length) {
    throw new Error(`Trailing bytes after tracks: expected ${pos}, got ${bytes.length}`);
  }

  return {
    format,
    numTracks,
    division,
    tracks,
  };
}

function makeSampleWindow(groove = defaultGroove()): GlassWindow {
  return withGroove(
    {
      version: 1,
      scale: 'major',
      root: 60,
      richness: 'seventh',
      ray: { periodSec: periodFor(groove), angle: 0 },
      groove,
      panes: [
        {
          id: 'p-left',
          colorId: 'c0', // Cmaj7
          points: [
            { x: 0.1, y: 0.2 },
            { x: 0.3, y: 0.2 },
            { x: 0.3, y: 0.6 },
            { x: 0.1, y: 0.6 },
          ],
        },
        {
          id: 'p-right',
          colorId: 'c4', // G7
          points: [
            { x: 0.6, y: 0.2 },
            { x: 0.85, y: 0.2 },
            { x: 0.85, y: 0.6 },
            { x: 0.6, y: 0.6 },
          ],
        },
      ],
    },
    groove,
  );
}

describe('multi-track format 1 midi export', () => {
  it('encodes VLQ boundary edge cases accurately (0, 127, 128, 16383, 16384)', () => {
    const cases: Array<[number, number[]]> = [
      [0, [0x00]],
      [127, [0x7f]],
      [128, [0x81, 0x00]],
      [16383, [0xff, 0x7f]],
      [16384, [0x81, 0x80, 0x00]],
    ];

    for (const [val, expected] of cases) {
      const encoded = encodeVlq(val);
      expect(encoded).toEqual(expected);
      const decoded = readVlq(new Uint8Array(encoded), 0);
      expect(decoded.value).toBe(val);
      expect(decoded.nextOffset).toBe(encoded.length);
    }
  });

  it('round-trips a GlassWindow through Format 1 MIDI with conductor + 4 band tracks', () => {
    const win = makeSampleWindow(defaultGroove('lofi')); // 82 BPM, 4 bars
    const allEvents = computeAll(win);
    const loops = 2;
    const bytes = windowToMidi(win, { loops });
    const parsed = parseSmf(bytes);

    expect(parsed.format).toBe(1);
    expect(parsed.numTracks).toBe(5);
    expect(parsed.division).toBe(MIDI_TICKS_PER_QUARTER);
    expect(parsed.tracks.every((t) => t.endOfTrackAtEnd)).toBe(true);
    expect(parsed.tracks.map((t) => t.trackName)).toEqual([
      'Glasswright',
      'Chords',
      'Arp',
      'Bass',
      'Drums',
    ]);

    // Conductor track checks
    const conductor = parsed.tracks[0];
    expect(conductor.events.filter((e) => e.kind === 'channel')).toHaveLength(0);
    const metas = conductor.events.filter(
      (e): e is Extract<ParsedMidiEvent, { kind: 'meta' }> => e.kind === 'meta',
    );
    const tempo = metas.find((m) => m.metaType === 0x51);
    expect(tempo).toBeDefined();
    const usPerQuarter = (tempo!.data[0] << 16) | (tempo!.data[1] << 8) | tempo!.data[2];
    expect(usPerQuarter).toBe(Math.round(60_000_000 / win.groove.bpm));

    const timeSig = metas.find((m) => m.metaType === 0x58);
    expect(timeSig).toBeDefined();
    expect(Array.from(timeSig!.data)).toEqual([0x04, 0x02, 0x18, 0x08]);

    const textMeta = metas.find((m) => m.metaType === 0x01);
    expect(textMeta?.text).toContain('Lo-fi');
    expect(textMeta?.text).toContain('C Major');
    expect(textMeta?.text).toContain('Cmaj7');
    expect(textMeta?.text).toContain('G7');
    expect(textMeta!.text!.indexOf('Cmaj7')).toBeLessThan(textMeta!.text!.indexOf('G7'));

    // Per-track channels, note counts, and timing
    const expectedLayers = [
      { layer: 'chords' as const, trackIdx: 1, channel: 0 },
      { layer: 'arp' as const, trackIdx: 2, channel: 1 },
      { layer: 'bass' as const, trackIdx: 3, channel: 2 },
      { layer: 'drums' as const, trackIdx: 4, channel: 9 },
    ];

    const ticksPerSec = (win.groove.bpm / 60) * MIDI_TICKS_PER_QUARTER;
    const periodTicks = Math.round(periodFor(win.groove) * ticksPerSec);

    for (const { layer, trackIdx, channel } of expectedLayers) {
      const layerEvents = allEvents.filter((e) => (e.layer ?? 'chords') === layer);
      const track = parsed.tracks[trackIdx];
      const channelEvents = track.events.filter(
        (e): e is Extract<ParsedMidiEvent, { kind: 'channel' }> => e.kind === 'channel',
      );
      const noteOns = channelEvents.filter((e) => e.type === 0x90);
      const noteOffs = channelEvents.filter((e) => e.type === 0x80);

      expect(layerEvents.length).toBeGreaterThan(0);
      expect(noteOns.length).toBe(layerEvents.length * loops);
      expect(noteOffs.length).toBe(layerEvents.length * loops);

      for (const ev of channelEvents) {
        expect(ev.channel).toBe(channel);
        expect(ev.deltaTick).toBeGreaterThanOrEqual(0);
        if (ev.type === 0x90) {
          expect(ev.data2).toBeGreaterThanOrEqual(1);
          expect(ev.data2).toBeLessThanOrEqual(127);
        }
      }

      // Check loop 0 & loop 1 exact period offset
      const firstEv = layerEvents[0];
      const expectedStart0 = Math.round(firstEv.timeSec * ticksPerSec);
      const expectedStart1 = periodTicks + expectedStart0;
      const expectedDur =
        layer === 'drums' ? MIDI_DRUM_TICKS : Math.max(1, Math.round(firstEv.durationSec * ticksPerSec));

      expect(
        noteOns.some((n) => n.absTick === expectedStart0 && n.data1 === firstEv.midi),
      ).toBe(true);
      expect(
        noteOns.some((n) => n.absTick === expectedStart1 && n.data1 === firstEv.midi),
      ).toBe(true);
      expect(
        noteOffs.some((n) => n.absTick === expectedStart0 + expectedDur && n.data1 === firstEv.midi),
      ).toBe(true);
    }

    // Drums track contains GM drum note numbers on channel 9
    const drumOns = parsed.tracks[4].events.filter(
      (e): e is Extract<ParsedMidiEvent, { kind: 'channel' }> =>
        e.kind === 'channel' && e.type === 0x90,
    );
    const drumMidis = new Set(drumOns.map((d) => d.data1));
    expect(drumMidis.has(36)).toBe(true); // GM kick
  });

  it('respects alternate BPM/bars and is byte-for-byte deterministic', () => {
    const house = defaultGroove('house'); // 122 BPM
    const win = makeSampleWindow({ ...house, bars: 2 });
    const bytesA = windowToMidi(win);
    const bytesB = windowToMidi(win);
    expect(bytesA).toEqual(bytesB);

    const parsed = parseSmf(bytesA);
    const tempo = parsed.tracks[0].events.find(
      (e): e is Extract<ParsedMidiEvent, { kind: 'meta' }> => e.kind === 'meta' && e.metaType === 0x51,
    );
    const usPerQuarter = (tempo!.data[0] << 16) | (tempo!.data[1] << 8) | tempo!.data[2];
    expect(usPerQuarter).toBe(Math.round(60_000_000 / 122));
  });

  it('omits tracks for muted layers and exports conductor-only when all layers off or window empty', () => {
    const base = defaultGroove('lofi');
    const noDrumsWin = makeSampleWindow({
      ...base,
      layers: { chords: true, arp: true, bass: true, drums: false },
    });
    const parsedNoDrums = parseSmf(windowToMidi(noDrumsWin, { loops: 1 }));
    expect(parsedNoDrums.numTracks).toBe(4);
    expect(parsedNoDrums.tracks.map((t) => t.trackName)).toEqual([
      'Glasswright',
      'Chords',
      'Arp',
      'Bass',
    ]);
    expect(
      parsedNoDrums.tracks.some((t) =>
        t.events.some((e) => e.kind === 'channel' && e.channel === 9),
      ),
    ).toBe(false);

    const chordsOnlyWin = makeSampleWindow({
      ...base,
      layers: { chords: true, arp: false, bass: false, drums: false },
    });
    const parsedChordsOnly = parseSmf(windowToMidi(chordsOnlyWin));
    expect(parsedChordsOnly.numTracks).toBe(2);
    expect(parsedChordsOnly.tracks.map((t) => t.trackName)).toEqual(['Glasswright', 'Chords']);

    const allMutedWin = makeSampleWindow({
      ...base,
      layers: { chords: false, arp: false, bass: false, drums: false },
    });
    const parsedMuted = parseSmf(windowToMidi(allMutedWin));
    expect(parsedMuted.numTracks).toBe(1);
    expect(parsedMuted.tracks[0].trackName).toBe('Glasswright');

    const emptyWin: GlassWindow = {
      version: 1,
      scale: 'minor',
      root: 62,
      richness: 'triad',
      ray: { periodSec: periodFor(base), angle: 0 },
      groove: base,
      panes: [],
    };
    const emptyParsed = parseSmf(windowToMidi(emptyWin));
    expect(emptyParsed.numTracks).toBe(1);
    expect(emptyParsed.tracks[0].endOfTrackAtEnd).toBe(true);
    const emptyTextMeta = emptyParsed.tracks[0].events.find(
      (e): e is Extract<ParsedMidiEvent, { kind: 'meta' }> =>
        e.kind === 'meta' && e.metaType === 0x01,
    );
    expect(emptyTextMeta?.text).toContain('D Minor');
    expect(emptyTextMeta?.text).toContain('Empty window');
  });

  it('orders Note Off before Note On when sharing the exact same tick', () => {
    const groove = defaultGroove('house'); // chordStyle: 'block' -> empty Arp track omitted
    const win = makeSampleWindow(groove);
    const parsed = parseSmf(windowToMidi(win, { loops: 2 }));
    expect(parsed.tracks.some((t) => t.trackName === 'Arp')).toBe(false);
    const drumTrack = parsed.tracks.find((t) => t.trackName === 'Drums');
    expect(drumTrack).toBeDefined();
    for (const track of parsed.tracks) {
      const channelEvs = track.events.filter(
        (e): e is Extract<ParsedMidiEvent, { kind: 'channel' }> => e.kind === 'channel',
      );
      for (let i = 1; i < channelEvs.length; i++) {
        if (
          channelEvs[i].absTick === channelEvs[i - 1].absTick &&
          channelEvs[i].data1 === channelEvs[i - 1].data1
        ) {
          expect(channelEvs[i - 1].type).toBe(0x80);
        }
      }
    }
  });
});
