import { periodFor } from '../groove';
import type { BandPulse, Groove, Layer, NoteEvent, VoiceId } from '../types';
import { clamp, positiveMod, voiceEnvelopeAt } from './math';

export const MAX_VOICES = 40;
export const LAYER_BUDGET_CHORDS_ARP = 24;
export const LAYER_BUDGET_BASS = 2;
export const LAYER_BUDGET_DRUMS = 14;

export type BudgetGroup = 'chords_arp' | 'bass' | 'drums';

export const LAYER_BUDGETS: Readonly<Record<BudgetGroup, number>> = {
  chords_arp: LAYER_BUDGET_CHORDS_ARP,
  bass: LAYER_BUDGET_BASS,
  drums: LAYER_BUDGET_DRUMS,
};

export const BASS_MONO_CUT_RELEASE_SEC = 0.005;
export const STEAL_PROTECT_SEC = 0.04;
export const RETRIGGER_GUARD_SEC = 0.06;
export const DRUM_RETRIGGER_GUARD_SEC = 0.015;
export const LOOKAHEAD_SEC = 0.12;
export const SCHEDULER_INTERVAL_MS = 25;

export const PULSE_KICK_DECAY_SEC = 0.18;
export const PULSE_HAT_DECAY_SEC = 0.06;
export const PULSE_BASS_RELEASE_SEC = 0.04;

export type ScheduledNote = {
  event: NoteEvent;
  startTime: number;
  cycleIndex: number;
};

export interface TrackedVoice {
  id: number;
  voice: VoiceId;
  layer?: Layer;
  startTime: number;
  endTime: number;
  durationSec: number;
  velocity: number;
  attackSec?: number;
}

export function budgetGroupFor(layer: Layer | undefined, voice: VoiceId): BudgetGroup {
  if (layer === 'bass' || voice === 'sub') return 'bass';
  if (layer === 'drums' || voice === 'kick' || voice === 'snare' || voice === 'clap' || voice === 'hat') {
    return 'drums';
  }
  return 'chords_arp';
}

export function computePhase(now: number, cycleStart: number, periodSec: number): number {
  return positiveMod(now - cycleStart, periodSec);
}

/**
 * Re-anchor cycleStart when periodSec changes so the current phase fraction
 * (phase / periodSec) stays continuous with zero jump.
 */
export function reanchorCycleStart(
  now: number,
  oldCycleStart: number,
  oldPeriodSec: number,
  newPeriodSec: number,
): number {
  if (oldPeriodSec <= 0 || newPeriodSec <= 0) return now;
  const phase = computePhase(now, oldCycleStart, oldPeriodSec);
  const fraction = phase / oldPeriodSec;
  return now - fraction * newPeriodSec;
}

/**
 * Re-anchor cycleStart for live groove BPM or `bars` changes:
 * - BPM change preserves phase fraction (`phase / period`).
 * - `bars` change preserves beat position modulo the new loop length (`bars * 4` beats).
 */
export function reanchorCycleStartForGroove(
  now: number,
  oldCycleStart: number,
  oldGroove: Pick<Groove, 'bpm' | 'bars'>,
  newGroove: Pick<Groove, 'bpm' | 'bars'>,
): number {
  const oldPeriod = periodFor(oldGroove);
  const newPeriod = periodFor(newGroove);
  if (oldPeriod <= 0 || newPeriod <= 0) return now;

  const oldPhase = computePhase(now, oldCycleStart, oldPeriod);
  const oldBeats = oldPhase / (60 / oldGroove.bpm);
  const newBeats = positiveMod(oldBeats, newGroove.bars * 4);
  const newPhase = newBeats * (60 / newGroove.bpm);
  return now - newPhase;
}

export function barDurationSec(bpm: number): number {
  if (bpm <= 0 || !Number.isFinite(bpm)) return 2;
  return (4 * 60) / bpm;
}

export function barIndexAt(time: number, cycleStart: number, barSec: number): number {
  if (barSec <= 0 || !Number.isFinite(barSec)) return 0;
  return Math.floor((time - cycleStart + 1e-9) / barSec);
}

export function barStartTime(barIndex: number, cycleStart: number, barSec: number): number {
  return cycleStart + barIndex * barSec;
}

/**
 * Collect all NoteEvent occurrences falling inside the half-open interval [windowStart, windowEnd).
 */
export function collectScheduledNotes(
  notes: readonly NoteEvent[],
  cycleStart: number,
  periodSec: number,
  windowStart: number,
  windowEnd: number,
): ScheduledNote[] {
  if (periodSec <= 0 || windowEnd <= windowStart || notes.length === 0) {
    return [];
  }

  const kMin = Math.floor((windowStart - cycleStart) / periodSec) - 1;
  const kMax = Math.floor((windowEnd - cycleStart) / periodSec);
  const result: ScheduledNote[] = [];

  for (let k = kMin; k <= kMax; k++) {
    const cycleOrigin = cycleStart + k * periodSec;
    for (let i = 0; i < notes.length; i++) {
      const event = notes[i];
      const offset = positiveMod(event.timeSec, periodSec);
      const startTime = cycleOrigin + offset;
      if (startTime >= windowStart && startTime < windowEnd) {
        result.push({ event, startTime, cycleIndex: k });
      }
    }
  }

  result.sort((a, b) => a.startTime - b.startTime || a.event.midi - b.event.midi);
  return result;
}

export function retriggerGuardForLayer(layer?: Layer): number {
  return layer === 'drums' ? DRUM_RETRIGGER_GUARD_SEC : RETRIGGER_GUARD_SEC;
}

export function retriggerKey(paneId: string, midi: number, layer?: Layer): string {
  if (layer === 'drums' || layer === 'arp' || layer === 'bass') {
    return `${layer}:${paneId}:${midi}`;
  }
  return `${paneId}:${midi}`;
}

export function shouldAllowRetrigger(
  lastTriggerByKey: ReadonlyMap<string, number>,
  paneId: string,
  midi: number,
  startTime: number,
  guardSec?: number,
  layer?: Layer,
): boolean {
  const effectiveGuard = guardSec ?? retriggerGuardForLayer(layer);
  const prev = lastTriggerByKey.get(retriggerKey(paneId, midi, layer));
  if (prev === undefined) return true;
  return startTime - prev >= effectiveGuard - 1e-9;
}

export function estimateVoiceLevel(v: TrackedVoice, now: number): number {
  if (now >= v.endTime) return 0;
  // Treat future-scheduled notes at an early active level so decaying tails are stolen first.
  const localTime = now < v.startTime ? 0.005 : now - v.startTime;
  return voiceEnvelopeAt(v.voice, localTime, v.durationSec, v.velocity, v.attackSec);
}

/**
 * Select the quietest eligible active voice at `now`, breaking ties by earliest startTime then lowest id.
 * Never steals a kick or bass note. Voices younger than `protectSec` (default 40 ms) are protected,
 * except non-kick drum voices.
 */
export function selectVoiceToSteal<T extends TrackedVoice>(
  voices: readonly T[],
  now: number,
  protectSec = STEAL_PROTECT_SEC,
): T | null {
  if (voices.length === 0) return null;
  let best: T | null = null;
  let bestLevel = Infinity;

  for (let i = 0; i < voices.length; i++) {
    const candidate = voices[i];
    if (candidate.voice === 'kick' || candidate.voice === 'sub' || candidate.layer === 'bass') {
      continue;
    }
    const isDrum = budgetGroupFor(candidate.layer, candidate.voice) === 'drums';
    if (!isDrum && now - candidate.startTime < protectSec - 1e-9) {
      continue;
    }
    const level = estimateVoiceLevel(candidate, now);
    if (!best) {
      best = candidate;
      bestLevel = level;
      continue;
    }
    if (level < bestLevel - 1e-6) {
      best = candidate;
      bestLevel = level;
    } else if (Math.abs(level - bestLevel) <= 1e-6) {
      if (
        candidate.startTime < best.startTime - 1e-9 ||
        (Math.abs(candidate.startTime - best.startTime) <= 1e-9 && candidate.id < best.id)
      ) {
        best = candidate;
        bestLevel = level;
      }
    }
  }

  return best;
}

export type DropState = {
  dropBar: number | null;
  impactBar: number | null;
};

export type BarDropRole = 'normal' | 'drop' | 'impact';

export const INITIAL_DROP_STATE: DropState = {
  dropBar: null,
  impactBar: null,
};

/**
 * Queues a 1-bar Drop starting at the next bar (`currentBar + 1`) followed by an impact
 * on beat 1 of `currentBar + 2`. Re-triggering while a drop is already pending/active is a no-op.
 */
export function queueDrop(state: DropState, currentBar: number): DropState {
  if (state.impactBar !== null && currentBar < state.impactBar) {
    return state;
  }
  return {
    dropBar: currentBar + 1,
    impactBar: currentBar + 2,
  };
}

export function dropRoleForBar(state: DropState, barIndex: number): BarDropRole {
  if (state.dropBar !== null && barIndex === state.dropBar) return 'drop';
  if (state.impactBar !== null && barIndex === state.impactBar) return 'impact';
  return 'normal';
}

export function isLayerAllowedInDrop(layer: Layer, role: BarDropRole): boolean {
  if (role !== 'drop') return true;
  return layer === 'chords';
}

export function pruneDropState(state: DropState, currentBar: number): DropState {
  if (state.impactBar !== null && currentBar > state.impactBar) {
    return INITIAL_DROP_STATE;
  }
  return state;
}

export type PulseEvent = {
  kind: 'kick' | 'bass' | 'hat';
  startTime: number;
  endTime: number;
  velocity: number;
};

/**
 * Pure smoothed 0..1 envelope readout for visuals (`kick`, `bass`, `hat`) at audio time `now`.
 */
export function computeBandPulse(events: readonly PulseEvent[], now: number): BandPulse {
  let kick = 0;
  let bass = 0;
  let hat = 0;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (now < ev.startTime) continue;

    const vel = clamp(ev.velocity, 0, 1);
    if (vel <= 0) continue;

    if (ev.kind === 'kick') {
      const dt = now - ev.startTime;
      if (dt <= PULSE_KICK_DECAY_SEC) {
        const env = vel * Math.pow(1 - dt / PULSE_KICK_DECAY_SEC, 2);
        if (env > kick) kick = env;
      }
    } else if (ev.kind === 'hat') {
      const dt = now - ev.startTime;
      if (dt <= PULSE_HAT_DECAY_SEC) {
        const env = vel * Math.pow(1 - dt / PULSE_HAT_DECAY_SEC, 2);
        if (env > hat) hat = env;
      }
    } else if (ev.kind === 'bass') {
      if (now <= ev.endTime) {
        if (vel > bass) bass = vel;
      } else {
        const relDt = now - ev.endTime;
        if (relDt <= PULSE_BASS_RELEASE_SEC) {
          const env = vel * (1 - relDt / PULSE_BASS_RELEASE_SEC);
          if (env > bass) bass = env;
        }
      }
    }
  }

  return {
    kick: clamp(kick, 0, 1),
    bass: clamp(bass, 0, 1),
    hat: clamp(hat, 0, 1),
  };
}
