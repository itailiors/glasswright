import { describe, expect, it } from 'vitest';
import { snapToStep } from '../../src/band';
import {
  CLUSTER_WINDOW_SEC,
  MODES,
  RICHNESS_LEVELS,
  STRUM_STEP_SEC,
  VOICING_MAX_MIDI,
  VOICING_MIN_MIDI,
  computeChordHits,
  computeNotes,
  litAt,
  windowIsValid,
} from '../../src/engine';
import {
  CHORD_STYLE_IDS,
  STYLE_IDS,
  defaultGroove,
  periodFor,
} from '../../src/groove';
import { PALETTE } from '../../src/palette';
import type { GlassWindow, Groove, Pane, Point, ScaleId } from '../../src/types';

function makeWindow(panes: Pane[], partial?: Partial<GlassWindow>): GlassWindow {
  const groove = partial?.groove ?? defaultGroove();
  return {
    version: 1,
    panes,
    scale: 'major',
    root: 60,
    richness: 'seventh',
    groove,
    ray: { periodSec: periodFor(groove), angle: 0 },
    ...partial,
  };
}

describe('engine: sweep span and corner coverage', () => {
  it('covers all 4 unit-square corners strictly within [0, periodSec) at 0, pi/4, pi/2, pi', () => {
    const cornerPanes: Pane[] = [
      {
        id: 'tl',
        colorId: 'c0',
        points: [
          { x: 0, y: 0 },
          { x: 0.1, y: 0 },
          { x: 0, y: 0.1 },
        ],
      },
      {
        id: 'tr',
        colorId: 'c1',
        points: [
          { x: 1, y: 0 },
          { x: 1, y: 0.1 },
          { x: 0.9, y: 0 },
        ],
      },
      {
        id: 'bl',
        colorId: 'c2',
        points: [
          { x: 0, y: 1 },
          { x: 0.1, y: 1 },
          { x: 0, y: 0.9 },
        ],
      },
      {
        id: 'br',
        colorId: 'c4',
        points: [
          { x: 1, y: 1 },
          { x: 0.9, y: 1 },
          { x: 1, y: 0.9 },
        ],
      },
    ];

    for (const angle of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
      const win = makeWindow(cornerPanes, { ray: { periodSec: 4, angle } });
      const period = periodFor(win.groove);
      const notes = computeNotes(win);
      expect(notes).toHaveLength(16); // 4 panes x 4 tones (seventh)
      expect(new Set(notes.map((n) => n.paneId)).size).toBe(4);
      for (const n of notes) {
        expect(n.timeSec).toBeGreaterThanOrEqual(0);
        expect(n.timeSec).toBeLessThan(period);
        expect(n.chord).toBeTruthy();
        expect(n.layer).toBe('chords');
      }
    }
  });
});

describe('engine: concave crossings, overlapping panes, and validation', () => {
  it('produces 2 chord crossings for a C-shape facing the ray and 1 crossing when reversed', () => {
    const cRight: Point[] = [
      { x: 0.1, y: 0.1 },
      { x: 0.8, y: 0.1 },
      { x: 0.8, y: 0.3 },
      { x: 0.3, y: 0.3 },
      { x: 0.3, y: 0.6 },
      { x: 0.8, y: 0.6 },
      { x: 0.8, y: 0.8 },
      { x: 0.1, y: 0.8 },
    ];

    const cStaggered: Point[] = [
      { x: 0.1, y: 0.1 },
      { x: 0.8, y: 0.1 },
      { x: 0.8, y: 0.3 },
      { x: 0.3, y: 0.3 },
      { x: 0.3, y: 0.6 },
      { x: 0.6, y: 0.6 },
      { x: 0.6, y: 0.8 },
      { x: 0.1, y: 0.8 },
    ];

    // Angle = 0 (left -> right): enters spine once at x = 0.1 -> 1 chord (4 tones in seventh)
    const winForward = makeWindow([{ id: 'c', colorId: 'c3', points: cStaggered }], {
      ray: { periodSec: 99, angle: 0 },
    });
    const period = periodFor(winForward.groove);
    const forward = computeNotes(winForward);
    expect(forward).toHaveLength(4);
    expect(forward[0].timeSec).toBeCloseTo(snapToStep(winForward.groove, 0.1 * period), 8);
    expect(forward.every((n) => n.chord === 'IVmaj7')).toBe(true);

    // Angle = pi (right -> left): enters arm 1 at x = 0.8 (t=0.2*period) and arm 2 at x = 0.6 (t=0.4*period) -> 2 chords (8 tones)
    const winBackward = makeWindow([{ id: 'c', colorId: 'c3', points: cStaggered }], {
      ray: { periodSec: 99, angle: Math.PI },
    });
    const backward = computeNotes(winBackward);
    expect(backward).toHaveLength(8);
    expect(backward[0].timeSec).toBeCloseTo(snapToStep(winBackward.groove, 0.2 * period), 8);
    expect(backward[4].timeSec).toBeCloseTo(snapToStep(winBackward.groove, 0.4 * period), 8);

    // Symmetric arms at angle = pi produce 2 crossings (8 tones)
    const symmetric = computeNotes(
      makeWindow([{ id: 'sym', colorId: 'c3', points: cRight }], { ray: { periodSec: 4, angle: Math.PI } }),
    );
    expect(symmetric).toHaveLength(8);
  });

  it('keeps separate chord events for panes with identical colour and overlapping start times', () => {
    const p1: Pane = {
      id: 'p1',
      colorId: 'c1',
      points: [
        { x: 0.2, y: 0.1 },
        { x: 0.4, y: 0.1 },
        { x: 0.4, y: 0.4 },
        { x: 0.2, y: 0.4 },
      ],
    };
    const p2: Pane = {
      id: 'p2',
      colorId: 'c1',
      points: [
        { x: 0.2, y: 0.5 },
        { x: 0.4, y: 0.5 },
        { x: 0.4, y: 0.8 },
        { x: 0.2, y: 0.8 },
      ],
    };
    const notes = computeNotes(makeWindow([p1, p2]));
    expect(notes).toHaveLength(8);
    expect(notes.filter((n) => n.paneId === 'p1')).toHaveLength(4);
    expect(notes.filter((n) => n.paneId === 'p2')).toHaveLength(4);
  });

  it('ignores unknown colourId and invalid polygons, and validates windowIsValid (richness, mode, <= 40 panes)', () => {
    const validPane: Pane = {
      id: 'ok',
      colorId: 'c0',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.3, y: 0.1 },
        { x: 0.2, y: 0.3 },
      ],
    };
    const badColor: Pane = { ...validPane, id: 'badCol', colorId: 'c99' };
    const bowtie: Pane = {
      id: 'badPoly',
      colorId: 'c1',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.5, y: 0.5 },
        { x: 0.5, y: 0.1 },
        { x: 0.1, y: 0.5 },
      ],
    };

    const mixed = makeWindow([validPane, badColor, bowtie]);
    expect(windowIsValid(mixed)).toBe(false);
    const notes = computeNotes(mixed);
    expect(notes).toHaveLength(4);
    expect(notes.every((n) => n.paneId === 'ok')).toBe(true);

    const forty = Array.from({ length: 40 }, (_, i) => ({ ...validPane, id: `p${i}` }));
    expect(windowIsValid(makeWindow(forty))).toBe(true);
    const fortyOne = Array.from({ length: 41 }, (_, i) => ({ ...validPane, id: `p${i}` }));
    expect(windowIsValid(makeWindow(fortyOne))).toBe(false);

    // Invalid scale, richness, or groove
    expect(windowIsValid({ ...makeWindow([validPane]), scale: 'pentatonic' as ScaleId })).toBe(false);
    expect(windowIsValid({ ...makeWindow([validPane]), richness: 'eleventh' as 'triad' })).toBe(false);
    expect(windowIsValid({ ...makeWindow([validPane]), groove: { ...defaultGroove(), bpm: 999 } })).toBe(false);
    expect(windowIsValid({ ...makeWindow([validPane]), groove: { ...defaultGroove(), bars: 3 as 2 } })).toBe(false);
    expect(windowIsValid({ ...makeWindow([validPane]), groove: undefined as unknown as Groove })).toBe(false);
  });
});

describe('engine: chord strum, richness velocity normalization, and cross-pane clusters', () => {
  it('strums chord tones upward by 8 ms, weights lowest tone 1.0 vs 0.85, and normalizes by 1/sqrt(nTones/3)', () => {
    const pane: Pane = {
      id: 'p1',
      colorId: 'c0',
      points: [
        { x: 0.2, y: 0.7 },
        { x: 0.5, y: 0.7 },
        { x: 0.5, y: 0.9 },
        { x: 0.2, y: 0.9 },
      ],
    };

    expect(STRUM_STEP_SEC).toBe(0.008);
    expect(CLUSTER_WINDOW_SEC).toBe(0.012);

    const triad = computeNotes(makeWindow([pane], { richness: 'triad' }));
    const seventh = computeNotes(makeWindow([pane], { richness: 'seventh' }));
    const ninth = computeNotes(makeWindow([pane], { richness: 'ninth' }));

    expect(triad).toHaveLength(3);
    expect(seventh).toHaveLength(4);
    expect(ninth).toHaveLength(5);

    // Ascending MIDI and 8 ms strum within the chord
    for (const notes of [triad, seventh, ninth]) {
      for (let i = 1; i < notes.length; i++) {
        expect(notes[i].midi).toBeGreaterThan(notes[i - 1].midi);
        expect(notes[i].timeSec - notes[i - 1].timeSec).toBeCloseTo(STRUM_STEP_SEC, 9);
      }
      // Upper tones are 0.85x the lowest tone's velocity
      for (let i = 1; i < notes.length; i++) {
        expect(notes[i].velocity).toBeCloseTo(notes[0].velocity * 0.85, 9);
      }
    }

    // Richness scaling: seventh = triad * 1/sqrt(4/3), ninth = triad * 1/sqrt(5/3)
    expect(seventh[0].velocity).toBeCloseTo(triad[0].velocity / Math.sqrt(4 / 3), 9);
    expect(ninth[0].velocity).toBeCloseTo(triad[0].velocity / Math.sqrt(5 / 3), 9);
  });

  it('scales cross-pane clusters within 12 ms by 1/sqrt(numberOfPanesInCluster) without strumming across panes', () => {
    const panes: Pane[] = [
      {
        id: 'p1',
        colorId: 'c0',
        points: [
          { x: 0.2, y: 0.1 },
          { x: 0.5, y: 0.1 },
          { x: 0.5, y: 0.3 },
          { x: 0.2, y: 0.3 },
        ],
      },
      {
        id: 'p2',
        colorId: 'c4',
        points: [
          { x: 0.201, y: 0.4 },
          { x: 0.5, y: 0.4 },
          { x: 0.5, y: 0.6 },
          { x: 0.201, y: 0.6 },
        ],
      },
      {
        id: 'p3',
        colorId: 'c5',
        points: [
          { x: 0.202, y: 0.7 },
          { x: 0.5, y: 0.7 },
          { x: 0.5, y: 0.9 },
          { x: 0.202, y: 0.9 },
        ],
      },
    ];

    const refP1 = computeNotes(makeWindow([panes[0]], { richness: 'triad' }));
    const refP2 = computeNotes(makeWindow([panes[1]], { richness: 'triad' }));
    const refP3 = computeNotes(makeWindow([panes[2]], { richness: 'triad' }));

    const clustered = computeNotes(makeWindow(panes, { richness: 'triad' }));
    expect(clustered).toHaveLength(9);

    const p1Notes = clustered.filter((n) => n.paneId === 'p1');
    const p2Notes = clustered.filter((n) => n.paneId === 'p2');
    const p3Notes = clustered.filter((n) => n.paneId === 'p3');

    // No cross-pane strumming: each pane keeps its own exact crossing start time
    expect(p1Notes[0].timeSec).toBeCloseTo(refP1[0].timeSec, 9);
    expect(p2Notes[0].timeSec).toBeCloseTo(refP2[0].timeSec, 9);
    expect(p3Notes[0].timeSec).toBeCloseTo(refP3[0].timeSec, 9);

    // Velocity scaled by 1/sqrt(3) across all 3 panes
    expect(p1Notes[0].velocity).toBeCloseTo(refP1[0].velocity / Math.sqrt(3), 9);
    expect(p2Notes[0].velocity).toBeCloseTo(refP2[0].velocity / Math.sqrt(3), 9);
    expect(p3Notes[0].velocity).toBeCloseTo(refP3[0].velocity / Math.sqrt(3), 9);
  });

  it('snaps crossing across the period boundary to step 0 and clusters with start-of-loop panes', () => {
    const pEnd: Pane = {
      id: 'end',
      colorId: 'c0',
      points: [
        { x: 0.998, y: 0.1 },
        { x: 1.0, y: 0.1 },
        { x: 1.0, y: 0.6 },
        { x: 0.998, y: 0.6 },
      ],
    };
    const pStart: Pane = {
      id: 'start',
      colorId: 'c4',
      points: [
        { x: 0.0, y: 0.2 },
        { x: 0.002, y: 0.2 },
        { x: 0.002, y: 0.7 },
        { x: 0.0, y: 0.7 },
      ],
    };

    const winBoth = makeWindow([pEnd, pStart], { richness: 'seventh' });
    const period = periodFor(winBoth.groove);
    const refEnd = computeNotes(makeWindow([pEnd], { richness: 'seventh' }));
    const notes = computeNotes(winBoth);
    expect(notes).toHaveLength(8);
    for (const n of notes) {
      expect(n.timeSec).toBeGreaterThanOrEqual(0);
      expect(n.timeSec).toBeLessThan(period);
    }
    // Both pEnd (x=0.998) and pStart (x=0.0) snap to step 0 and cluster -> scaled by 1/sqrt(2)
    const endFirst = notes.find((n) => n.paneId === 'end')!;
    expect(endFirst.timeSec).toBe(0);
    expect(endFirst.velocity).toBeCloseTo(refEnd[0].velocity / Math.sqrt(2), 9);
  });
});

describe('engine: computeChordHits and strum clamping', () => {
  it('returns quantized ChordHits with true rootMidi and keeps top z on same-16th duplicates while computeNotes plays all', () => {
    const bottom: Pane = {
      id: 'bottom',
      colorId: 'c0',
      points: [
        { x: 0.2, y: 0.1 },
        { x: 0.5, y: 0.1 },
        { x: 0.5, y: 0.5 },
        { x: 0.2, y: 0.5 },
      ],
    };
    const top: Pane = {
      id: 'top',
      colorId: 'c4',
      points: [
        { x: 0.2, y: 0.6 },
        { x: 0.35, y: 0.6 },
        { x: 0.35, y: 0.85 },
        { x: 0.2, y: 0.85 },
      ],
    };

    const win = makeWindow([bottom, top]);
    const hits = computeChordHits(win);
    expect(hits).toHaveLength(1);
    expect(hits[0].paneId).toBe('top');
    expect(hits[0].z).toBe(1);
    expect(hits[0].rootMidi).toBeGreaterThanOrEqual(VOICING_MIN_MIDI);
    expect(hits[0].rootMidi).toBeLessThanOrEqual(VOICING_MAX_MIDI);
    expect(((hits[0].rootMidi % 12) + 12) % 12).toBe(hits[0].pitchClasses[0]);

    const notes = computeNotes(win);
    expect(notes).toHaveLength(8);
    expect(notes.every((n) => n.layer === 'chords')).toBe(true);
  });
});

describe('engine: litAt decay, cyclicity, and determinism', () => {
  it('decays monotonically from 1 at dt=0 and becomes 0 past 1.5*durationSec after last chord tone', () => {
    const pane: Pane = {
      id: 'p1',
      colorId: 'c1',
      points: [
        { x: 0.25, y: 0.2 },
        { x: 0.55, y: 0.2 },
        { x: 0.55, y: 0.5 },
        { x: 0.25, y: 0.5 },
      ],
    };
    const win = makeWindow([pane]);
    const period = periodFor(win.groove);
    const events = computeNotes(win);
    expect(events).toHaveLength(4);
    const lastEv = events[events.length - 1];
    expect(events[0].timeSec).toBeCloseTo(snapToStep(win.groove, 0.25 * period), 9);

    const atLastTone = litAt(win, lastEv.timeSec);
    expect(atLastTone).toEqual([{ paneId: 'p1', intensity: 1 }]);

    const samples = [0, 0.1, 0.3, 0.6, 1.0, 1.4].map(
      (frac) => litAt(win, lastEv.timeSec + frac * lastEv.durationSec)[0]?.intensity ?? 0,
    );
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeLessThan(samples[i - 1]);
      expect(samples[i]).toBeGreaterThan(0.01);
    }

    // Past 1.5 * durationSec after the last strummed tone -> intensity 0 -> omitted
    expect(litAt(win, lastEv.timeSec + lastEv.durationSec * 1.51)).toEqual([]);
  });

  it('wraps across period boundaries and is strictly deterministic', () => {
    const pane: Pane = {
      id: 'wrap',
      colorId: 'c2',
      points: [
        { x: 0.9, y: 0.2 },
        { x: 1.0, y: 0.2 },
        { x: 1.0, y: 0.6 },
        { x: 0.9, y: 0.6 },
      ],
    };
    const win = makeWindow([pane]);
    const period = periodFor(win.groove);
    const events = computeNotes(win);
    const lastEv = events[events.length - 1];

    const wrapped = litAt(win, 0.1);
    expect(wrapped).toHaveLength(1);
    const dtExpected = period - lastEv.timeSec + 0.1;
    expect(wrapped[0].intensity).toBeCloseTo(Math.exp((-3.2 * dtExpected) / lastEv.durationSec), 9);

    expect(computeNotes(win)).toEqual(computeNotes(win));
    expect(litAt(win, 0.1)).toEqual(litAt(win, 0.1));
  });
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('engine: property-style test over 200 seeded random valid windows', () => {
  const scales = Object.keys(MODES) as ScaleId[];

  it('produces valid, finite, deterministic, sorted, in-range NoteEvents and RayHits for 200 seeded windows', () => {
    const rand = mulberry32(0x51a7e123);

    for (let w = 0; w < 200; w++) {
      const style = STYLE_IDS[Math.floor(rand() * STYLE_IDS.length)];
      const bpm = 60 + Math.floor(rand() * 101);
      const bars: 2 | 4 = rand() < 0.5 ? 2 : 4;
      const chordStyle = CHORD_STYLE_IDS[Math.floor(rand() * CHORD_STYLE_IDS.length)];
      const feel = Math.floor(rand() * 4) as 0 | 1 | 2 | 3;
      const humanize = 1 + Math.floor(rand() * 10000);
      const groove: Groove = {
        style,
        bpm,
        bars,
        layers: { chords: true, arp: true, bass: true, drums: true },
        chordStyle,
        feel,
        humanize,
      };
      const periodSec = periodFor(groove);
      const angle = (rand() * 2 - 1) * Math.PI;
      const scale = scales[Math.floor(rand() * scales.length)];
      const richness = RICHNESS_LEVELS[Math.floor(rand() * RICHNESS_LEVELS.length)];
      const root = 48 + Math.floor(rand() * 25);
      const paneCount = 1 + Math.floor(rand() * 15);
      const panes: Pane[] = [];

      for (let p = 0; p < paneCount; p++) {
        const cx = 0.15 + rand() * 0.7;
        const cy = 0.15 + rand() * 0.7;
        const maxR = Math.min(cx, 1 - cx, cy, 1 - cy, 0.25);
        const verts = 3 + Math.floor(rand() * 10); // 3..12
        const baseAngle = rand() * Math.PI * 2;
        const points: Point[] = [];
        for (let v = 0; v < verts; v++) {
          const theta = baseAngle + (v * 2 * Math.PI) / verts;
          const r = maxR * (0.35 + 0.65 * rand());
          points.push({
            x: cx + r * Math.cos(theta),
            y: cy + r * Math.sin(theta),
          });
        }
        const color = PALETTE[Math.floor(rand() * PALETTE.length)];
        panes.push({ id: `p_${w}_${p}`, colorId: color.id, points });
      }

      const win: GlassWindow = {
        version: 1,
        panes,
        scale,
        root,
        richness,
        groove,
        ray: { periodSec, angle },
      };

      expect(windowIsValid(win)).toBe(true);
      const notes = computeNotes(win);
      expect(computeNotes(win)).toEqual(notes);
      const maxDur = Math.min(3.2, 0.9 * periodSec);

      for (let i = 0; i < notes.length; i++) {
        const ev = notes[i];
        expect(Number.isFinite(ev.timeSec)).toBe(true);
        expect(Number.isFinite(ev.durationSec)).toBe(true);
        expect(Number.isFinite(ev.midi)).toBe(true);
        expect(Number.isFinite(ev.velocity)).toBe(true);

        expect(ev.timeSec).toBeGreaterThanOrEqual(0);
        expect(ev.timeSec).toBeLessThan(periodSec);
        expect(ev.durationSec).toBeGreaterThanOrEqual(0.4);
        expect(ev.durationSec).toBeLessThanOrEqual(maxDur + 1e-12);
        expect(Number.isInteger(ev.midi)).toBe(true);
        expect(ev.midi).toBeGreaterThanOrEqual(VOICING_MIN_MIDI);
        expect(ev.midi).toBeLessThanOrEqual(VOICING_MAX_MIDI);
        expect(ev.velocity).toBeGreaterThan(0);
        expect(ev.velocity).toBeLessThanOrEqual(0.92 + 1e-12);
        expect(typeof ev.chord).toBe('string');
        expect((ev.chord ?? '').length).toBeGreaterThan(0);
        expect(ev.layer).toBe('chords');

        if (i > 0) {
          expect(ev.timeSec).toBeGreaterThanOrEqual(notes[i - 1].timeSec);
        }
      }

      const tSample = rand() * periodSec;
      const hits = litAt(win, tSample);
      for (let i = 0; i < hits.length; i++) {
        expect(Number.isFinite(hits[i].intensity)).toBe(true);
        expect(hits[i].intensity).toBeGreaterThan(0.01);
        expect(hits[i].intensity).toBeLessThanOrEqual(1);
        if (i > 0) {
          expect(hits[i].paneId > hits[i - 1].paneId).toBe(true);
        }
      }
    }
  });
});
