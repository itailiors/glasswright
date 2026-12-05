export const CHECK_REASONS = {
  invalidWindow: 'Window is not valid.',
  tooFewPanes: 'Add at least 3 panes.',
  tooFewPanesTwo: 'Add at least 2 panes.',
  noPlayerPane: 'Draw at least one pane of your own.',
  tooManyPanes: 'Too many panes for this commission.',
  forbiddenColor: 'Uses a colour not allowed for this commission.',
  tooFewChordsThree: 'Use at least 3 distinct chords.',
  tooFewChordsTwo: 'Use at least 2 distinct chords.',
} as const;

export type CheckReasonKey = keyof typeof CHECK_REASONS;
