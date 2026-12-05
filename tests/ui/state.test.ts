import { describe, expect, it } from 'vitest';
import { reharmDone } from '../../src/content';
import {
  chordFor,
  polygonCentroid,
  voiceChord,
  windowIsValid,
} from '../../src/engine';
import {
  BPM_MAX,
  BPM_MIN,
  STYLE_IDS,
  defaultGroove,
  periodFor,
} from '../../src/groove';
import { PALETTE, colorById } from '../../src/palette';
import type { Commission, GlassWindow, Point, Richness, ScaleId, VoiceId } from '../../src/types';
import { stepFeelGroove, styleChangeGroove } from '../../src/ui/band';
import {
  DEFAULT_RICHNESS,
  DEFAULT_ROOT,
  DEFAULT_SCALE,
  SCALE_OPTIONS,
  VOICE_GLYPH,
  swatchLabel,
} from '../../src/ui/constants';
import {
  MAX_HISTORY,
  MAX_PANES_GLOBAL,
  MAX_PERIOD_SEC,
  createEditorState,
  createStarterWindow,
  editorReducer,
} from '../../src/ui/state';

const TRI_A: Point[] = [
  { x: 0.1, y: 0.1 },
  { x: 0.3, y: 0.1 },
  { x: 0.2, y: 0.3 },
];

const TRI_B: Point[] = [
  { x: 0.6, y: 0.6 },
  { x: 0.85, y: 0.6 },
  { x: 0.72, y: 0.85 },
];

const SQUARE_C: Point[] = [
  { x: 0.2, y: 0.2 },
  { x: 0.5, y: 0.2 },
  { x: 0.5, y: 0.5 },
  { x: 0.2, y: 0.5 },
];

const COMMISSION: Commission = {
  date: '2026-12-05',
  title: 'Winter Rose',
  blurb: 'Cold light.',
  scale: 'dorian',
  root: 62,
  maxPanes: 4,
  allowedColorIds: ['c0', 'c1', 'c4'],
  shareCaption: 'Winter Rose',
};

function emptyWindow(): GlassWindow {
  const groove = defaultGroove('lofi');
  return {
    version: 1,
    panes: [],
    scale: 'major',
    root: 60,
    richness: 'ninth',
    groove,
    ray: { periodSec: periodFor(groove), angle: 0 },
  };
}

describe('editorReducer', () => {
  it('adds valid panes and rejects slivers, <3 points, >12 points, and self-crossings', () => {
    let s = createEditorState(emptyWindow());

    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_A, colorId: 'c0' });
    expect(s.present.panes).toHaveLength(1);
    expect(s.lastError).toBeNull();
    expect(s.selectedPaneId).toBe(s.present.panes[0].id);

    // Sliver: area = 0.5 * 0.01 * 0.01 = 0.00005 < 0.0008
    s = editorReducer(s, {
      type: 'ADD_PANE',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.11, y: 0.1 },
        { x: 0.1, y: 0.11 },
      ],
      colorId: 'c0',
    });
    expect(s.present.panes).toHaveLength(1);
    expect(s.lastError).toBe('Pane too small');

    // Too few points
    s = editorReducer(s, {
      type: 'ADD_PANE',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.4, y: 0.4 },
      ],
    });
    expect(s.present.panes).toHaveLength(1);
    expect(s.lastError).toBe('Need at least 3 corners');

    // Too many points (>12)
    const poly13 = Array.from({ length: 13 }, (_, i) => {
      const a = (i * Math.PI * 2) / 13;
      return { x: 0.5 + 0.2 * Math.cos(a), y: 0.5 + 0.2 * Math.sin(a) };
    });
    s = editorReducer(s, { type: 'ADD_PANE', points: poly13 });
    expect(s.present.panes).toHaveLength(1);
    expect(s.lastError).toBe('Too many corners');

    // Bowtie self-crossing
    s = editorReducer(s, {
      type: 'ADD_PANE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.6, y: 0.6 },
        { x: 0.6, y: 0.2 },
        { x: 0.2, y: 0.6 },
      ],
    });
    expect(s.present.panes).toHaveLength(1);
    expect(s.lastError).toBe('Edges cannot cross');
  });

  it('enforces the global 40-pane cap', () => {
    let s = createEditorState(emptyWindow());
    for (let i = 0; i < MAX_PANES_GLOBAL; i++) {
      s = editorReducer(s, { type: 'ADD_PANE', points: TRI_A, colorId: 'c0' });
    }
    expect(s.present.panes).toHaveLength(40);
    expect(s.lastError).toBeNull();

    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_B, colorId: 'c1' });
    expect(s.present.panes).toHaveLength(40);
    expect(s.lastError).toBe('Limit 40 panes');
  });

  it('enforces commission maxPanes and allowedColorIds, and allows Free Play toggle', () => {
    const comm5: Commission = { ...COMMISSION, maxPanes: 5 };
    let s = createEditorState(createStarterWindow(comm5), comm5);
    expect(s.present.panes).toHaveLength(4);
    expect(s.present.richness).toBe('ninth');
    expect(s.present.groove).toEqual(defaultGroove('lofi'));

    // Disallowed colour rejected
    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_B, colorId: 'c6' });
    expect(s.present.panes).toHaveLength(4);
    expect(s.lastError).toBe('Colour locked by commission');

    // Allowed colour up to maxPanes=5 succeeds
    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_B, colorId: 'c4' });
    expect(s.present.panes).toHaveLength(5);

    // 6th pane blocked by commission limit
    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_A, colorId: 'c0' });
    expect(s.present.panes).toHaveLength(5);
    expect(s.lastError).toBe('Limit 5 panes');

    // Toggle to Free Play lifts both limits without wiping work
    s = editorReducer(s, { type: 'TOGGLE_COMMISSION_ACTIVE', active: false });
    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_A, colorId: 'c6' });
    expect(s.present.panes).toHaveLength(6);
    expect(s.lastError).toBeNull();
  });

  it('keeps undo/redo depth capped at 40 steps and clears redo on new edit', () => {
    let s = createEditorState(emptyWindow());
    // 1 initial pane + 45 recolours = 46 edits (>40)
    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_A, colorId: 'c0' });
    const paneId = s.present.panes[0].id;
    for (let i = 1; i <= 45; i++) {
      const colorId = `c${i % 8}`;
      s = editorReducer(s, { type: 'RECOLOUR_PANE', paneId, colorId });
    }
    expect(s.past).toHaveLength(MAX_HISTORY);

    let undoCount = 0;
    while (s.past.length > 0) {
      s = editorReducer(s, { type: 'UNDO' });
      undoCount += 1;
    }
    expect(undoCount).toBe(40);
    expect(s.future).toHaveLength(40);

    // Redo one step, then edit -> redo stack cleared
    s = editorReducer(s, { type: 'REDO' });
    expect(s.future).toHaveLength(39);
    s = editorReducer(s, { type: 'SET_SCALE', scale: 'lydian' });
    expect(s.future).toHaveLength(0);
  });

  it('coalesces continuous MOVE_PANE, MOVE_VERTEX, and SET_RAY drags into a single undo step', () => {
    let s = createEditorState(emptyWindow());
    s = editorReducer(s, { type: 'ADD_PANE', points: SQUARE_C, colorId: 'c0' });
    const paneId = s.present.panes[0].id;
    const baseHistoryLen = s.past.length;

    // Coalesced pane translation across 4 pointermove ticks
    for (let i = 0; i < 4; i++) {
      s = editorReducer(s, { type: 'MOVE_PANE', paneId, dx: 0.02, dy: 0.01, coalesce: true });
    }
    expect(s.past).toHaveLength(baseHistoryLen);
    expect(s.present.panes[0].points[0].x).toBeCloseTo(0.28, 6);

    s = editorReducer(s, { type: 'COMMIT_DRAG' });
    expect(s.past).toHaveLength(baseHistoryLen + 1);

    // Single undo restores pre-drag position
    s = editorReducer(s, { type: 'UNDO' });
    expect(s.present.panes[0].points[0].x).toBeCloseTo(0.2, 6);
    expect(s.past).toHaveLength(baseHistoryLen);

    // Coalesced vertex drag + CANCEL_DRAG restores origin without adding history
    s = editorReducer(s, {
      type: 'MOVE_VERTEX',
      paneId,
      vertexIndex: 2,
      point: { x: 0.65, y: 0.65 },
      coalesce: true,
    });
    expect(s.present.panes[0].points[2]).toEqual({ x: 0.65, y: 0.65 });
    s = editorReducer(s, { type: 'CANCEL_DRAG' });
    expect(s.present.panes[0].points[2]).toEqual({ x: 0.5, y: 0.5 });
    expect(s.past).toHaveLength(baseHistoryLen);

    // Coalesced ray drag commits as 1 step
    s = editorReducer(s, { type: 'SET_RAY', angle: 0.5, coalesce: true });
    s = editorReducer(s, { type: 'SET_RAY', angle: 1.2, coalesce: true });
    s = editorReducer(s, { type: 'COMMIT_DRAG' });
    expect(s.past).toHaveLength(baseHistoryLen + 1);
    expect(s.present.ray.angle).toBeCloseTo(1.2, 6);
  });

  it('rejects self-crossing vertex moves and restores previous polygon intact', () => {
    let s = createEditorState(emptyWindow());
    s = editorReducer(s, { type: 'ADD_PANE', points: SQUARE_C, colorId: 'c2' });
    const paneId = s.present.panes[0].id;

    // Move vertex 0 across edge 1-2 so edge 3-0 intersects edge 1-2
    s = editorReducer(s, {
      type: 'MOVE_VERTEX',
      paneId,
      vertexIndex: 0,
      point: { x: 0.7, y: 0.35 },
    });

    expect(s.lastError).toBe('Edges cannot cross');
    expect(s.present.panes[0].points).toEqual(SQUARE_C);
  });

  it('supports recolour, delete, z-order reorder, scale/root/ray, replace, and selection cycling', () => {
    let s = createEditorState(emptyWindow());
    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_A, colorId: 'c0', id: 'p1' });
    s = editorReducer(s, { type: 'ADD_PANE', points: TRI_B, colorId: 'c1', id: 'p2' });
    s = editorReducer(s, { type: 'ADD_PANE', points: SQUARE_C, colorId: 'c2', id: 'p3' });

    expect(s.present.panes.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);

    // Reorder p1 forward -> ['p2', 'p1', 'p3'], then front -> ['p2', 'p3', 'p1']
    s = editorReducer(s, { type: 'REORDER_PANE', paneId: 'p1', direction: 'forward' });
    expect(s.present.panes.map((p) => p.id)).toEqual(['p2', 'p1', 'p3']);
    s = editorReducer(s, { type: 'REORDER_PANE', paneId: 'p1', direction: 'front' });
    expect(s.present.panes.map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);
    s = editorReducer(s, { type: 'REORDER_PANE', paneId: 'p1', direction: 'bottom' });
    expect(s.present.panes.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);

    // Recolour & Delete
    s = editorReducer(s, { type: 'RECOLOUR_PANE', paneId: 'p2', colorId: 'c7' });
    expect(s.present.panes[1].colorId).toBe('c7');

    s = editorReducer(s, { type: 'SELECT_PANE', paneId: 'p2' });
    s = editorReducer(s, { type: 'CYCLE_SELECTION', direction: 1 });
    expect(s.selectedPaneId).toBe('p3');
    s = editorReducer(s, { type: 'CYCLE_SELECTION', direction: 1 });
    expect(s.selectedPaneId).toBe('p1');

    s = editorReducer(s, { type: 'DELETE_PANE', paneId: 'p1' });
    expect(s.present.panes.map((p) => p.id)).toEqual(['p2', 'p3']);
    expect(s.selectedPaneId).toBeNull();

    // Scale, Root, Ray angle normalization (periodSec stays derived from groove)
    const derivedPeriod = periodFor(s.present.groove);
    s = editorReducer(s, { type: 'SET_SCALE', scale: 'major' });
    s = editorReducer(s, { type: 'SET_ROOT', root: 64 });
    s = editorReducer(s, { type: 'SET_RAY', angle: -Math.PI / 2 });
    expect(s.present.scale).toBe('major');
    expect(s.present.root).toBe(64);
    expect(s.present.ray.periodSec).toBe(derivedPeriod);
    expect(s.present.ray.angle).toBeCloseTo(1.5 * Math.PI, 6);

    // Replace window rejects invalid and accepts valid
    const invalidWin = { ...emptyWindow(), scale: 'invalid' as unknown as GlassWindow['scale'] };
    s = editorReducer(s, { type: 'REPLACE_WINDOW', window: invalidWin });
    expect(s.lastError).toBe('Invalid window');

    const fresh = createStarterWindow();
    s = editorReducer(s, { type: 'REPLACE_WINDOW', window: fresh, clearHistory: true });
    expect(s.present.panes).toHaveLength(4);
    expect(s.past).toHaveLength(0);
  });

  it('creates a valid 4-pane lo-fi ii9-V13-Imaj9-vi9 C major ninth starter window with varied voicings', () => {
    expect(DEFAULT_SCALE).toBe('major');
    expect(DEFAULT_ROOT).toBe(60);
    expect(DEFAULT_RICHNESS).toBe('ninth');
    expect(MAX_PERIOD_SEC).toBe(16);

    const starter = createStarterWindow();
    expect(windowIsValid(starter)).toBe(true);
    expect(starter.scale).toBe('major');
    expect(starter.root).toBe(60);
    expect(starter.richness).toBe('ninth');
    expect(starter.groove).toEqual(defaultGroove('lofi'));
    expect(starter.ray.periodSec).toBeCloseTo(periodFor(starter.groove), 9);
    expect(starter.panes.map((p) => p.colorId)).toEqual(['c1', 'c4', 'c0', 'c5']);

    // Left-to-right ordering
    const centroids = starter.panes.map((p) => polygonCentroid(p.points));
    for (let i = 1; i < centroids.length; i++) {
      expect(centroids[i].x).toBeGreaterThan(centroids[i - 1].x);
    }

    // Varied heights yield distinct inversions/voicings
    const voicingSignatures = starter.panes.map((p, i) => {
      const chord = chordFor(starter, p.colorId);
      return voiceChord(chord.pitchClasses, starter.richness, centroids[i].y).join(',');
    });
    expect(new Set(voicingSignatures).size).toBe(4);
  });

  it('handles SET_GROOVE with derived periodFor across bars 2/4 and BPM edges 60/160 as single undo steps', () => {
    let s = createEditorState(createStarterWindow());
    const baseGroove = s.present.groove;

    for (const bars of [2, 4] as const) {
      for (const bpm of [BPM_MIN, BPM_MAX]) {
        const nextGroove = { ...baseGroove, bars, bpm };
        s = editorReducer(s, { type: 'SET_GROOVE', groove: nextGroove });
        expect(s.present.groove.bars).toBe(bars);
        expect(s.present.groove.bpm).toBe(bpm);
        expect(s.present.ray.periodSec).toBeCloseTo(periodFor({ bars, bpm }), 9);
        expect(s.present.ray.periodSec).toBeLessThanOrEqual(MAX_PERIOD_SEC);
        expect(windowIsValid(s.present)).toBe(true);
      }
    }

    // Style change sets style defaults and announces style + BPM
    const houseGroove = styleChangeGroove(s.present.groove, 'house');
    s = editorReducer(s, { type: 'SET_GROOVE', groove: houseGroove });
    expect(s.present.groove.style).toBe('house');
    expect(s.present.groove.bpm).toBe(122);
    expect(s.present.groove.feel).toBe(0);
    expect(s.lastAnnouncement).toBe('Style House, 122 BPM');

    // Feel step announces feel name and is one undo step
    const feelNext = stepFeelGroove(s.present.groove);
    s = editorReducer(s, { type: 'SET_GROOVE', groove: feelNext });
    expect(s.present.groove.feel).toBe(1);
    expect(s.lastAnnouncement).toBe('Feel Deep');

    const prevStyleCount = s.past.length;
    s = editorReducer(s, { type: 'UNDO' });
    expect(s.past).toHaveLength(prevStyleCount - 1);
    expect(s.present.groove.feel).toBe(0);

    // Every style passes windowIsValid
    for (const style of STYLE_IDS) {
      s = editorReducer(s, {
        type: 'SET_GROOVE',
        groove: styleChangeGroove(s.present.groove, style),
      });
      expect(windowIsValid(s.present)).toBe(true);
    }
  });

  it('applies REHARM as a single undoable step while preserving pane ids and shapes', () => {
    let s = createEditorState(createStarterWindow());
    const before = s.present;
    const beforeColors = before.panes.map((p) => p.colorId);

    s = editorReducer(s, { type: 'REHARM', seed: 42 });
    expect(windowIsValid(s.present)).toBe(true);
    expect(s.past).toHaveLength(1);
    expect(s.lastAnnouncement).toBe(reharmDone);
    expect(s.present.panes.map((p) => p.id)).toEqual(before.panes.map((p) => p.id));
    expect(s.present.panes.map((p) => p.points)).toEqual(before.panes.map((p) => p.points));
    expect(s.present.panes.map((p) => p.colorId)).not.toEqual(beforeColors);

    // Single undo restores the exact pre-reharm progression
    s = editorReducer(s, { type: 'UNDO' });
    expect(s.present).toEqual(before);
    expect(s.past).toHaveLength(0);
    expect(s.future).toHaveLength(1);

    // Redo restores the reharmonised progression
    s = editorReducer(s, { type: 'REDO' });
    expect(s.present.panes.map((p) => p.id)).toEqual(before.panes.map((p) => p.id));
    expect(s.present.panes.map((p) => p.colorId)).not.toEqual(beforeColors);

    // Respects active commission allowedColorIds
    let commState = createEditorState(createStarterWindow(COMMISSION), COMMISSION);
    commState = editorReducer(commState, { type: 'REHARM', seed: 7 });
    expect(windowIsValid(commState.present)).toBe(true);
    for (const pane of commState.present.panes) {
      expect(COMMISSION.allowedColorIds).toContain(pane.colorId);
    }
  });

  it('supports all 6 modes and 3 richness levels, rejects invalid values, and keeps windows valid', () => {
    expect(SCALE_OPTIONS.map((o) => o.id)).toEqual([
      'major',
      'minor',
      'dorian',
      'lydian',
      'mixolydian',
      'phrygian',
    ]);

    let s = createEditorState();
    expect(windowIsValid(s.present)).toBe(true);

    for (const mode of ['minor', 'dorian', 'lydian', 'mixolydian', 'phrygian', 'major'] as ScaleId[]) {
      s = editorReducer(s, { type: 'SET_SCALE', scale: mode });
      expect(s.present.scale).toBe(mode);
      expect(windowIsValid(s.present)).toBe(true);
    }

    // Legacy scale is ignored
    const beforeInvalidScale = s.present;
    s = editorReducer(s, { type: 'SET_SCALE', scale: 'pentatonic' as unknown as ScaleId });
    expect(s.present).toBe(beforeInvalidScale);

    for (const richness of ['triad', 'ninth', 'seventh'] as Richness[]) {
      s = editorReducer(s, { type: 'SET_RICHNESS', richness });
      expect(s.present.richness).toBe(richness);
      expect(windowIsValid(s.present)).toBe(true);
    }

    const beforeInvalidRichness = s.present;
    s = editorReducer(s, { type: 'SET_RICHNESS', richness: 'eleventh' as unknown as Richness });
    expect(s.present).toBe(beforeInvalidRichness);
  });
});

describe('swatchLabel and voice glyphs', () => {
  it('defines glyphs for every VoiceId and formats chord labels across mode/key/richness', () => {
    const allVoices: VoiceId[] = [
      'bell',
      'pad',
      'pluck',
      'rhodes',
      'kick',
      'snare',
      'hat',
      'clap',
      'sub',
    ];
    for (const v of allVoices) {
      expect(VOICE_GLYPH[v].length).toBeGreaterThan(0);
    }

    const win = createStarterWindow(); // C major, ninth
    const cobalt = colorById('c0')!;
    const sienna = colorById('c5')!;
    const champagne = colorById('c7')!;

    const c0Label = swatchLabel(win, cobalt);
    expect(c0Label.symbol).toBe('Imaj9');
    expect(c0Label.name).toBe('Cmaj9');
    expect(c0Label.glyph).toBe('○');
    expect(c0Label.ariaLabel).toBe('Chartres Cobalt: Imaj9, Cmaj9, pad');

    const c5Label = swatchLabel(win, sienna);
    expect(c5Label.symbol).toBe('vi9');
    expect(c5Label.name).toBe('Am9');

    const c7Locked = swatchLabel(win, champagne, true);
    expect(c7Locked.symbol).toBe('bVIImaj9');
    expect(c7Locked.name).toBe('Bbmaj9');
    expect(c7Locked.ariaLabel).toContain(', locked by commission');

    // Changing richness -> triad
    const triadWin: GlassWindow = { ...win, richness: 'triad' };
    expect(swatchLabel(triadWin, cobalt).name).toBe('C');
    expect(swatchLabel(triadWin, sienna).name).toBe('Am');

    // Changing mode + key -> D dorian seventh
    const dDorianWin: GlassWindow = { ...win, scale: 'dorian', root: 62, richness: 'seventh' };
    expect(swatchLabel(dDorianWin, cobalt).symbol).toBe('i7');
    expect(swatchLabel(dDorianWin, cobalt).name).toBe('Dm7');
    for (const color of PALETTE) {
      const info = swatchLabel(dDorianWin, color);
      expect(info.symbol.length).toBeGreaterThan(0);
      expect(info.name.length).toBeGreaterThan(0);
    }
  });
});
