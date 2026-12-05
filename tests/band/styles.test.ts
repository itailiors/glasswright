import { describe, expect, it } from 'vitest';
import {
  ARP_MAX_MIDI,
  ARP_MIN_MIDI,
  BASS_MAX_MIDI,
  BASS_MIN_MIDI,
  STYLE_REGISTRY,
  computeAll,
  stepSec,
  stepTime,
} from '../../src/band';
import { MODES, RICHNESS_LEVELS } from '../../src/engine';
import {
  CHORD_STYLE_IDS,
  STYLE_IDS,
  STYLES,
  defaultGroove,
  periodFor,
} from '../../src/groove';
import { PALETTE } from '../../src/palette';
import type { GlassWindow, Groove, NoteEvent, Pane, Point, ScaleId, StyleId } from '../../src/types';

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

function makeReferenceWindow(grooveOverride?: Partial<Groove>, panesOverride?: Pane[]): GlassWindow {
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

/** Maps a drum event timeSec back to the nearest half-step index in [0, bars*16) using the style's swing grid. */
function nearestHalfStep(groove: Pick<Groove, 'style' | 'bpm' | 'bars'>, timeSec: number): number {
  const totalSteps = groove.bars * 16;
  let bestStep = 0;
  let bestDist = Infinity;
  for (let halfIdx = 0; halfIdx < totalSteps * 2; halfIdx++) {
    const s = halfIdx / 2;
    const whole = Math.floor(s);
    const frac = s - whole;
    const t =
      frac === 0
        ? stepTime(groove, whole)
        : stepTime(groove, whole) + frac * (stepTime(groove, whole + 1) - stepTime(groove, whole));
    const dist = Math.abs(timeSec - t);
    if (dist < bestDist) {
      bestDist = dist;
      bestStep = s;
    }
  }
  return bestStep;
}

function drumSignature(style: StyleId, feel: 0 | 1 | 2 | 3): string {
  const win = makeReferenceWindow({ style, feel, bars: 4, bpm: STYLES[style].bpm });
  const drums = computeAll(win).filter((e) => e.layer === 'drums');
  const hits = drums.map((d) => `${nearestHalfStep(win.groove, d.timeSec)}:${d.voice}`);
  hits.sort();
  return Array.from(new Set(hits)).join('|');
}

describe('band styles: registry completeness & no aliases', () => {
  it('assigns distinct pattern tables to every style with no remaining TODO(B4) aliases', () => {
    for (let i = 0; i < STYLE_IDS.length; i++) {
      for (let j = i + 1; j < STYLE_IDS.length; j++) {
        const a = STYLE_REGISTRY[STYLE_IDS[i]];
        const b = STYLE_REGISTRY[STYLE_IDS[j]];
        expect(a).not.toBe(b);
        expect(a.drums).not.toBe(b.drums);
        expect(a.bass).not.toBe(b.bass);
        expect(a.arpMasks).not.toBe(b.arpMasks);
      }
    }

    for (const style of STYLE_IDS) {
      const reg = STYLE_REGISTRY[style];
      expect(reg.drums).toHaveLength(4);
      expect(reg.bass).toHaveLength(4);
      expect(reg.arpMasks).toHaveLength(4);
      if (style !== 'ambient') {
        expect(new Set(reg.drums).size).toBe(4);
      }
      expect(new Set(reg.bass).size).toBe(4);
    }
  });
});

describe('band styles: invariants across all 24 style x feel combinations', () => {
  it('satisfies range, velocity, determinism, layer tagging, and no simultaneous same-voice drum hits for all 24 combos', () => {
    const expectedArpVoice: Record<StyleId, NoteEvent['voice']> = {
      lofi: 'rhodes',
      neosoul: 'rhodes',
      house: 'pluck',
      trap: 'pluck',
      pop: 'pluck',
      ambient: 'bell',
    };

    for (const style of STYLE_IDS) {
      for (const feel of [0, 1, 2, 3] as const) {
        const win = makeReferenceWindow({ style, feel, bars: 4, chordStyle: 'arpUp' });
        const period = periodFor(win.groove);
        const events = computeAll(win);

        // Determinism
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
          expect(['chords', 'arp', 'bass', 'drums']).toContain(ev.layer);
          if (i > 0) {
            expect(ev.timeSec).toBeGreaterThanOrEqual(events[i - 1].timeSec);
          }
        }

        const bass = events.filter((e) => e.layer === 'bass');
        expect(bass.length).toBeGreaterThan(0);
        for (const b of bass) {
          expect(b.voice).toBe('sub');
          expect(b.midi).toBeGreaterThanOrEqual(BASS_MIN_MIDI);
          expect(b.midi).toBeLessThanOrEqual(BASS_MAX_MIDI);
          expect(Number.isInteger(b.midi)).toBe(true);
          expect(b.velocity).toBeGreaterThanOrEqual(0.7);
          expect(b.velocity).toBeLessThanOrEqual(style === 'ambient' ? 0.8 : 0.9);
        }

        const arp = events.filter((e) => e.layer === 'arp');
        expect(arp.length).toBeGreaterThan(0);
        for (const a of arp) {
          expect(a.voice).toBe(expectedArpVoice[style]);
          expect(a.midi).toBeGreaterThanOrEqual(ARP_MIN_MIDI);
          expect(a.midi).toBeLessThanOrEqual(ARP_MAX_MIDI);
          expect(Number.isInteger(a.midi)).toBe(true);
          expect(a.velocity).toBeGreaterThanOrEqual(0.35);
          expect(a.velocity).toBeLessThanOrEqual(0.6);
        }

        const drums = events.filter((e) => e.layer === 'drums');
        if (style === 'ambient') {
          expect(drums).toHaveLength(0);
        } else {
          expect(drums.length).toBeGreaterThan(0);
          const kicks = drums.filter((d) => d.voice === 'kick');
          const nonKicks = drums.filter((d) => d.voice !== 'kick');
          expect(kicks.length).toBeGreaterThan(0);
          expect(Math.max(...kicks.map((d) => d.velocity))).toBeGreaterThan(
            Math.max(...nonKicks.map((d) => d.velocity)),
          );

          // No two drum events of the same voice at the same time (even with +-6ms humanize)
          const byVoice = new Map<string, number[]>();
          for (const d of drums) {
            expect(d.velocity).toBeGreaterThanOrEqual(0.5);
            expect(d.velocity).toBeLessThanOrEqual(0.95);
            const arr = byVoice.get(d.voice) ?? [];
            arr.push(d.timeSec);
            byVoice.set(d.voice, arr);
          }
          for (const times of byVoice.values()) {
            times.sort((a, b) => a - b);
            for (let i = 1; i < times.length; i++) {
              expect(times[i] - times[i - 1]).toBeGreaterThan(0.015);
            }
          }
        }
      }
    }
  });

  it('produces 4 distinct event lists across feels 0..3 for every style', () => {
    for (const style of STYLE_IDS) {
      const listsDefault = ([0, 1, 2, 3] as const).map((feel) =>
        JSON.stringify(computeAll(makeReferenceWindow({ style, feel, bars: 4 }))),
      );
      expect(new Set(listsDefault).size).toBe(4);

      const listsArp = ([0, 1, 2, 3] as const).map((feel) =>
        JSON.stringify(
          computeAll(makeReferenceWindow({ style, feel, bars: 4, chordStyle: 'arpUp' })),
        ),
      );
      expect(new Set(listsArp).size).toBe(4);
    }
  });

  it('produces pairwise distinct drum pattern signatures across styles and non-ambient feels at each style BPM', () => {
    // Pairwise distinct across all 6 styles (feel 0)
    const styleSigs = STYLE_IDS.map((style) => drumSignature(style, 0));
    expect(new Set(styleSigs).size).toBe(STYLE_IDS.length);

    // Pairwise distinct across all 20 non-ambient (style, feel) combos
    const nonAmbientSigs: string[] = [];
    for (const style of STYLE_IDS) {
      if (style === 'ambient') continue;
      for (const feel of [0, 1, 2, 3] as const) {
        nonAmbientSigs.push(drumSignature(style, feel));
      }
    }
    expect(new Set(nonAmbientSigs).size).toBe(20);
  });
});

describe('band styles: style-specific musical rules', () => {
  it('Trap: Half-time feel has snare/clap on beat 3 only and none on beat 2; other feels have sub-step hat rolls; staccato pluck arp', () => {
    // Feel 3: Half-time
    const halfWin = makeReferenceWindow({ style: 'trap', feel: 3, bars: 4 });
    const halfEvents = computeAll(halfWin);
    const halfDrums = halfEvents.filter((e) => e.layer === 'drums');
    const halfSnaresClaps = halfDrums.filter((d) => d.voice === 'snare' || d.voice === 'clap');

    expect(halfSnaresClaps).toHaveLength(4); // 1 per bar on beat 3 (step 8)
    for (let bar = 0; bar < 4; bar++) {
      const barStart = stepTime(halfWin.groove, bar * 16);
      const barEnd = stepTime(halfWin.groove, (bar + 1) * 16);
      const barHits = halfSnaresClaps.filter((d) => d.timeSec >= barStart - 0.01 && d.timeSec < barEnd - 0.01);
      expect(barHits).toHaveLength(1);
      const stepInBar = nearestHalfStep(halfWin.groove, barHits[0].timeSec) - bar * 16;
      expect(stepInBar).toBe(8);
    }

    // Feels 0, 1, 2 include fractional sub-step hat rolls strictly inside [0, period)
    for (const feel of [0, 1, 2] as const) {
      const win = makeReferenceWindow({ style: 'trap', feel, bars: 4 });
      const period = periodFor(win.groove);
      const hats = computeAll(win).filter((e) => e.layer === 'drums' && e.voice === 'hat');
      const hasSubStep = hats.some((h) => nearestHalfStep(win.groove, h.timeSec) % 1 === 0.5);
      expect(hasSubStep).toBe(true);
      for (const h of hats) {
        expect(h.timeSec).toBeGreaterThanOrEqual(0);
        expect(h.timeSec).toBeLessThan(period);
      }
    }

    // Staccato pluck arp (< 0.7 steps)
    const arp = halfEvents.filter((e) => e.layer === 'arp');
    expect(arp.length).toBeGreaterThan(0);
    expect(arp.every((a) => a.voice === 'pluck')).toBe(true);
    const s = stepSec(halfWin.groove);
    expect(Math.max(...arp.map((a) => a.durationSec))).toBeLessThan(0.7 * s);
  });

  it('Neo-soul: rhodes arp (1.6-step gate), laid-back snare pocket <= 6 ms, Gospel has claps on 2 & 4 and walking bass', () => {
    const smoothWin = makeReferenceWindow({ style: 'neosoul', feel: 0, bars: 4 });
    const smoothEvents = computeAll(smoothWin);
    const arp = smoothEvents.filter((e) => e.layer === 'arp');
    expect(arp.length).toBeGreaterThan(0);
    expect(arp.every((a) => a.voice === 'rhodes')).toBe(true);
    const s = stepSec(smoothWin.groove);
    expect(arp[0].durationSec).toBeCloseTo(1.6 * s, 3);

    // Snare late bias <= 6 ms
    const snares = smoothEvents.filter((e) => e.layer === 'drums' && e.voice === 'snare');
    for (const sn of snares) {
      const stepIdx = nearestHalfStep(smoothWin.groove, sn.timeSec);
      const diff = sn.timeSec - stepTime(smoothWin.groove, stepIdx);
      expect(Math.abs(diff)).toBeLessThanOrEqual(0.0061);
    }

    // Gospel feel (2): claps on beat 2 (step 4) and beat 4 (step 12) in bar 0, denser bass than Sunday (feel 3)
    const gospelWin = makeReferenceWindow({ style: 'neosoul', feel: 2, bars: 4 });
    const sundayWin = makeReferenceWindow({ style: 'neosoul', feel: 3, bars: 4 });
    const gospelEvents = computeAll(gospelWin);
    const sundayEvents = computeAll(sundayWin);
    const bar0End = stepTime(gospelWin.groove, 16);
    const gospelBar0ClapSteps = gospelEvents
      .filter((e) => e.layer === 'drums' && e.voice === 'clap' && e.timeSec < bar0End - 0.01)
      .map((e) => nearestHalfStep(gospelWin.groove, e.timeSec));
    expect(gospelBar0ClapSteps).toEqual([4, 12]);
    expect(gospelEvents.filter((e) => e.layer === 'bass').length).toBeGreaterThan(
      sundayEvents.filter((e) => e.layer === 'bass').length,
    );
  });

  it('Pop: Bright has kicks at steps 0, 6, 8; Driving lifts to 4-on-floor kicks in bar 4; Soft has zero claps', () => {
    // Feel 0: Bright
    const brightWin = makeReferenceWindow({ style: 'pop', feel: 0, bars: 4 });
    const brightDrums = computeAll(brightWin).filter((e) => e.layer === 'drums');
    for (let bar = 0; bar < 4; bar++) {
      const barStart = stepTime(brightWin.groove, bar * 16);
      const barEnd = stepTime(brightWin.groove, (bar + 1) * 16);
      const barKickSteps = brightDrums
        .filter((d) => d.voice === 'kick' && d.timeSec >= barStart - 0.01 && d.timeSec < barEnd - 0.01)
        .map((d) => nearestHalfStep(brightWin.groove, d.timeSec) - bar * 16);
      expect(barKickSteps).toEqual([0, 6, 8]);
    }

    // Feel 1: Driving (16th hats + 4 kicks on bar 4)
    const drivingWin = makeReferenceWindow({ style: 'pop', feel: 1, bars: 4 });
    const drivingDrums = computeAll(drivingWin).filter((e) => e.layer === 'drums');
    const bar0End = stepTime(drivingWin.groove, 16);
    const bar0Hats = drivingDrums.filter((d) => d.voice === 'hat' && d.timeSec < bar0End - 0.01);
    expect(bar0Hats).toHaveLength(16);

    const bar3Start = stepTime(drivingWin.groove, 48);
    const bar3KickSteps = drivingDrums
      .filter((d) => d.voice === 'kick' && d.timeSec >= bar3Start - 0.01)
      .map((d) => nearestHalfStep(drivingWin.groove, d.timeSec) - 48);
    expect(bar3KickSteps).toEqual([0, 4, 8, 12]);

    // Feel 3: Soft (zero claps)
    const softWin = makeReferenceWindow({ style: 'pop', feel: 3, bars: 4 });
    const softDrums = computeAll(softWin).filter((e) => e.layer === 'drums');
    expect(softDrums.some((d) => d.voice === 'clap')).toBe(false);
  });

  it('Ambient: zero drums across all feels; Dawn enters arp from bar 3; Glass is higher and quieter than Drift; Tide swells with octave', () => {
    for (const feel of [0, 1, 2, 3] as const) {
      const evs = computeAll(makeReferenceWindow({ style: 'ambient', feel, bars: 4 }));
      expect(evs.some((e) => e.layer === 'drums')).toBe(false);
    }

    // Dawn (feel 3): arp enters only from bar 3 (bar index >= 2)
    const dawnWin = makeReferenceWindow({ style: 'ambient', feel: 3, bars: 4 });
    const bar2Start = stepTime(dawnWin.groove, 32);
    const dawnArp = computeAll(dawnWin).filter((e) => e.layer === 'arp');
    expect(dawnArp.length).toBeGreaterThan(0);
    expect(dawnArp.every((a) => a.timeSec >= bar2Start - 0.01)).toBe(true);

    // Glass (feel 1) vs Drift (feel 0)
    const driftArp = computeAll(makeReferenceWindow({ style: 'ambient', feel: 0, bars: 4 })).filter(
      (e) => e.layer === 'arp',
    );
    const glassArp = computeAll(makeReferenceWindow({ style: 'ambient', feel: 1, bars: 4 })).filter(
      (e) => e.layer === 'arp',
    );
    expect(glassArp.length).toBeGreaterThan(driftArp.length);
    const meanMidi = (arr: NoteEvent[]): number => arr.reduce((sum, e) => sum + e.midi, 0) / arr.length;
    const meanVel = (arr: NoteEvent[]): number => arr.reduce((sum, e) => sum + e.velocity, 0) / arr.length;
    expect(meanMidi(glassArp)).toBeGreaterThan(meanMidi(driftArp));
    expect(meanVel(glassArp)).toBeLessThan(meanVel(driftArp));

    // Tide (feel 2): octave doubling on bar starts (check Cmaj9 where C2=36 -> C3=48 is in 28..48)
    const tideWin = makeReferenceWindow(
      { style: 'ambient', feel: 2, bars: 4 },
      [
        makeRectPane('c_bar0', 'c0', 0.02, 0.22),
        makeRectPane('a_bar2', 'c5', 0.52, 0.72),
      ],
    );
    const tideBass = computeAll(tideWin).filter((e) => e.layer === 'bass');
    expect(tideBass[1].midi - tideBass[0].midi).toBe(12);
  });
});

describe('band styles: 200 seeded windows x 6 styles x 4 feels x 5 chord styles property test', () => {
  const scales = Object.keys(MODES) as ScaleId[];

  it('never throws and always returns finite sorted events across all 24,000 combinations', () => {
    const rand = mulberry32(0xb4571e5);

    for (let w = 0; w < 200; w++) {
      const bpm = 60 + Math.floor(rand() * 101);
      const bars: 2 | 4 = rand() < 0.5 ? 2 : 4;
      const humanize = Math.floor(rand() * 100000);
      const angle = (rand() * 2 - 1) * Math.PI;
      const scale = scales[Math.floor(rand() * scales.length)];
      const richness = RICHNESS_LEVELS[Math.floor(rand() * RICHNESS_LEVELS.length)];
      const root = 36 + Math.floor(rand() * 49);

      const paneCount = 1 + Math.floor(rand() * 5);
      const panes: Pane[] = [];
      for (let p = 0; p < paneCount; p++) {
        const cx = 0.12 + rand() * 0.76;
        const cy = 0.12 + rand() * 0.76;
        const maxR = Math.min(cx, 1 - cx, cy, 1 - cy, 0.22);
        const verts = 3 + Math.floor(rand() * 4);
        const baseA = rand() * Math.PI * 2;
        const points: Point[] = [];
        for (let v = 0; v < verts; v++) {
          const theta = baseA + (v * 2 * Math.PI) / verts;
          const r = maxR * (0.4 + 0.6 * rand());
          points.push({ x: cx + r * Math.cos(theta), y: cy + r * Math.sin(theta) });
        }
        const color = PALETTE[Math.floor(rand() * PALETTE.length)];
        panes.push({ id: `p_${w}_${p}`, colorId: color.id, points });
      }

      for (const style of STYLE_IDS) {
        for (const feel of [0, 1, 2, 3] as const) {
          for (const chordStyle of CHORD_STYLE_IDS) {
            const groove: Groove = {
              style,
              bpm,
              bars,
              layers: { chords: true, arp: true, bass: true, drums: true },
              chordStyle,
              feel,
              humanize,
            };
            const period = periodFor(groove);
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
            if (events.length === 0) {
              throw new Error(`Empty events for w=${w} style=${style} feel=${feel} chordStyle=${chordStyle}`);
            }
            for (let i = 0; i < events.length; i++) {
              const ev = events[i];
              if (
                !Number.isFinite(ev.timeSec) ||
                !Number.isFinite(ev.durationSec) ||
                ev.timeSec < 0 ||
                ev.timeSec >= period ||
                (i > 0 && ev.timeSec < events[i - 1].timeSec)
              ) {
                throw new Error(
                  `Invalid event at w=${w} style=${style} feel=${feel} chordStyle=${chordStyle} i=${i}`,
                );
              }
            }
          }
        }
      }
    }
  }, 30_000);
});
