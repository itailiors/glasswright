import { describe, expect, it } from 'vitest';
import {
  ARP_MAX_MIDI,
  ARP_MIN_MIDI,
  BASS_MAX_MIDI,
  BASS_MIN_MIDI,
  chordTimeline,
  computeAll,
  filterLayers,
  generateBass,
  stepTime,
} from '../../src/band';
import { MODES, RICHNESS_LEVELS } from '../../src/engine';
import {
  CHORD_STYLE_IDS,
  STYLE_IDS,
  defaultGroove,
  periodFor,
} from '../../src/groove';
import { PALETTE } from '../../src/palette';
import type { GlassWindow, Groove, Pane, Point, ScaleId } from '../../src/types';

function makeRectPane(id: string, colorId: string, x0: number, x1: number, y0 = 0.2, y1 = 0.7): Pane {
  return {
    id,
    colorId,
    points: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  };
}

function makeSampleWindow(grooveOverride?: Partial<Groove>, panesOverride?: Pane[]): GlassWindow {
  const base = defaultGroove(grooveOverride?.style ?? 'lofi');
  const groove: Groove = {
    ...base,
    ...grooveOverride,
    layers: grooveOverride?.layers ?? base.layers,
  };
  const panes = panesOverride ?? [
    makeRectPane('p0', 'c1', 0.02, 0.22), // ii9
    makeRectPane('p1', 'c4', 0.27, 0.47), // V9
    makeRectPane('p2', 'c0', 0.52, 0.72), // Imaj9
    makeRectPane('p3', 'c5', 0.77, 0.96), // vi9
  ];
  return {
    version: 1,
    panes,
    scale: 'major',
    root: 60,
    richness: 'ninth',
    groove,
    ray: { periodSec: periodFor(groove), angle: 0 },
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('band: core invariants, determinism, layers, and velocities', () => {
  it('returns [] for an empty window', () => {
    expect(computeAll(makeSampleWindow({}, []))).toEqual([]);
  });

  it('ignores groove.layers in computeAll and filters cleanly with filterLayers', () => {
    const winAllOn = makeSampleWindow({
      style: 'lofi',
      chordStyle: 'broken',
      layers: { chords: true, arp: true, bass: true, drums: true },
    });
    const winAllOff = makeSampleWindow({
      style: 'lofi',
      chordStyle: 'broken',
      layers: { chords: false, arp: false, bass: false, drums: false },
    });

    const eventsOn = computeAll(winAllOn);
    const eventsOff = computeAll(winAllOff);
    expect(eventsOff).toEqual(eventsOn);
    expect(eventsOn.length).toBeGreaterThan(20);

    const layersSeen = new Set(eventsOn.map((e) => e.layer));
    expect(layersSeen).toEqual(new Set(['chords', 'arp', 'bass', 'drums']));

    const bassOnly = filterLayers(eventsOn, { chords: false, arp: false, bass: true, drums: false });
    expect(bassOnly.length).toBeGreaterThan(0);
    expect(bassOnly.every((e) => e.layer === 'bass')).toBe(true);

    expect(filterLayers(eventsOn, winAllOff.groove.layers)).toEqual([]);
  });

  it('enforces layer voices, MIDI ranges, and velocity bands (drums 0.5..0.95 kick strongest, bass 0.7..0.9, arp 0.35..0.6)', () => {
    for (const style of STYLE_IDS) {
      for (const feel of [0, 1, 2, 3] as const) {
        const win = makeSampleWindow({ style, feel, chordStyle: 'arpUp' });
        const events = computeAll(win);
        const period = periodFor(win.groove);

        const drums = events.filter((e) => e.layer === 'drums');
        const bass = events.filter((e) => e.layer === 'bass');
        const arp = events.filter((e) => e.layer === 'arp');

        for (const ev of events) {
          expect(Number.isFinite(ev.timeSec)).toBe(true);
          expect(Number.isFinite(ev.durationSec)).toBe(true);
          expect(Number.isFinite(ev.velocity)).toBe(true);
          expect(ev.timeSec).toBeGreaterThanOrEqual(0);
          expect(ev.timeSec).toBeLessThan(period);
        }

        if (style === 'ambient') {
          expect(drums).toHaveLength(0);
          expect(bass.length).toBeGreaterThan(0);
          expect(arp.every((e) => e.voice === 'bell')).toBe(true);
        } else {
          expect(drums.length).toBeGreaterThan(0);
          const kicks = drums.filter((d) => d.voice === 'kick');
          const nonKicks = drums.filter((d) => d.voice !== 'kick');
          const maxKickVel = Math.max(...kicks.map((d) => d.velocity));
          const maxOtherVel = Math.max(...nonKicks.map((d) => d.velocity));
          expect(maxKickVel).toBeGreaterThan(maxOtherVel);
        }

        for (const d of drums) {
          expect(d.velocity).toBeGreaterThanOrEqual(0.5);
          expect(d.velocity).toBeLessThanOrEqual(0.95);
        }
        for (const b of bass) {
          expect(b.voice).toBe('sub');
          expect(b.midi).toBeGreaterThanOrEqual(BASS_MIN_MIDI);
          expect(b.midi).toBeLessThanOrEqual(BASS_MAX_MIDI);
          expect(b.velocity).toBeGreaterThanOrEqual(0.7);
          expect(b.velocity).toBeLessThanOrEqual(0.9);
        }
        for (const a of arp) {
          expect(a.midi).toBeGreaterThanOrEqual(ARP_MIN_MIDI);
          expect(a.midi).toBeLessThanOrEqual(ARP_MAX_MIDI);
          expect(a.velocity).toBeGreaterThanOrEqual(0.35);
          expect(a.velocity).toBeLessThanOrEqual(0.6);
        }
      }
    }
  });

  it('produces different event lists across all 4 feels (0..3) for Lo-fi and House', () => {
    for (const style of ['lofi', 'house'] as const) {
      const lists = ([0, 1, 2, 3] as const).map((feel) =>
        JSON.stringify(computeAll(makeSampleWindow({ style, feel, chordStyle: 'arpUp' }))),
      );
      expect(new Set(lists).size).toBe(4);
    }
  });

  it('produces zero arp events when chordStyle is block, and uses expected arp voices for non-block styles', () => {
    const blockEvents = computeAll(makeSampleWindow({ style: 'house', chordStyle: 'block' }));
    expect(blockEvents.some((e) => e.layer === 'arp')).toBe(false);

    const expectedVoices: Record<string, string> = {
      lofi: 'rhodes',
      neosoul: 'rhodes',
      house: 'pluck',
      pop: 'pluck',
      trap: 'pluck',
      ambient: 'bell',
    };
    for (const style of STYLE_IDS) {
      const evs = computeAll(makeSampleWindow({ style, chordStyle: 'outsideIn' }));
      const arp = evs.filter((e) => e.layer === 'arp');
      expect(arp.length).toBeGreaterThan(0);
      expect(arp.every((e) => e.voice === expectedVoices[style])).toBe(true);
    }
  });

  it('matches Lo-fi feel 0 (Dusty) kick/snare step placement and House feel 0 (Classic) 4-on-floor placement', () => {
    // Lo-fi feel 0 bar 0: kicks on steps 0, 10; snares on steps 4, 9, 12, 15
    const lofiWin = makeSampleWindow({ style: 'lofi', feel: 0, bars: 2, humanize: 1 });
    const lofiDrums = computeAll(lofiWin).filter((e) => e.layer === 'drums');
    const bar0End = stepTime(lofiWin.groove, 16);
    const lofiBar0 = lofiDrums.filter((d) => d.timeSec < bar0End - 0.01);

    const bar0Kicks = lofiBar0.filter((d) => d.voice === 'kick');
    expect(bar0Kicks).toHaveLength(2);
    expect(Math.abs(bar0Kicks[0].timeSec - stepTime(lofiWin.groove, 0))).toBeLessThanOrEqual(0.0061);
    expect(Math.abs(bar0Kicks[1].timeSec - stepTime(lofiWin.groove, 10))).toBeLessThanOrEqual(0.0061);

    const bar0Snares = lofiBar0.filter((d) => d.voice === 'snare');
    expect(bar0Snares).toHaveLength(4);
    for (const [idx, step] of [4, 9, 12, 15].entries()) {
      expect(Math.abs(bar0Snares[idx].timeSec - stepTime(lofiWin.groove, step))).toBeLessThanOrEqual(0.0061);
    }

    // House feel 0 bar 0: 4-on-floor kicks on steps 0, 4, 8, 12; claps on 4, 12; open hats (46) on 2, 6, 10, 14
    const houseWin = makeSampleWindow({ style: 'house', feel: 0, bars: 2, humanize: 1 });
    const houseDrums = computeAll(houseWin).filter((e) => e.layer === 'drums');
    const houseBar0End = stepTime(houseWin.groove, 16);
    const houseBar0 = houseDrums.filter((d) => d.timeSec < houseBar0End - 0.01);

    const hKicks = houseBar0.filter((d) => d.voice === 'kick');
    expect(hKicks).toHaveLength(4);
    for (const [idx, step] of [0, 4, 8, 12].entries()) {
      expect(Math.abs(hKicks[idx].timeSec - stepTime(houseWin.groove, step))).toBeLessThanOrEqual(0.0061);
    }

    const hClaps = houseBar0.filter((d) => d.voice === 'clap');
    expect(hClaps).toHaveLength(2);
    expect(Math.abs(hClaps[0].timeSec - stepTime(houseWin.groove, 4))).toBeLessThanOrEqual(0.0061);
    expect(Math.abs(hClaps[1].timeSec - stepTime(houseWin.groove, 12))).toBeLessThanOrEqual(0.0061);

    const hOpenHats = houseBar0.filter((d) => d.voice === 'hat' && d.midi === 46);
    expect(hOpenHats).toHaveLength(4);
  });

  it('truncates bass notes that would straddle a slot chord change', () => {
    // Two different chords in bar 0: slot 0 (c0) and slot 1 (c4).
    // Lo-fi bass step 0 has gateSteps=6 (ends before slot 1).
    // Ambient feel 0 bass step 0 has gateSteps=14 (would cross slot 1 at step 8!), so it must end at slot 1 start.
    const win = makeSampleWindow(
      { style: 'ambient', feel: 0, bars: 2 },
      [
        makeRectPane('a', 'c0', 0.02, 0.2),
        makeRectPane('b', 'c4', 0.27, 0.45),
      ],
    );
    const tl = chordTimeline(win);
    expect(tl[0].chord.symbol).not.toBe(tl[1].chord.symbol);

    const bass = generateBass(win, tl);
    expect(bass.length).toBeGreaterThan(0);
    const firstBass = bass[0];
    expect(firstBass.timeSec + firstBass.durationSec).toBeLessThanOrEqual(tl[1].startSec + 1e-9);
  });

  it('produces bass MIDI strictly in 28..48 for every mode x root 36..84 x style x feel', () => {
    const modes = Object.keys(MODES) as ScaleId[];
    const basePanes = [
      makeRectPane('p0', 'c0', 0.02, 0.22),
      makeRectPane('p1', 'c1', 0.27, 0.47),
      makeRectPane('p2', 'c4', 0.52, 0.72),
      makeRectPane('p3', 'c7', 0.77, 0.95),
    ];

    for (const scale of modes) {
      for (let root = 36; root <= 84; root++) {
        const refWin = makeSampleWindow({ style: 'lofi', bars: 2 }, basePanes);
        refWin.scale = scale;
        refWin.root = root;
        const tl = chordTimeline(refWin);

        for (const style of STYLE_IDS) {
          for (const feel of [0, 1, 2, 3] as const) {
            const w: GlassWindow = {
              ...refWin,
              groove: { ...refWin.groove, style, feel },
            };
            const bass = generateBass(w, tl);
            expect(bass.length).toBeGreaterThan(0);
            for (const b of bass) {
              expect(b.midi).toBeGreaterThanOrEqual(BASS_MIN_MIDI);
              expect(b.midi).toBeLessThanOrEqual(BASS_MAX_MIDI);
              expect(Number.isInteger(b.midi)).toBe(true);
            }
          }
        }
      }
    }
  });

  it('produces period-consistent times for 2 and 4 bars at BPM 60, 82, 122, and 160', () => {
    for (const bars of [2, 4] as const) {
      for (const bpm of [60, 82, 122, 160]) {
        const win = makeSampleWindow({ style: 'lofi', bpm, bars, chordStyle: 'broken' });
        const period = periodFor(win.groove);
        const events = computeAll(win);
        expect(events.length).toBeGreaterThan(0);
        for (const ev of events) {
          expect(ev.timeSec).toBeGreaterThanOrEqual(0);
          expect(ev.timeSec).toBeLessThan(period);
        }
        // Last drum or arp or bass event should lie in the final bar `[period * (bars - 1) / bars, period)`
        const lastBarStart = (period * (bars - 1)) / bars;
        expect(events[events.length - 1].timeSec).toBeGreaterThanOrEqual(lastBarStart);
      }
    }
  });
});

describe('band: property-style test over 200 seeded random windows', () => {
  const scales = Object.keys(MODES) as ScaleId[];

  it('produces valid, finite, deterministic, sorted, in-range NoteEvents across 200 seeded windows', () => {
    const rand = mulberry32(0xba11d00d);

    for (let w = 0; w < 200; w++) {
      const style = STYLE_IDS[Math.floor(rand() * STYLE_IDS.length)];
      const bpm = 60 + Math.floor(rand() * 101);
      const bars: 2 | 4 = rand() < 0.5 ? 2 : 4;
      const chordStyle = CHORD_STYLE_IDS[Math.floor(rand() * CHORD_STYLE_IDS.length)];
      const feel = Math.floor(rand() * 4) as 0 | 1 | 2 | 3;
      const humanize = Math.floor(rand() * 100000);

      const groove: Groove = {
        style,
        bpm,
        bars,
        layers: {
          chords: rand() > 0.3,
          arp: rand() > 0.3,
          bass: rand() > 0.3,
          drums: rand() > 0.3,
        },
        chordStyle,
        feel,
        humanize,
      };

      const period = periodFor(groove);
      const angle = (rand() * 2 - 1) * Math.PI;
      const scale = scales[Math.floor(rand() * scales.length)];
      const richness = RICHNESS_LEVELS[Math.floor(rand() * RICHNESS_LEVELS.length)];
      const root = 36 + Math.floor(rand() * 49);

      const paneCount = 1 + Math.floor(rand() * 12);
      const panes: Pane[] = [];
      for (let p = 0; p < paneCount; p++) {
        const cx = 0.12 + rand() * 0.76;
        const cy = 0.12 + rand() * 0.76;
        const maxR = Math.min(cx, 1 - cx, cy, 1 - cy, 0.22);
        const verts = 3 + Math.floor(rand() * 6);
        const baseA = rand() * Math.PI * 2;
        const points: Point[] = [];
        for (let v = 0; v < verts; v++) {
          const theta = baseA + (v * 2 * Math.PI) / verts;
          const r = maxR * (0.4 + 0.6 * rand());
          points.push({ x: cx + r * Math.cos(theta), y: cy + r * Math.sin(theta) });
        }
        const color = PALETTE[Math.floor(rand() * PALETTE.length)];
        panes.push({ id: `bw_${w}_${p}`, colorId: color.id, points });
      }

      const win: GlassWindow = {
        version: 1,
        panes,
        scale,
        root,
        richness,
        groove,
        ray: { periodSec: period, angle },
      };

      const events = computeAll(win);
      expect(computeAll(win)).toEqual(events);
      expect(events.length).toBeGreaterThan(0);

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        expect(Number.isFinite(ev.timeSec)).toBe(true);
        expect(Number.isFinite(ev.durationSec)).toBe(true);
        expect(Number.isFinite(ev.midi)).toBe(true);
        expect(Number.isFinite(ev.velocity)).toBe(true);
        expect(ev.timeSec).toBeGreaterThanOrEqual(0);
        expect(ev.timeSec).toBeLessThan(period);
        expect(ev.durationSec).toBeGreaterThan(0);
        expect(Number.isInteger(ev.midi)).toBe(true);
        expect(ev.velocity).toBeGreaterThan(0);
        expect(ev.velocity).toBeLessThanOrEqual(1);
        expect(['chords', 'arp', 'bass', 'drums']).toContain(ev.layer);
        if (i > 0) {
          expect(ev.timeSec).toBeGreaterThanOrEqual(events[i - 1].timeSec);
        }
      }
    }
  });
});
