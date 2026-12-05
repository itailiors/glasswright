import { describe, expect, it } from 'vitest';
import {
  CRITIC_LINES,
  LIMITS,
  THEMES,
  audioLocked,
  colourLocked,
  deleted,
  emptyGallery,
  exportFailed,
  exportReady,
  hintDone,
  hintDraw,
  hintTap,
  hintTilt,
  paneLimit,
  paneTooSmall,
  progressionHintFor,
  reharmButton,
  reharmDone,
  reharmHint,
  richnessLabels,
  saved,
  selfCrossing,
  shareCaption,
} from '../../src/content';
import { PALETTE } from '../../src/palette';
import type { ScaleId } from '../../src/types';

const ALL_SCALES: readonly ScaleId[] = [
  'major',
  'minor',
  'dorian',
  'lydian',
  'mixolydian',
  'phrygian',
];

const VALID_COLOR_IDS = new Set(PALETTE.map((c) => c.id));
const MINOR_TITLE_WORDS = new Set(['at', 'in', 'of', 'and', 'by', 'on', 'to', 'after']);

// Matches Extended_Pictographic (emojis) while allowing U+2726 (✦) separately.
const EMOJI_RE = /\p{Extended_Pictographic}/u;

function hasBannedEmoji(text: string): boolean {
  const withoutAllowedStar = text.replace(/\u2726/g, '');
  return EMOJI_RE.test(withoutAllowedStar);
}

function countStars(text: string): number {
  return (text.match(/\u2726/g) ?? []).length;
}

function wordsOf(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

describe('THEMES', () => {
  it('contains exactly 60 themes with unique ids and titles', () => {
    expect(THEMES).toHaveLength(60);
    const ids = new Set(THEMES.map((t) => t.id));
    const titles = new Set(THEMES.map((t) => t.title));
    expect(ids.size).toBe(60);
    expect(titles.size).toBe(60);
  });

  it('has 2-4 word Title Case titles', () => {
    for (const theme of THEMES) {
      const words = wordsOf(theme.title);
      expect(words.length, theme.id).toBeGreaterThanOrEqual(2);
      expect(words.length, theme.id).toBeLessThanOrEqual(4);
      words.forEach((word, idx) => {
        if (idx > 0 && MINOR_TITLE_WORDS.has(word)) {
          return;
        }
        expect(word[0], `${theme.id}: ${word}`).toMatch(/[A-Z]/);
      });
    }
  });

  it('has 1-sentence blurbs of 10-22 words with varied openings', () => {
    const firstWordCounts = new Map<string, number>();
    const firstTwoWords = new Set<string>();

    for (const theme of THEMES) {
      const words = wordsOf(theme.blurb);
      expect(words.length, `${theme.id} (${words.length}w)`).toBeGreaterThanOrEqual(10);
      expect(words.length, `${theme.id} (${words.length}w)`).toBeLessThanOrEqual(22);
      expect(theme.blurb.endsWith('.'), theme.id).toBe(true);
      expect(theme.blurb.slice(0, -1), theme.id).not.toMatch(/[.!?]\s/);
      expect(hasBannedEmoji(theme.blurb), theme.id).toBe(false);

      const first = words[0].toLowerCase().replace(/[^a-z]/g, '');
      const second = words[1].toLowerCase().replace(/[^a-z]/g, '');
      firstWordCounts.set(first, (firstWordCounts.get(first) ?? 0) + 1);
      const pair = `${first} ${second}`;
      expect(firstTwoWords.has(pair), `Duplicate blurb start: ${pair}`).toBe(false);
      firstTwoWords.add(pair);
    }

    for (const [word, count] of firstWordCounts) {
      expect(count, `Opening word "${word}" used ${count} times`).toBeLessThanOrEqual(3);
    }
  });

  it('spreads across all six modes (8-12 each) and varied roots in [55, 67]', () => {
    const scaleCounts = new Map<ScaleId, number>();
    const roots = new Set<number>();

    for (const theme of THEMES) {
      expect(ALL_SCALES).toContain(theme.scale);
      scaleCounts.set(theme.scale, (scaleCounts.get(theme.scale) ?? 0) + 1);

      expect(Number.isInteger(theme.root), theme.id).toBe(true);
      expect(theme.root, theme.id).toBeGreaterThanOrEqual(55);
      expect(theme.root, theme.id).toBeLessThanOrEqual(67);
      roots.add(theme.root);

      expect(wordsOf(theme.mood), theme.id).toHaveLength(1);
    }

    for (const scale of ALL_SCALES) {
      const count = scaleCounts.get(scale) ?? 0;
      expect(count, `Scale ${scale}`).toBeGreaterThanOrEqual(8);
      expect(count, `Scale ${scale}`).toBeLessThanOrEqual(12);
    }
    expect(roots.size).toBeGreaterThanOrEqual(10);
  });

  it('has valid suggestedColors (3-4) and consistent progressionHint per theme', () => {
    for (const theme of THEMES) {
      expect(theme.suggestedColors.length, theme.id).toBeGreaterThanOrEqual(3);
      expect(theme.suggestedColors.length, theme.id).toBeLessThanOrEqual(4);
      for (const cid of theme.suggestedColors) {
        expect(VALID_COLOR_IDS.has(cid), `${theme.id}: invalid ${cid}`).toBe(true);
      }
      expect(theme.progressionHint, theme.id).toBe(
        progressionHintFor(theme.scale, theme.suggestedColors),
      );
      expect(theme.progressionHint.startsWith('Try '), theme.id).toBe(true);
      expect(theme.progressionHint.includes('#'), theme.id).toBe(false);
      expect(hasBannedEmoji(theme.progressionHint), theme.id).toBe(false);
    }
  });

  it('has 3 distinct valid captionStems per theme', () => {
    for (const theme of THEMES) {
      expect(theme.captionStems, theme.id).toHaveLength(3);
      expect(new Set(theme.captionStems).size, theme.id).toBe(3);

      for (const stem of theme.captionStems) {
        expect(stem.length, `${theme.id}: ${stem}`).toBeGreaterThan(0);
        expect(stem.length, `${theme.id}: ${stem}`).toBeLessThanOrEqual(60);
        expect(stem.includes('#'), `${theme.id}: hashtag in stem`).toBe(false);
        expect(hasBannedEmoji(stem), `${theme.id}: emoji in stem`).toBe(false);
        expect(countStars(stem), `${theme.id}: >1 star in stem`).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('LIMITS', () => {
  it('contains exactly 14 unique limit templates', () => {
    expect(LIMITS).toHaveLength(14);
    expect(new Set(LIMITS.map((l) => l.id)).size).toBe(14);
    expect(new Set(LIMITS.map((l) => l.label)).size).toBe(14);
  });

  it('has valid maxPanes, allowedColorIds, labels, and hints', () => {
    for (const limit of LIMITS) {
      expect(Number.isInteger(limit.maxPanes), limit.id).toBe(true);
      expect(limit.maxPanes, limit.id).toBeGreaterThanOrEqual(2);
      expect(limit.maxPanes, limit.id).toBeLessThanOrEqual(12);

      expect(limit.allowedColorIds.length, limit.id).toBeGreaterThan(0);
      expect(new Set(limit.allowedColorIds).size, limit.id).toBe(limit.allowedColorIds.length);
      for (const cid of limit.allowedColorIds) {
        expect(VALID_COLOR_IDS.has(cid), `${limit.id}: invalid ${cid}`).toBe(true);
      }

      if (limit.allowedColorIds.length < 3) {
        expect(limit.allowedColorIds.length, limit.id).toBeGreaterThanOrEqual(2);
        expect(limit.maxPanes, limit.id).toBeGreaterThanOrEqual(2);
      }

      const labelWords = wordsOf(limit.label);
      expect(labelWords.length, limit.id).toBeGreaterThanOrEqual(2);
      expect(labelWords.length, limit.id).toBeLessThanOrEqual(5);

      expect(limit.hint.length, limit.id).toBeGreaterThan(0);
      expect(limit.hint.length, limit.id).toBeLessThan(90);
      expect(limit.hint.endsWith('.'), limit.id).toBe(true);
    }
  });

  it('includes key palette varieties', () => {
    const hasAllEight = LIMITS.some((l) => l.allowedColorIds.length === 8);
    const hasThreeColours = LIMITS.some((l) => l.allowedColorIds.length === 3);
    const hasBellsOnly = LIMITS.some(
      (l) => l.allowedColorIds.join(',') === 'c4,c6,c7',
    );
    const hasPadsAndPlucks = LIMITS.some(
      (l) => l.allowedColorIds.join(',') === 'c0,c1,c2,c3,c5',
    );
    const hasWarmOnly = LIMITS.some(
      (l) => l.allowedColorIds.join(',') === 'c1,c4,c5,c7',
    );
    const hasCoolOnly = LIMITS.some(
      (l) => l.allowedColorIds.join(',') === 'c0,c2,c3,c6',
    );
    const hasFourChordSong = LIMITS.some(
      (l) => l.label === 'Four-Chord Song' && l.maxPanes === 4 && l.allowedColorIds.length === 8,
    );
    const hasTwoChordVamp = LIMITS.some(
      (l) =>
        l.label === 'Two-Chord Vamp' &&
        l.maxPanes === 2 &&
        l.allowedColorIds.join(',') === 'c0,c3',
    );

    expect(hasAllEight).toBe(true);
    expect(hasThreeColours).toBe(true);
    expect(hasBellsOnly).toBe(true);
    expect(hasPadsAndPlucks).toBe(true);
    expect(hasWarmOnly).toBe(true);
    expect(hasCoolOnly).toBe(true);
    expect(hasFourChordSong).toBe(true);
    expect(hasTwoChordVamp).toBe(true);
  });
});

describe('copy & shareCaption', () => {
  it('exports all required UI copy strings and critic lines', () => {
    expect(hintTap).toBe('Tap anywhere to hear the light');
    expect(reharmButton).toBe('Reharm');
    expect(reharmHint).toBe('Swap the chords, keep the shapes');
    expect(richnessLabels).toEqual({
      triad: 'Triads',
      seventh: 'Sevenths',
      ninth: 'Ninths',
    });
    for (const str of [
      hintDraw,
      hintTilt,
      hintDone,
      reharmDone,
      paneTooSmall,
      paneLimit(6),
      colourLocked,
      selfCrossing,
      saved,
      deleted,
      exportReady,
      exportFailed,
      audioLocked,
      emptyGallery,
    ]) {
      expect(str.length).toBeGreaterThan(0);
      expect(hasBannedEmoji(str)).toBe(false);
    }
    expect(paneLimit(1)).toContain('1 pane');
    expect(paneLimit(8)).toContain('8 panes');

    expect(CRITIC_LINES).toHaveLength(10);
    expect(new Set(CRITIC_LINES).size).toBe(10);
    for (const line of CRITIC_LINES) {
      expect(line.length).toBeLessThanOrEqual(80);
      expect(hasBannedEmoji(line)).toBe(false);
    }
  });

  it('builds accurate mode-specific progression hints', () => {
    expect(progressionHintFor('major', ['c0', 'c4', 'c5', 'c3'])).toBe('Try I, V, vi, IV');
    expect(progressionHintFor('major', ['c0', 'c6', 'c7'])).toBe('Try I, vii, bVII');
    expect(progressionHintFor('minor', ['c0', 'c6', 'c5', 'c7'])).toBe('Try i, bVII, bVI, V');
    expect(progressionHintFor('dorian', ['c0', 'c3', 'c5', 'c7'])).toBe('Try i, IV, vi°, V');
    expect(progressionHintFor('lydian', ['c0', 'c1', 'c3', 'c4'])).toBe('Try I, II, #iv°, V');
    expect(progressionHintFor('mixolydian', ['c0', 'c2', 'c6', 'c3'])).toBe(
      'Try I, iii°, bVII, IV',
    );
    expect(progressionHintFor('phrygian', ['c0', 'c1', 'c6', 'c7'])).toBe('Try i, bII, bvii, V');
  });

  it('generates deterministic, bounded shareCaptions for every theme and stem', () => {
    const dateStr = '2026-12-05';
    const requiredSuffix = `Glasswright · ${dateStr}`;

    for (const theme of THEMES) {
      for (let stemIdx = 0; stemIdx < 3; stemIdx++) {
        const a = shareCaption(theme, stemIdx, 6, dateStr);
        const b = shareCaption(theme, stemIdx, 6, dateStr);
        expect(a).toBe(b);
        expect(a.length, `${theme.id}[${stemIdx}]`).toBeLessThanOrEqual(140);
        expect(a.endsWith(requiredSuffix), `${theme.id}[${stemIdx}]`).toBe(true);
        expect(a.includes('#'), `${theme.id}[${stemIdx}]`).toBe(false);
        expect(hasBannedEmoji(a), `${theme.id}[${stemIdx}]`).toBe(false);
      }
    }
  });
});
