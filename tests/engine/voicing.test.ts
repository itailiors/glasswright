import { describe, expect, it } from 'vitest';
import {
  MODES,
  RICHNESS_LEVELS,
  VOICING_MAX_MIDI,
  VOICING_MIN_MIDI,
  chordFor,
  voiceChord,
} from '../../src/engine';
import { defaultGroove } from '../../src/groove';
import { PALETTE } from '../../src/palette';
import type { GlassWindow, ScaleId } from '../../src/types';

const ALL_MODES = Object.keys(MODES) as ScaleId[];
const Y_SAMPLES = [0, 0.25, 0.5, 0.75, 1];

describe('voicing: MIDI range, inversion monotonicity, and determinism', () => {
  it('never voices below 52 or above 84 across every colour, mode, richness, y, and root 48..72', () => {
    for (const scale of ALL_MODES) {
      for (const richness of RICHNESS_LEVELS) {
        for (let root = 48; root <= 72; root++) {
          const win: GlassWindow = {
            version: 1,
            panes: [],
            scale,
            root,
            richness,
            groove: defaultGroove(),
            ray: { periodSec: 4, angle: 0 },
          };

          for (const color of PALETTE) {
            const chord = chordFor(win, color.id);
            for (const y of Y_SAMPLES) {
              const voiced = voiceChord(chord.pitchClasses, richness, y);
              expect(voiced.length).toBeGreaterThanOrEqual(3);
              expect(voiced.length).toBeLessThanOrEqual(chord.pitchClasses.length);

              for (let i = 0; i < voiced.length; i++) {
                const m = voiced[i];
                expect(Number.isInteger(m)).toBe(true);
                expect(m).toBeGreaterThanOrEqual(VOICING_MIN_MIDI);
                expect(m).toBeLessThanOrEqual(VOICING_MAX_MIDI);
                expect(chord.pitchClasses).toContain(((m % 12) + 12) % 12);
                if (i > 0) {
                  expect(m).toBeGreaterThan(voiced[i - 1]);
                }
              }
            }
          }
        }
      }
    }
  });

  it('increases voicing height monotonically as y decreases (higher on window = higher inversion)', () => {
    const descendingY = [1, 0.75, 0.5, 0.25, 0];

    // All triads stay strictly within [55, 83], so no octave-down clamping occurs across inversions.
    for (const scale of ALL_MODES) {
      const win: GlassWindow = {
        version: 1,
        panes: [],
        scale,
        root: 60,
        richness: 'triad',
        groove: defaultGroove(),
        ray: { periodSec: 4, angle: 0 },
      };

      for (const color of PALETTE) {
        const chord = chordFor(win, color.id);
        let prevMean = -Infinity;
        let prevBass = -Infinity;
        for (const y of descendingY) {
          const voiced = voiceChord(chord.pitchClasses, 'triad', y);
          const mean = voiced.reduce((acc, m) => acc + m, 0) / voiced.length;
          expect(mean).toBeGreaterThanOrEqual(prevMean);
          expect(voiced[0]).toBeGreaterThanOrEqual(prevBass);
          prevMean = mean;
          prevBass = voiced[0];
        }
        // Top of window (y=0) must be strictly higher than bottom of window (y=1)
        const bottom = voiceChord(chord.pitchClasses, 'triad', 1);
        const top = voiceChord(chord.pitchClasses, 'triad', 0);
        expect(top[0]).toBeGreaterThan(bottom[0]);
      }
    }

    // Check seventh and ninth chords in C major where inversions remain below 84
    const cmaj7 = chordFor(
      { version: 1, panes: [], scale: 'major', root: 60, richness: 'seventh', groove: defaultGroove(), ray: { periodSec: 4, angle: 0 } },
      'c0',
    );
    const invMeans7 = descendingY.map((y) => {
      const v = voiceChord(cmaj7.pitchClasses, 'seventh', y);
      return v.reduce((a, b) => a + b, 0) / v.length;
    });
    for (let i = 1; i < invMeans7.length; i++) {
      expect(invMeans7[i]).toBeGreaterThanOrEqual(invMeans7[i - 1]);
    }
    expect(invMeans7[invMeans7.length - 1]).toBeGreaterThan(invMeans7[0]);

    const cmaj9 = chordFor(
      { version: 1, panes: [], scale: 'major', root: 60, richness: 'ninth', groove: defaultGroove(), ray: { periodSec: 4, angle: 0 } },
      'c0',
    );
    const invMeans9 = descendingY.map((y) => {
      const v = voiceChord(cmaj9.pitchClasses, 'ninth', y);
      return v.reduce((a, b) => a + b, 0) / v.length;
    });
    for (let i = 1; i < invMeans9.length; i++) {
      expect(invMeans9[i]).toBeGreaterThanOrEqual(invMeans9[i - 1]);
    }
    expect(invMeans9[invMeans9.length - 1]).toBeGreaterThan(invMeans9[0]);
  });

  it('is deterministic and drops highest tones only if a wide span cannot fit [52, 84]', () => {
    const pitches = [0, 4, 7, 11, 2];
    expect(voiceChord(pitches, 'ninth', 0.37)).toEqual(voiceChord(pitches, 'ninth', 0.37));
    expect(voiceChord([], 'triad', 0.5)).toEqual([]);

    // Repeated pitch classes force octave stacking (> 32 semitones for 5 notes of the same pc)
    const wide = voiceChord([6, 6, 6, 6, 6], 'ninth', 1);
    for (const m of wide) {
      expect(m).toBeGreaterThanOrEqual(VOICING_MIN_MIDI);
      expect(m).toBeLessThanOrEqual(VOICING_MAX_MIDI);
    }
    expect(wide.length).toBeLessThan(5);
  });
});
