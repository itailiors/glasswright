import { describe, expect, it } from 'vitest';
import { BPM_MAX, BPM_MIN, STYLES, STYLE_IDS, defaultGroove } from '../../src/groove';
import type { ChordStyleId } from '../../src/types';
import {
  CHORD_STYLE_OPTIONS,
  DROP_ANNOUNCEMENT,
  LAYER_IDS,
  announceFeelChange,
  announceStyleChange,
  barsAriaLabel,
  bpmAriaLabel,
  createInitialPlaybackState,
  describeGrooveChange,
  feelAriaLabel,
  feelName,
  layerAriaLabel,
  setBarsGroove,
  setBpmGroove,
  setChordStyleGroove,
  stepFeelGroove,
  styleChangeGroove,
  toggleLayerGroove,
  transitionPlayback,
} from '../../src/ui/band';

describe('band groove helpers', () => {
  it('changes style to its default bpm, chordStyle, and feel 0 while preserving bars and layers', () => {
    const start = {
      ...defaultGroove('lofi'),
      bars: 2 as const,
      feel: 2 as const,
      humanize: 7,
      layers: { chords: true, arp: false, bass: true, drums: false },
    };
    const snapshot = JSON.stringify(start);

    for (const style of STYLE_IDS) {
      const next = styleChangeGroove(start, style);
      expect(next.style).toBe(style);
      expect(next.bpm).toBe(STYLES[style].bpm);
      expect(next.chordStyle).toBe(STYLES[style].chordStyle);
      expect(next.feel).toBe(0);
      expect(next.bars).toBe(2);
      expect(next.humanize).toBe(7);
      expect(next.layers).toEqual({ chords: true, arp: false, bass: true, drums: false });
      expect(next.layers).not.toBe(start.layers);
    }

    expect(JSON.stringify(start)).toBe(snapshot);
  });

  it('steps feel 0 -> 1 -> 2 -> 3 -> 0 immutably', () => {
    let g = defaultGroove('lofi');
    expect(g.feel).toBe(0);
    expect(feelName(g)).toBe('Dusty');

    g = stepFeelGroove(g);
    expect(g.feel).toBe(1);
    expect(feelName(g)).toBe('Late night');

    g = stepFeelGroove(g);
    expect(g.feel).toBe(2);
    expect(feelName(g)).toBe('Rainy');

    g = stepFeelGroove(g);
    expect(g.feel).toBe(3);
    expect(feelName(g)).toBe('Float');

    const prev = g;
    g = stepFeelGroove(g);
    expect(g.feel).toBe(0);
    expect(prev.feel).toBe(3);
    expect(g).not.toBe(prev);
    expect(g.layers).not.toBe(prev.layers);
  });

  it('toggles layers immutably without mutating the source groove or layers object', () => {
    const base = defaultGroove('house');
    const before = JSON.stringify(base);

    for (const layer of LAYER_IDS) {
      const toggledOff = toggleLayerGroove(base, layer);
      expect(toggledOff).not.toBe(base);
      expect(toggledOff.layers).not.toBe(base.layers);
      expect(toggledOff.layers[layer]).toBe(false);
      for (const other of LAYER_IDS) {
        if (other !== layer) {
          expect(toggledOff.layers[other]).toBe(true);
        }
      }

      const toggledBack = toggleLayerGroove(toggledOff, layer);
      expect(toggledBack.layers[layer]).toBe(true);
      expect(toggledOff.layers[layer]).toBe(false);
    }

    expect(JSON.stringify(base)).toBe(before);
  });

  it('clamps BPM to 60..160 and updates bars and chord styles cleanly', () => {
    const base = defaultGroove('lofi');
    expect(setBpmGroove(base, 40).bpm).toBe(BPM_MIN);
    expect(setBpmGroove(base, 220).bpm).toBe(BPM_MAX);
    expect(setBpmGroove(base, 122.4).bpm).toBe(122);
    expect(setBarsGroove(base, 2).bars).toBe(2);
    expect(setBarsGroove(setBarsGroove(base, 2), 4).bars).toBe(4);

    const chordIds: ChordStyleId[] = ['block', 'arpUp', 'upDown', 'outsideIn', 'broken'];
    for (const cs of chordIds) {
      expect(setChordStyleGroove(base, cs).chordStyle).toBe(cs);
    }
  });
});

describe('band labels and aria announcements', () => {
  it('exposes friendly chord style labels and exact aria announcements', () => {
    expect(CHORD_STYLE_OPTIONS).toEqual([
      { id: 'block', label: 'Block' },
      { id: 'arpUp', label: 'Arpeggio up' },
      { id: 'upDown', label: 'Up-down' },
      { id: 'outsideIn', label: 'Outside-in' },
      { id: 'broken', label: 'Broken' },
    ]);

    expect(announceStyleChange('house', 122)).toBe('Style House, 122 BPM');
    expect(announceFeelChange('lofi', 1)).toBe('Feel Late night');
    expect(DROP_ANNOUNCEMENT).toBe('Drop queued');

    const lofi = defaultGroove('lofi');
    const house = styleChangeGroove(lofi, 'house');
    expect(describeGrooveChange(lofi, house)).toBe('Style House, 122 BPM');
    expect(describeGrooveChange(lofi, stepFeelGroove(lofi))).toBe('Feel Late night');
    expect(describeGrooveChange(lofi, setBpmGroove(lofi, 96))).toBe('96 BPM');
    expect(describeGrooveChange(lofi, setBarsGroove(lofi, 2))).toBe('2 bars');
    expect(describeGrooveChange(lofi, setChordStyleGroove(lofi, 'arpUp'))).toBe(
      'Chord style Arpeggio up',
    );
    expect(describeGrooveChange(lofi, toggleLayerGroove(lofi, 'drums'))).toBe('Drums off');

    expect(layerAriaLabel('bass', true)).toBe('Bass layer, on');
    expect(layerAriaLabel('bass', false)).toBe('Bass layer, off');
    expect(feelAriaLabel(lofi)).toBe('Variation feel: Dusty. Press for next feel');
    expect(bpmAriaLabel(82)).toBe('Tempo 82 BPM');
    expect(barsAriaLabel(4, true)).toBe('4 bars loop, selected');
    expect(barsAriaLabel(2, false)).toBe('2 bars loop');
  });
});

describe('first-tap playback state machine', () => {
  it('unlocks audio and starts playback on first tap while consuming only the first stage tap', () => {
    const initial = createInitialPlaybackState();
    expect(initial).toEqual({ audioUnlocked: false, isPlaying: false });

    const firstTap = transitionPlayback(initial, 'STAGE_TAP');
    expect(firstTap).toEqual({
      state: { audioUnlocked: true, isPlaying: true },
      shouldUnlock: true,
      shouldStart: true,
      shouldStop: false,
      consumeStageTap: true,
    });

    // Subsequent stage taps pass through to drawing/editing without restarting audio
    const secondTap = transitionPlayback(firstTap.state, 'STAGE_TAP');
    expect(secondTap).toEqual({
      state: firstTap.state,
      shouldUnlock: false,
      shouldStart: false,
      shouldStop: false,
      consumeStageTap: false,
    });

    // Play/Pause toggles once unlocked
    const paused = transitionPlayback(firstTap.state, 'TOGGLE_PLAY');
    expect(paused).toEqual({
      state: { audioUnlocked: true, isPlaying: false },
      shouldUnlock: false,
      shouldStart: false,
      shouldStop: true,
      consumeStageTap: false,
    });

    const resumed = transitionPlayback(paused.state, 'TOGGLE_PLAY');
    expect(resumed).toEqual({
      state: { audioUnlocked: true, isPlaying: true },
      shouldUnlock: false,
      shouldStart: true,
      shouldStop: false,
      consumeStageTap: false,
    });
  });

  it('starts playback immediately when first gesture is a control or play button', () => {
    const initial = createInitialPlaybackState();

    const fromControl = transitionPlayback(initial, 'CONTROL_GESTURE');
    expect(fromControl.state).toEqual({ audioUnlocked: true, isPlaying: true });
    expect(fromControl.shouldUnlock).toBe(true);
    expect(fromControl.shouldStart).toBe(true);
    expect(fromControl.consumeStageTap).toBe(false);

    const fromPlay = transitionPlayback(initial, 'TOGGLE_PLAY');
    expect(fromPlay.state).toEqual({ audioUnlocked: true, isPlaying: true });
    expect(fromPlay.shouldUnlock).toBe(true);
    expect(fromPlay.shouldStart).toBe(true);
    expect(fromPlay.consumeStageTap).toBe(false);
  });
});
