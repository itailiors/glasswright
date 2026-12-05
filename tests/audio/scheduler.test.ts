import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../../src/types';
import {
  DRUM_RETRIGGER_GUARD_SEC,
  INITIAL_DROP_STATE,
  LAYER_BUDGETS,
  LAYER_BUDGET_BASS,
  LAYER_BUDGET_CHORDS_ARP,
  LAYER_BUDGET_DRUMS,
  MAX_VOICES,
  PULSE_BASS_RELEASE_SEC,
  PULSE_HAT_DECAY_SEC,
  PULSE_KICK_DECAY_SEC,
  RETRIGGER_GUARD_SEC,
  STEAL_PROTECT_SEC,
  TrackedVoice,
  barDurationSec,
  barIndexAt,
  collectScheduledNotes,
  computeBandPulse,
  computePhase,
  dropRoleForBar,
  isLayerAllowedInDrop,
  pruneDropState,
  queueDrop,
  reanchorCycleStart,
  reanchorCycleStartForGroove,
  retriggerKey,
  selectVoiceToSteal,
  shouldAllowRetrigger,
} from '../../src/audio/scheduler';

const note = (paneId: string, timeSec: number, midi = 60): NoteEvent => ({
  paneId,
  timeSec,
  durationSec: 0.5,
  midi,
  velocity: 0.7,
  voice: 'pluck',
});

describe('audio/scheduler', () => {
  it('sets cap to 40 voices with 24/2/14 per-layer budgets and 40 ms steal protection', () => {
    expect(MAX_VOICES).toBe(40);
    expect(LAYER_BUDGET_CHORDS_ARP).toBe(24);
    expect(LAYER_BUDGET_BASS).toBe(2);
    expect(LAYER_BUDGET_DRUMS).toBe(14);
    expect(LAYER_BUDGETS.chords_arp + LAYER_BUDGETS.bass + LAYER_BUDGETS.drums).toBe(40);
    expect(STEAL_PROTECT_SEC).toBe(0.04);
    expect(DRUM_RETRIGGER_GUARD_SEC).toBe(0.015);
    expect(RETRIGGER_GUARD_SEC).toBe(0.06);
  });

  it('computes wrapped phase and preserves phase fraction on BPM change and beat position on bars change', () => {
    expect(computePhase(10.5, 2.0, 4.0)).toBeCloseTo(0.5, 8);
    expect(computePhase(1.5, 2.0, 4.0)).toBeCloseTo(3.5, 8);

    // Classic reanchorCycleStart preserves phase fraction
    const now = 5.0;
    const oldStart = 2.0;
    const newPeriod = 6.0;
    const newStart = reanchorCycleStart(now, oldStart, 4.0, newPeriod);
    const newPhase = computePhase(now, newStart, newPeriod);
    expect(newPhase / newPeriod).toBeCloseTo(0.75, 10);
    expect(newPhase).toBeCloseTo(4.5, 10);

    // Groove BPM change (4 bars, 120 -> 60 BPM): phase fraction preserved (6s / 8s = 0.75 -> 12s / 16s = 0.75)
    const bpmStart = reanchorCycleStartForGroove(
      6.0,
      0.0,
      { bpm: 120, bars: 4 },
      { bpm: 60, bars: 4 },
    );
    const bpmPhase = computePhase(6.0, bpmStart, 16.0);
    expect(bpmPhase / 16.0).toBeCloseTo(0.75, 10);

    // Groove bars change (120 BPM, 4 bars -> 2 bars): beat 10 mod 8 beats = beat 2 (= 1.0 s)
    // At 120 BPM (0.5 s/beat), t=5.0 s from cycleStart=0 is beat 10. New period is 4.0 s (8 beats).
    const barsShrinkStart = reanchorCycleStartForGroove(
      5.0,
      0.0,
      { bpm: 120, bars: 4 },
      { bpm: 120, bars: 2 },
    );
    const barsShrinkPhase = computePhase(5.0, barsShrinkStart, 4.0);
    expect(barsShrinkPhase).toBeCloseTo(1.0, 10); // beat 2 at 120 BPM

    // Groove bars change (120 BPM, 2 bars -> 4 bars) at beat 3 (t=1.5 s) keeps beat 3 (1.5 s)
    const barsGrowStart = reanchorCycleStartForGroove(
      1.5,
      0.0,
      { bpm: 120, bars: 2 },
      { bpm: 120, bars: 4 },
    );
    expect(computePhase(1.5, barsGrowStart, 8.0)).toBeCloseTo(1.5, 10);
  });

  it('collects notes cleanly across half-open lookahead windows and preserves 8 ms strum offsets', () => {
    const notes = [
      note('a', 0.0, 60),
      note('a', 0.008, 64),
      note('a', 0.016, 67),
      note('a', 0.024, 71),
      note('b', 1.25, 62),
      note('c', 3.95, 65),
    ];
    const period = 4.0;
    const cycleStart = 10.0;

    const collected: { paneId: string; midi: number; startTime: number }[] = [];
    for (let t = 10.0; t < 14.2; t += 0.12) {
      const end = Math.min(14.2, t + 0.12);
      const batch = collectScheduledNotes(notes, cycleStart, period, t, end);
      for (const item of batch) {
        collected.push({
          paneId: item.event.paneId,
          midi: item.event.midi,
          startTime: item.startTime,
        });
      }
    }

    expect(collected).toHaveLength(10);
    for (let i = 1; i < collected.length; i++) {
      expect(collected[i].startTime).toBeGreaterThanOrEqual(collected[i - 1].startTime);
    }
    expect(collected[0]).toEqual({ paneId: 'a', midi: 60, startTime: 10.0 });
    expect(collected[1].startTime - collected[0].startTime).toBeCloseTo(0.008, 9);
  });

  it('enforces 60 ms chord guard and 15 ms drum guard keyed layer:paneId:midi (53 ms hat rolls pass)', () => {
    const last = new Map<string, number>();
    expect(shouldAllowRetrigger(last, 'p1', 60, 1.0)).toBe(true);
    last.set(retriggerKey('p1', 60), 1.0);

    // Chords: 60 ms guard
    expect(shouldAllowRetrigger(last, 'p1', 60, 1.03)).toBe(false);
    expect(shouldAllowRetrigger(last, 'p1', 60, 1.059)).toBe(false);
    expect(shouldAllowRetrigger(last, 'p1', 64, 1.008)).toBe(true);
    expect(shouldAllowRetrigger(last, 'p2', 60, 1.01)).toBe(true);
    expect(shouldAllowRetrigger(last, 'p1', 60, 1.06)).toBe(true);

    // Drums: 15 ms guard keyed by layer:paneId:midi (does not collide with chord key)
    expect(shouldAllowRetrigger(last, 'p1', 60, 1.01, undefined, 'drums')).toBe(true);
    last.set(retriggerKey('band:drums', 42, 'drums'), 1.0);
    expect(retriggerKey('band:drums', 42, 'drums')).toBe('drums:band:drums:42');

    // Within 15 ms -> blocked; at 53 ms (fast trap/lofi hat roll) -> allowed
    expect(shouldAllowRetrigger(last, 'band:drums', 42, 1.01, undefined, 'drums')).toBe(false);
    expect(shouldAllowRetrigger(last, 'band:drums', 42, 1.015, undefined, 'drums')).toBe(true);
    expect(shouldAllowRetrigger(last, 'band:drums', 42, 1.053, undefined, 'drums')).toBe(true);
  });

  it('never steals kick or bass, protects non-drum voices < 40 ms, and steals quietest then oldest', () => {
    const now = 2.0;
    const youngQuiet: TrackedVoice = {
      id: 1,
      voice: 'pad',
      layer: 'chords',
      startTime: 1.98, // 20 ms old -> protected
      endTime: 2.8,
      durationSec: 0.5,
      velocity: 0.05,
    };
    const eligibleLoud: TrackedVoice = {
      id: 2,
      voice: 'pluck',
      layer: 'chords',
      startTime: 1.95, // 50 ms old -> eligible
      endTime: 2.6,
      durationSec: 0.6,
      velocity: 0.9,
    };
    const eligibleQuiet: TrackedVoice = {
      id: 3,
      voice: 'pluck',
      layer: 'chords',
      startTime: 1.5,
      endTime: 2.1,
      durationSec: 0.6,
      velocity: 0.4,
    };
    const kickVoice: TrackedVoice = {
      id: 4,
      voice: 'kick',
      layer: 'drums',
      startTime: 1.0,
      endTime: 2.25,
      durationSec: 0.25,
      velocity: 0.1,
    };
    const bassVoice: TrackedVoice = {
      id: 5,
      voice: 'sub',
      layer: 'bass',
      startTime: 1.0,
      endTime: 2.5,
      durationSec: 1.5,
      velocity: 0.1,
    };
    const youngHat: TrackedVoice = {
      id: 6,
      voice: 'hat',
      layer: 'drums',
      startTime: 1.99, // 10 ms old, drum -> NOT protected by 40 ms rule
      endTime: 2.05,
      durationSec: 0.04,
      velocity: 0.2,
    };

    expect(selectVoiceToSteal([youngQuiet, eligibleLoud], now)?.id).toBe(2);
    expect(selectVoiceToSteal([youngQuiet, eligibleLoud, eligibleQuiet], now)?.id).toBe(3);

    // Kick & bass are never stolen even when quiet and old
    expect(selectVoiceToSteal([kickVoice, bassVoice], now)).toBeNull();
    expect(selectVoiceToSteal([kickVoice, bassVoice, eligibleLoud], now)?.id).toBe(2);

    // Young non-kick drum CAN be stolen; young chord voice CANNOT
    expect(selectVoiceToSteal([youngQuiet, youngHat], now)?.id).toBe(6);

    // Equal level eligible voices -> oldest startTime wins
    const a: TrackedVoice = {
      id: 10,
      voice: 'pad',
      startTime: 1.5,
      endTime: 3.0,
      durationSec: 1.0,
      velocity: 0.5,
    };
    const b: TrackedVoice = {
      id: 11,
      voice: 'pad',
      startTime: 1.2,
      endTime: 3.0,
      durationSec: 1.0,
      velocity: 0.5,
    };
    expect(selectVoiceToSteal([a, b], now)?.id).toBe(11);
  });

  it('computes bar indices, Drop timeline roles, and layer allow rules purely', () => {
    const barSec = barDurationSec(120); // 2.0 s per bar
    expect(barSec).toBeCloseTo(2.0, 8);
    expect(barIndexAt(0.0, 0, barSec)).toBe(0);
    expect(barIndexAt(1.99, 0, barSec)).toBe(0);
    expect(barIndexAt(2.0, 0, barSec)).toBe(1);

    // Drop triggered during bar 1 -> bar 2 is drop, bar 3 is impact, bar 4 is normal again
    const s1 = queueDrop(INITIAL_DROP_STATE, 1);
    expect(s1).toEqual({ dropBar: 2, impactBar: 3 });
    // Re-triggering during bar 2 is a no-op
    expect(queueDrop(s1, 2)).toEqual(s1);

    expect(dropRoleForBar(s1, 1)).toBe('normal');
    expect(dropRoleForBar(s1, 2)).toBe('drop');
    expect(dropRoleForBar(s1, 3)).toBe('impact');

    expect(isLayerAllowedInDrop('chords', 'drop')).toBe(true);
    expect(isLayerAllowedInDrop('arp', 'drop')).toBe(false);
    expect(isLayerAllowedInDrop('bass', 'drop')).toBe(false);
    expect(isLayerAllowedInDrop('drums', 'drop')).toBe(false);
    expect(isLayerAllowedInDrop('drums', 'impact')).toBe(true);

    expect(pruneDropState(s1, 3)).toEqual(s1);
    expect(pruneDropState(s1, 4)).toEqual(INITIAL_DROP_STATE);
  });

  it('computes smoothed bandPulse envelopes for kick, bass, and hat', () => {
    const events = [
      { kind: 'kick' as const, startTime: 1.0, endTime: 1.0 + PULSE_KICK_DECAY_SEC, velocity: 0.9 },
      { kind: 'bass' as const, startTime: 1.0, endTime: 1.5, velocity: 0.8 },
      { kind: 'hat' as const, startTime: 1.0, endTime: 1.0 + PULSE_HAT_DECAY_SEC, velocity: 0.6 },
    ];

    expect(computeBandPulse(events, 0.99)).toEqual({ kick: 0, bass: 0, hat: 0 });

    const atOnset = computeBandPulse(events, 1.0);
    expect(atOnset.kick).toBeCloseTo(0.9, 6);
    expect(atOnset.bass).toBeCloseTo(0.8, 6);
    expect(atOnset.hat).toBeCloseTo(0.6, 6);

    // At +90 ms: hat (60 ms) decayed to 0, kick (180 ms) at 0.25*vel, bass still held at 0.8
    const at90 = computeBandPulse(events, 1.09);
    expect(at90.hat).toBe(0);
    expect(at90.kick).toBeCloseTo(0.9 * 0.25, 6);
    expect(at90.bass).toBeCloseTo(0.8, 6);

    // Bass releases smoothly after endTime over PULSE_BASS_RELEASE_SEC
    const atBassRel = computeBandPulse(events, 1.5 + PULSE_BASS_RELEASE_SEC / 2);
    expect(atBassRel.bass).toBeCloseTo(0.4, 6);
    expect(computeBandPulse(events, 1.5 + PULSE_BASS_RELEASE_SEC + 0.01).bass).toBe(0);
  });
});
