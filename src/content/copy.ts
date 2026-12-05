import type { Richness, ScaleId } from '../types';
import type { Theme } from './themes';

export const hintTap = 'Tap anywhere to hear the light' as const;
export const hintDraw = 'Tap 3 corners or drag to cut a pane' as const;
export const hintTilt = 'Drag the gold sun to tilt the ray' as const;
export const hintDone = 'Your window is singing — explore freely' as const;

export const reharmButton = 'Reharm' as const;
export const reharmHint = 'Swap the chords, keep the shapes' as const;
export const reharmDone = 'Window reharmonised — new chords, same glass' as const;

export const richnessLabels: Record<Richness, string> = {
  triad: 'Triads',
  seventh: 'Sevenths',
  ninth: 'Ninths',
};

const MODE_ROMANS: Record<ScaleId, Record<string, string>> = {
  major: { c0: 'I', c1: 'ii', c2: 'iii', c3: 'IV', c4: 'V', c5: 'vi', c6: 'vii', c7: 'bVII' },
  minor: { c0: 'i', c1: 'ii°', c2: 'bIII', c3: 'iv', c4: 'v', c5: 'bVI', c6: 'bVII', c7: 'V' },
  dorian: { c0: 'i', c1: 'ii', c2: 'bIII', c3: 'IV', c4: 'v', c5: 'vi°', c6: 'bVII', c7: 'V' },
  lydian: { c0: 'I', c1: 'II', c2: 'iii', c3: '#iv°', c4: 'V', c5: 'vi', c6: 'vii', c7: 'bVII' },
  mixolydian: { c0: 'I', c1: 'ii', c2: 'iii°', c3: 'IV', c4: 'v', c5: 'vi', c6: 'bVII', c7: 'bVII' },
  phrygian: { c0: 'i', c1: 'bII', c2: 'bIII', c3: 'iv', c4: 'v°', c5: 'bVI', c6: 'bvii', c7: 'V' },
};

/** Builds a short musician-facing chord progression hint for a mode and list of palette colour IDs. */
export function progressionHintFor(mode: ScaleId, colorIds: readonly string[]): string {
  const table = MODE_ROMANS[mode];
  const numerals = colorIds.map((id) => table[id] ?? id);
  return `Try ${numerals.join(', ')}`;
}

export const paneTooSmall = 'Pane too small — draw a wider shape' as const;
export const paneLimit = (n: number): string =>
  `Commission limit reached (${n} ${n === 1 ? 'pane' : 'panes'} max)`;
export const colourLocked = 'Colour locked for today’s commission' as const;
export const selfCrossing = 'Edges cannot cross — adjust a corner' as const;
export const saved = 'Window saved to gallery' as const;
export const deleted = 'Window removed from gallery' as const;
export const exportReady = 'Export ready to save' as const;
export const exportFailed = 'Export could not complete — try PNG instead' as const;
export const audioLocked = 'Sound muted — tap anywhere to unlock audio' as const;

export const emptyGallery =
  'No saved windows yet. Cut a few panes and save your first piece.' as const;

export const CRITIC_LINES: readonly string[] = [
  'A daring geometry of light; the leadwork practically hums.',
  'Subtle restraint in the upper panes, rewarded by a luminous chord.',
  'Bold colour overlapping that turns afternoon sun into chamber music.',
  'Minimalist, architectural, and unexpectedly tender on the third beat.',
  'Like a pocket cathedral built by someone who trusts silence.',
  'Clever use of negative space—the uncoloured glass breathes beautifully.',
  'Crisp angles and warm resonance; a small triumph of leaded harmony.',
  'Playful asymmetry that resolves just before the ray leaves the frame.',
  'Rich low-register colour anchored by one unmistakable bell shimmer.',
  'Quietly assured composition; worthy of a sunny south-facing alcove.',
];

export function shareCaption(
  theme: Theme,
  stemIndex: number,
  panes: number,
  dateStr: string,
): string {
  const stems = theme.captionStems;
  const safeIndex =
    stems.length > 0
      ? ((Math.trunc(stemIndex) % stems.length) + stems.length) % stems.length
      : 0;
  const stem = (stems[safeIndex] ?? theme.title).replace(/#/g, '').trim();
  const paneLabel = panes === 1 ? '1 pane' : `${panes} panes`;
  const suffix = `Glasswright · ${dateStr.replace(/#/g, '')}`;
  const bridge = ` — ${theme.title} (${paneLabel}) · `;
  const full = `${stem}${bridge}${suffix}`;

  if (full.length <= 140) {
    return full;
  }

  const compactBridge = ` · ${paneLabel} · `;
  const compact = `${stem}${compactBridge}${suffix}`;
  if (compact.length <= 140) {
    return compact;
  }

  const maxStemLen = Math.max(0, 140 - compactBridge.length - suffix.length - 1);
  const clippedStem = maxStemLen > 0 ? `${stem.slice(0, maxStemLen).trimEnd()}…` : '';
  const result = `${clippedStem}${compactBridge}${suffix}`;
  return result.length <= 140 ? result : suffix.slice(0, 140);
}
