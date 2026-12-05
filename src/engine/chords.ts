import { colorById } from '../palette';
import type { ChordFor, ChordInfo, Richness, ScaleId } from '../types';
import { isRichness, isScaleId, MODES, normalizePitchClass } from './modes';

const MAJOR_OFFSETS = [0, 2, 4, 5, 7, 9, 11] as const;
const ROMAN_UPPER = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'] as const;

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

const RELATIVE_MAJOR_SHIFT: Record<ScaleId, number> = {
  major: 0,
  minor: 3,
  dorian: 10,
  lydian: 7,
  mixolydian: 5,
  phrygian: 8,
};

const FLAT_KEY_MAJORS = new Set([1, 3, 5, 8, 10]);

/** Returns the number of chord tones (3, 4, or 5) for a given richness level. */
export function toneCountForRichness(richness: Richness): number {
  switch (richness) {
    case 'triad':
      return 3;
    case 'seventh':
      return 4;
    case 'ninth':
      return 5;
  }
}

function shouldUseFlatSpelling(tonicPc: number, scale: ScaleId): boolean {
  const relMajor = (tonicPc + RELATIVE_MAJOR_SHIFT[scale]) % 12;
  if (FLAT_KEY_MAJORS.has(relMajor)) return true;
  if (relMajor === 6 && (scale === 'minor' || scale === 'dorian' || scale === 'phrygian')) {
    return true;
  }
  return false;
}

type QualityResult = {
  isMinorOrDim: boolean;
  romanSuffix: string;
  nameSuffix: string;
};

function analyzeChordQuality(intervals: readonly number[]): QualityResult {
  const nTones = intervals.length;
  const i3 = intervals[1] ?? 4;
  const i5 = intervals[2] ?? 7;
  const isMinorOrDim = i3 === 3;

  if (nTones <= 3) {
    if (i3 === 4 && i5 === 7) return { isMinorOrDim: false, romanSuffix: '', nameSuffix: '' };
    if (i3 === 3 && i5 === 7) return { isMinorOrDim: true, romanSuffix: '', nameSuffix: 'm' };
    if (i3 === 3 && i5 === 6) return { isMinorOrDim: true, romanSuffix: '°', nameSuffix: '°' };
    if (i3 === 4 && i5 === 8) return { isMinorOrDim: false, romanSuffix: '+', nameSuffix: '+' };
    return { isMinorOrDim, romanSuffix: '', nameSuffix: isMinorOrDim ? 'm' : '' };
  }

  const i7 = intervals[3] ?? 10;
  if (nTones === 4) {
    if (i3 === 4 && i5 === 7 && i7 === 11) {
      return { isMinorOrDim: false, romanSuffix: 'maj7', nameSuffix: 'maj7' };
    }
    if (i3 === 4 && i5 === 7 && i7 === 10) {
      return { isMinorOrDim: false, romanSuffix: '7', nameSuffix: '7' };
    }
    if (i3 === 3 && i5 === 7 && i7 === 10) {
      return { isMinorOrDim: true, romanSuffix: '7', nameSuffix: 'm7' };
    }
    if (i3 === 3 && i5 === 6 && i7 === 10) {
      return { isMinorOrDim: true, romanSuffix: 'ø7', nameSuffix: 'ø7' };
    }
    if (i3 === 3 && i5 === 6 && i7 === 9) {
      return { isMinorOrDim: true, romanSuffix: '°7', nameSuffix: '°7' };
    }
    if (i3 === 3 && i5 === 7 && i7 === 11) {
      return { isMinorOrDim: true, romanSuffix: 'maj7', nameSuffix: 'm(maj7)' };
    }
    return { isMinorOrDim, romanSuffix: '7', nameSuffix: isMinorOrDim ? 'm7' : '7' };
  }

  const i9 = intervals[4] ?? 14;
  if (i3 === 4 && i5 === 7 && i7 === 11 && i9 === 14) {
    return { isMinorOrDim: false, romanSuffix: 'maj9', nameSuffix: 'maj9' };
  }
  if (i3 === 4 && i5 === 7 && i7 === 10 && i9 === 14) {
    return { isMinorOrDim: false, romanSuffix: '9', nameSuffix: '9' };
  }
  if (i3 === 3 && i5 === 7 && i7 === 10 && i9 === 14) {
    return { isMinorOrDim: true, romanSuffix: '9', nameSuffix: 'm9' };
  }
  if (i3 === 3 && i5 === 7 && i7 === 10 && i9 === 13) {
    return { isMinorOrDim: true, romanSuffix: '7b9', nameSuffix: 'm7b9' };
  }
  if (i3 === 3 && i5 === 6 && i7 === 10 && i9 === 13) {
    return { isMinorOrDim: true, romanSuffix: 'ø7b9', nameSuffix: 'ø7b9' };
  }
  if (i3 === 3 && i5 === 6 && i7 === 10 && i9 === 14) {
    return { isMinorOrDim: true, romanSuffix: 'ø9', nameSuffix: 'ø9' };
  }
  if (i3 === 4 && i5 === 7 && i7 === 10 && i9 === 13) {
    return { isMinorOrDim: false, romanSuffix: '7b9', nameSuffix: '7b9' };
  }
  if (i3 === 4 && i5 === 7 && i7 === 11 && i9 === 13) {
    return { isMinorOrDim: false, romanSuffix: 'maj7b9', nameSuffix: 'maj7b9' };
  }

  return { isMinorOrDim, romanSuffix: '9', nameSuffix: isMinorOrDim ? 'm9' : '9' };
}

function isFlatSevenBorrowedMode(scale: ScaleId): boolean {
  return scale === 'major' || scale === 'lydian' || scale === 'mixolydian';
}

/** Computes the chord (Roman symbol, concrete key-spelled name, and pitch classes) played by `colorId` in `win`. */
export const chordFor: ChordFor = (win, colorId): ChordInfo => {
  const scale: ScaleId = isScaleId(win?.scale) ? win.scale : 'major';
  const richness: Richness = isRichness(win?.richness) ? win.richness : 'seventh';
  const tonicPc = normalizePitchClass(Number.isFinite(win?.root) ? win.root : 60);
  const color = colorById(colorId);
  const degree = color ? color.degree : 0;

  const steps = MODES[scale];
  const nTones = toneCountForRichness(richness);

  let prefix = '';
  let baseNumeral = 'I';
  let rootOffset = 0;
  const intervals: number[] = [];
  const pitchClasses: number[] = [];
  let forceFlatSpelling = false;

  if (degree >= 0 && degree <= 6) {
    const baseSemi = steps[degree];
    rootOffset = baseSemi;
    const diff = baseSemi - MAJOR_OFFSETS[degree];
    prefix = diff === -1 ? 'b' : diff === 1 ? '#' : '';
    baseNumeral = ROMAN_UPPER[degree];

    for (let k = 0; k < nTones; k++) {
      const deg = degree + 2 * k;
      const semi = Math.floor(deg / 7) * 12 + steps[deg % 7];
      intervals.push(semi - baseSemi);
      pitchClasses.push(normalizePitchClass(tonicPc + semi));
    }
  } else {
    // Borrowed chord (c7): bVII (major/maj7/maj9) for bright modes, V (major/7/9) for dark modes.
    const useFlatSeven = isFlatSevenBorrowedMode(scale);
    rootOffset = useFlatSeven ? 10 : 7;
    prefix = useFlatSeven ? 'b' : '';
    baseNumeral = useFlatSeven ? 'VII' : 'V';
    forceFlatSpelling = useFlatSeven;

    const fullIntervals = useFlatSeven ? [0, 4, 7, 11, 14] : [0, 4, 7, 10, 14];
    for (let k = 0; k < nTones; k++) {
      const iv = fullIntervals[k];
      intervals.push(iv);
      pitchClasses.push(normalizePitchClass(tonicPc + rootOffset + iv));
    }
  }

  const { isMinorOrDim, romanSuffix, nameSuffix } = analyzeChordQuality(intervals);
  const numeral = isMinorOrDim ? baseNumeral.toLowerCase() : baseNumeral;
  const symbol = `${prefix}${numeral}${romanSuffix}`;

  const chordRootPc = normalizePitchClass(tonicPc + rootOffset);
  const useFlats = forceFlatSpelling || shouldUseFlatSpelling(tonicPc, scale);
  const rootLetter = (useFlats ? FLAT_NAMES : SHARP_NAMES)[chordRootPc];
  const name = `${rootLetter}${nameSuffix}`;

  return {
    colorId,
    symbol,
    name,
    pitchClasses,
  };
};
