export const GALLERY_STRINGS = {
  // Shared
  close: 'Close',
  cancel: 'Cancel',

  // GalleryModal
  galleryTitle: 'Gallery',
  saveCurrentBtn: '+ Save current',
  saveTitlePlaceholder: 'Name this window…',
  saveTitleLabel: 'Window title',
  capNotice: (max: number) =>
    `Gallery is at its ${max}-window limit. Saving another replaces the oldest window.`,
  droppedOldestNotice: (count: number) =>
    count === 1
      ? 'Gallery reached 36 windows — the oldest window was removed.'
      : `Gallery reached 36 windows — ${count} oldest windows were removed.`,
  quotaNotice:
    'Browser storage is tight — trimmed older saves to make room.',
  quotaFailedNotice:
    'Browser storage is full; this save is kept for this session only.',
  duplicatedNotice: 'Window duplicated',
  renamedNotice: 'Window renamed',
  openAction: 'Open',
  duplicateAction: 'Duplicate',
  deleteAction: 'Delete',
  confirmDeletePrompt: 'Delete?',
  confirmDeleteYes: 'Delete',
  confirmDeleteNo: 'Cancel',
  paneCount: (n: number) => (n === 1 ? '1 pane' : `${n} panes`),
  freePlayLabel: 'Free Play',
  commissionBadge: (date: string) => `Daily · ${date}`,

  // ExportSheet
  exportTitle: 'Export & Share',
  exportPreviewLabel: '9:16 Share card preview',
  showTitleDateToggle: 'Show title & date',
  captionLabel: 'Share caption',
  copyButton: 'Copy',
  copiedButton: 'Copied',
  copyFailedNotice: 'Copy unavailable — select the caption text manually.',
  midiCta: 'Download MIDI',
  midiSub: 'Multi-track MIDI (chords, arp, bass, drums)',
  wavCta: 'Download WAV loop',
  wavSub: 'Seamless 16-bit PCM stereo loop',
  wavRendering: 'Rendering WAV…',
  wavUnsupportedNotice:
    'WAV loop export is not supported in this browser (OfflineAudioContext unavailable).',
  wavFailedNotice:
    'WAV loop could not be rendered here — try MIDI or PNG instead.',
  pngCta: 'Save PNG card',
  pngSaving: 'Rendering PNG…',
  clipCta: 'Record loop clip',
  clipRecording: (pct: number) => `Recording loop… ${pct}%`,
  clipPreRollHint: 'Seeding reverb tail, then capturing seamless loop…',
  clipCancelled: 'Loop recording cancelled.',
  clipUnsupportedNotice:
    'Video recording is not supported in this browser (such as iOS Safari without MediaRecorder). Save the PNG card or MIDI progression instead.',
  clipFailedNotice:
    'Loop clip could not be recorded here — try saving the PNG card instead.',
  shareCta: 'Share',
  shareReadyHint: 'Ready to save or share.',
  downloadedNotice: (name: string) => `Saved ${name}`,
  noChordsLabel: 'No panes yet',
} as const;
