export type LimitTemplate = {
  id: string;
  label: string;
  maxPanes: number;
  allowedColorIds: string[];
  hint: string;
};

export const LIMITS: readonly LimitTemplate[] = [
  {
    id: 'full-palette-eight',
    label: 'Eight Panes, Full Box',
    maxPanes: 8,
    allowedColorIds: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'],
    hint: 'Every glass colour is open; make eight panes sing together.',
  },
  {
    id: 'five-panes-three-colours',
    label: 'Five Panes, Three Colours',
    maxPanes: 5,
    allowedColorIds: ['c0', 'c1', 'c4'],
    hint: 'One pad, one pluck, and one bell for a tight little triad.',
  },
  {
    id: 'bells-only',
    label: 'Seven Panes, Bells Only',
    maxPanes: 7,
    allowedColorIds: ['c4', 'c6', 'c7'],
    hint: 'Clear upper chimes only; vary pane sizes to shape the decay.',
  },
  {
    id: 'pads-and-plucks',
    label: 'Nine Panes, No Bells',
    maxPanes: 9,
    allowedColorIds: ['c0', 'c1', 'c2', 'c3', 'c5'],
    hint: 'Rich pads and crisp plucks without high bell overtones.',
  },
  {
    id: 'warm-glass-only',
    label: 'Eight Panes, Warm Glass',
    maxPanes: 8,
    allowedColorIds: ['c1', 'c4', 'c5', 'c7'],
    hint: 'Ruby, amber, sienna, and champagne glow like a hearth.',
  },
  {
    id: 'cool-glass-only',
    label: 'Eight Panes, Cool Glass',
    maxPanes: 8,
    allowedColorIds: ['c0', 'c2', 'c3', 'c6'],
    hint: 'Cobalt, emerald, amethyst, and teal cast a calm twilight.',
  },
  {
    id: 'minimal-trio',
    label: 'Three Panes, Full Box',
    maxPanes: 3,
    allowedColorIds: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'],
    hint: 'Only three cuts allowed, so let overlapping shapes do the work.',
  },
  {
    id: 'grand-rose-twelve',
    label: 'Twelve Panes, Full Box',
    maxPanes: 12,
    allowedColorIds: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'],
    hint: 'A full dozen panes to build intricate leaded geometry.',
  },
  {
    id: 'two-tone-study',
    label: 'Six Panes, Two Colours',
    maxPanes: 6,
    allowedColorIds: ['c0', 'c4'],
    hint: 'Just cobalt and amber; rhythm and size carry the whole piece.',
  },
  {
    id: 'emerald-garden',
    label: 'Six Panes, Three Greens',
    maxPanes: 6,
    allowedColorIds: ['c2', 'c6', 'c7'],
    hint: 'Emerald pads with teal and champagne bells for airy depth.',
  },
  {
    id: 'velvet-dusk',
    label: 'Ten Panes, Jewel Tones',
    maxPanes: 10,
    allowedColorIds: ['c0', 'c1', 'c3', 'c4'],
    hint: 'Deep cathedral hues balanced by a single bright amber accent.',
  },
  {
    id: 'plucks-and-chimes',
    label: 'Seven Panes, Bright Plucks',
    maxPanes: 7,
    allowedColorIds: ['c1', 'c3', 'c5', 'c6', 'c7'],
    hint: 'No sustained pads today; weave rhythmic plucks and light bells.',
  },
  {
    id: 'four-chord-song',
    label: 'Four-Chord Song',
    maxPanes: 4,
    allowedColorIds: ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'],
    hint: 'Four panes and every colour open; build a classic four-chord loop.',
  },
  {
    id: 'two-chord-vamp',
    label: 'Two-Chord Vamp',
    maxPanes: 2,
    allowedColorIds: ['c0', 'c3'],
    hint: 'Just two panes and two chords to lock in a steady harmonic groove.',
  },
];
