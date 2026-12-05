import { describe, expect, it } from 'vitest';
import { MODES, chordFor } from '../../src/engine';
import { defaultGroove } from '../../src/groove';
import type { GlassWindow, Richness, ScaleId } from '../../src/types';

function makeChordWin(scale: ScaleId, root: number, richness: Richness): GlassWindow {
  return {
    version: 1,
    panes: [],
    scale,
    root,
    richness,
    groove: defaultGroove(),
    ray: { periodSec: 4, angle: 0 },
  };
}

function expectDegrees(
  scale: ScaleId,
  root: number,
  richness: Richness,
  expected: Array<[symbol: string, name: string]>,
): void {
  const win = makeChordWin(scale, root, richness);
  const actual = Array.from({ length: 8 }, (_, idx) => {
    const info = chordFor(win, `c${idx}`);
    return [info.symbol, info.name];
  });
  expect(actual).toEqual(expected);
}

describe('modes and chords: semitone offsets and diatonic/borrowed harmony', () => {
  it('defines all 6 church modes with expected 7-note semitone offsets', () => {
    expect(MODES.major).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(MODES.minor).toEqual([0, 2, 3, 5, 7, 8, 10]);
    expect(MODES.dorian).toEqual([0, 2, 3, 5, 7, 9, 10]);
    expect(MODES.lydian).toEqual([0, 2, 4, 6, 7, 9, 11]);
    expect(MODES.mixolydian).toEqual([0, 2, 4, 5, 7, 9, 10]);
    expect(MODES.phrygian).toEqual([0, 1, 3, 5, 7, 8, 10]);
  });

  it('produces exact symbols and concrete names for C major at all 3 richness levels', () => {
    expectDegrees('major', 60, 'triad', [
      ['I', 'C'],
      ['ii', 'Dm'],
      ['iii', 'Em'],
      ['IV', 'F'],
      ['V', 'G'],
      ['vi', 'Am'],
      ['vii°', 'B°'],
      ['bVII', 'Bb'],
    ]);
    expectDegrees('major', 60, 'seventh', [
      ['Imaj7', 'Cmaj7'],
      ['ii7', 'Dm7'],
      ['iii7', 'Em7'],
      ['IVmaj7', 'Fmaj7'],
      ['V7', 'G7'],
      ['vi7', 'Am7'],
      ['viiø7', 'Bø7'],
      ['bVIImaj7', 'Bbmaj7'],
    ]);
    expectDegrees('major', 60, 'ninth', [
      ['Imaj9', 'Cmaj9'],
      ['ii9', 'Dm9'],
      ['iii7b9', 'Em7b9'],
      ['IVmaj9', 'Fmaj9'],
      ['V9', 'G9'],
      ['vi9', 'Am9'],
      ['viiø7b9', 'Bø7b9'],
      ['bVIImaj9', 'Bbmaj9'],
    ]);
  });

  it('produces exact symbols and concrete names for A minor at all 3 richness levels', () => {
    expectDegrees('minor', 69, 'triad', [
      ['i', 'Am'],
      ['ii°', 'B°'],
      ['bIII', 'C'],
      ['iv', 'Dm'],
      ['v', 'Em'],
      ['bVI', 'F'],
      ['bVII', 'G'],
      ['V', 'E'],
    ]);
    expectDegrees('minor', 69, 'seventh', [
      ['i7', 'Am7'],
      ['iiø7', 'Bø7'],
      ['bIIImaj7', 'Cmaj7'],
      ['iv7', 'Dm7'],
      ['v7', 'Em7'],
      ['bVImaj7', 'Fmaj7'],
      ['bVII7', 'G7'],
      ['V7', 'E7'],
    ]);
    expectDegrees('minor', 69, 'ninth', [
      ['i9', 'Am9'],
      ['iiø7b9', 'Bø7b9'],
      ['bIIImaj9', 'Cmaj9'],
      ['iv9', 'Dm9'],
      ['v7b9', 'Em7b9'],
      ['bVImaj9', 'Fmaj9'],
      ['bVII9', 'G9'],
      ['V9', 'E9'],
    ]);
  });

  it('produces exact symbols and concrete names for D dorian at all 3 richness levels', () => {
    expectDegrees('dorian', 62, 'triad', [
      ['i', 'Dm'],
      ['ii', 'Em'],
      ['bIII', 'F'],
      ['IV', 'G'],
      ['v', 'Am'],
      ['vi°', 'B°'],
      ['bVII', 'C'],
      ['V', 'A'],
    ]);
    expectDegrees('dorian', 62, 'seventh', [
      ['i7', 'Dm7'],
      ['ii7', 'Em7'],
      ['bIIImaj7', 'Fmaj7'],
      ['IV7', 'G7'],
      ['v7', 'Am7'],
      ['viø7', 'Bø7'],
      ['bVIImaj7', 'Cmaj7'],
      ['V7', 'A7'],
    ]);
    expectDegrees('dorian', 62, 'ninth', [
      ['i9', 'Dm9'],
      ['ii7b9', 'Em7b9'],
      ['bIIImaj9', 'Fmaj9'],
      ['IV9', 'G9'],
      ['v9', 'Am9'],
      ['viø7b9', 'Bø7b9'],
      ['bVIImaj9', 'Cmaj9'],
      ['V9', 'A9'],
    ]);
  });

  it('produces exact symbols and concrete names for F lydian at all 3 richness levels', () => {
    expectDegrees('lydian', 65, 'triad', [
      ['I', 'F'],
      ['II', 'G'],
      ['iii', 'Am'],
      ['#iv°', 'B°'],
      ['V', 'C'],
      ['vi', 'Dm'],
      ['vii', 'Em'],
      ['bVII', 'Eb'],
    ]);
    expectDegrees('lydian', 65, 'seventh', [
      ['Imaj7', 'Fmaj7'],
      ['II7', 'G7'],
      ['iii7', 'Am7'],
      ['#ivø7', 'Bø7'],
      ['Vmaj7', 'Cmaj7'],
      ['vi7', 'Dm7'],
      ['vii7', 'Em7'],
      ['bVIImaj7', 'Ebmaj7'],
    ]);
    expectDegrees('lydian', 65, 'ninth', [
      ['Imaj9', 'Fmaj9'],
      ['II9', 'G9'],
      ['iii9', 'Am9'],
      ['#ivø7b9', 'Bø7b9'],
      ['Vmaj9', 'Cmaj9'],
      ['vi9', 'Dm9'],
      ['vii7b9', 'Em7b9'],
      ['bVIImaj9', 'Ebmaj9'],
    ]);
  });

  it('produces exact symbols and concrete names for G mixolydian at all 3 richness levels', () => {
    expectDegrees('mixolydian', 67, 'triad', [
      ['I', 'G'],
      ['ii', 'Am'],
      ['iii°', 'B°'],
      ['IV', 'C'],
      ['v', 'Dm'],
      ['vi', 'Em'],
      ['bVII', 'F'],
      ['bVII', 'F'],
    ]);
    expectDegrees('mixolydian', 67, 'seventh', [
      ['I7', 'G7'],
      ['ii7', 'Am7'],
      ['iiiø7', 'Bø7'],
      ['IVmaj7', 'Cmaj7'],
      ['v7', 'Dm7'],
      ['vi7', 'Em7'],
      ['bVIImaj7', 'Fmaj7'],
      ['bVIImaj7', 'Fmaj7'],
    ]);
    expectDegrees('mixolydian', 67, 'ninth', [
      ['I9', 'G9'],
      ['ii9', 'Am9'],
      ['iiiø7b9', 'Bø7b9'],
      ['IVmaj9', 'Cmaj9'],
      ['v9', 'Dm9'],
      ['vi7b9', 'Em7b9'],
      ['bVIImaj9', 'Fmaj9'],
      ['bVIImaj9', 'Fmaj9'],
    ]);
  });

  it('produces exact symbols and concrete names for E phrygian at all 3 richness levels', () => {
    expectDegrees('phrygian', 64, 'triad', [
      ['i', 'Em'],
      ['bII', 'F'],
      ['bIII', 'G'],
      ['iv', 'Am'],
      ['v°', 'B°'],
      ['bVI', 'C'],
      ['bvii', 'Dm'],
      ['V', 'B'],
    ]);
    expectDegrees('phrygian', 64, 'seventh', [
      ['i7', 'Em7'],
      ['bIImaj7', 'Fmaj7'],
      ['bIII7', 'G7'],
      ['iv7', 'Am7'],
      ['vø7', 'Bø7'],
      ['bVImaj7', 'Cmaj7'],
      ['bvii7', 'Dm7'],
      ['V7', 'B7'],
    ]);
    expectDegrees('phrygian', 64, 'ninth', [
      ['i7b9', 'Em7b9'],
      ['bIImaj9', 'Fmaj9'],
      ['bIII9', 'G9'],
      ['iv9', 'Am9'],
      ['vø7b9', 'Bø7b9'],
      ['bVImaj9', 'Cmaj9'],
      ['bvii9', 'Dm9'],
      ['V9', 'B9'],
    ]);
  });

  it('spells sharp and flat keys sensibly and returns root-first pitch classes', () => {
    // G major uses F# on viiø7
    const gMaj7 = chordFor(makeChordWin('major', 67, 'seventh'), 'c6');
    expect(gMaj7).toEqual({
      colorId: 'c6',
      symbol: 'viiø7',
      name: 'F#ø7',
      pitchClasses: [6, 9, 0, 4],
    });

    // F major uses Bb on IVmaj7
    const fMaj4 = chordFor(makeChordWin('major', 65, 'seventh'), 'c3');
    expect(fMaj4).toEqual({
      colorId: 'c3',
      symbol: 'IVmaj7',
      name: 'Bbmaj7',
      pitchClasses: [10, 2, 5, 9],
    });

    // C lydian #ivø7 uses F#
    const cLyd4 = chordFor(makeChordWin('lydian', 60, 'seventh'), 'c3');
    expect(cLyd4.name).toBe('F#ø7');
    expect(cLyd4.symbol).toBe('#ivø7');

    // Eb minor uses flats (Eb, Gb, Bb, Db)
    const ebMin1 = chordFor(makeChordWin('minor', 63, 'seventh'), 'c0');
    expect(ebMin1).toEqual({
      colorId: 'c0',
      symbol: 'i7',
      name: 'Ebm7',
      pitchClasses: [3, 6, 10, 1],
    });
  });
});
