import { normalizePitchClass } from '../engine/modes';
import { periodFor } from '../groove';
import type { ChordStyleId, GlassWindow, NoteEvent, StyleId, VoiceId } from '../types';
import { STYLE_REGISTRY } from './patterns';
import { clampLoopTime, humanizeStep, stepSec, stepTime } from './time';
import type { Slot } from './timeline';

export const ARP_MIN_MIDI = 60;
export const ARP_MAX_MIDI = 84;

const ARP_SALT = 0x41525021;

function arpVoiceForStyle(style: StyleId): VoiceId {
  if (style === 'lofi' || style === 'neosoul') return 'rhodes';
  if (style === 'ambient') return 'bell';
  return 'pluck';
}

function arpGateStepsForStyle(style: StyleId): number {
  if (style === 'trap') return 0.55;
  if (style === 'house' || style === 'pop') return 0.9;
  if (style === 'ambient') return 3.2;
  return 1.6;
}

/** Builds an ascending unique array of chord tones within `[60, 84]`. */
function voiceArpTones(
  midis: readonly number[],
  pitchClasses: readonly number[],
  highRegister = false,
): number[] {
  const unique = new Set<number>();
  for (let i = 0; i < midis.length; i++) {
    let m = Math.round(midis[i]);
    while (m < ARP_MIN_MIDI) m += 12;
    while (m > ARP_MAX_MIDI) m -= 12;
    if (highRegister && m + 12 <= ARP_MAX_MIDI) {
      m += 12;
    }
    unique.add(m);
  }

  if (unique.size === 0) {
    for (let i = 0; i < pitchClasses.length; i++) {
      const pc = normalizePitchClass(pitchClasses[i]);
      let m = ARP_MIN_MIDI + pc;
      if (highRegister && m + 12 <= ARP_MAX_MIDI) {
        m += 12;
      }
      unique.add(m);
    }
  }

  const sorted = Array.from(unique).sort((a, b) => a - b);
  return sorted;
}

/** Builds the ordered pitch sequence for one chord according to `chordStyle`. */
function buildArpSequence(tones: readonly number[], chordStyle: ChordStyleId): number[] {
  const n = tones.length;
  if (n <= 1) return tones.slice();

  switch (chordStyle) {
    case 'arpUp':
      return tones.slice();

    case 'upDown': {
      const seq = tones.slice();
      for (let i = n - 2; i >= 1; i--) {
        seq.push(tones[i]);
      }
      return seq;
    }

    case 'outsideIn': {
      const seq: number[] = [];
      let lo = 0;
      let hi = n - 1;
      while (lo <= hi) {
        seq.push(tones[lo]);
        if (lo !== hi) seq.push(tones[hi]);
        lo++;
        hi--;
      }
      return seq;
    }

    case 'broken': {
      // Fixed 8-step broken pattern: 1-3-2-5-1-3-2-4 (1-based) adapted cleanly per chord size.
      const pool = tones.slice();
      const octTop = pool[0] + 12;
      if (pool.length < 5 && octTop <= ARP_MAX_MIDI && !pool.includes(octTop)) {
        pool.push(octTop);
      }
      const pLen = pool.length;
      const idx = (degZeroBased: number): number => pool[Math.min(degZeroBased, pLen - 1)];
      if (pLen === 3) {
        return [
          idx(0),
          idx(2),
          idx(1),
          idx(2),
          idx(0),
          idx(2),
          idx(1),
          idx(0),
        ];
      }
      return [
        idx(0),
        idx(2),
        idx(1),
        idx(4),
        idx(0),
        idx(2),
        idx(1),
        idx(3),
      ];
    }

    case 'block':
      return [];
  }
}

/**
 * Generates the arp layer (`layer: 'arp'`, MIDI in `[60, 84]`, velocity in `0.35..0.6`).
 * Returns `[]` when `groove.chordStyle === 'block'` or timeline is empty.
 */
export function generateArp(win: GlassWindow, timeline: readonly Slot[]): NoteEvent[] {
  const { groove } = win;
  if (timeline.length === 0 || groove.chordStyle === 'block') return [];

  const period = periodFor(groove);
  const step = stepSec(groove);
  const voice = arpVoiceForStyle(groove.style);
  const styleReg = STYLE_REGISTRY[groove.style];
  const feelCfg = styleReg.arpFeels?.[groove.feel];
  const gateSteps = feelCfg?.gateSteps ?? arpGateStepsForStyle(groove.style);
  const startBar =
    feelCfg?.startBar !== undefined ? Math.min(feelCfg.startBar, groove.bars - 1) : 0;
  const highRegister = Boolean(feelCfg?.highRegister);
  const velocityScale = feelCfg?.velocityScale ?? 1;
  const mask = styleReg.arpMasks[groove.feel];
  const numSlots = timeline.length;

  const events: NoteEvent[] = [];
  let lastSlotIdx = -1;
  let stepInSlotCount = 0;
  let currentSeq: number[] = [];

  for (let bar = startBar; bar < groove.bars; bar++) {
    for (let mIdx = 0; mIdx < mask.length; mIdx++) {
      const stepInBar = mask[mIdx];
      const globalStep = bar * 16 + stepInBar;
      const slotIdx = Math.min(numSlots - 1, Math.floor(globalStep / 8));
      const slot = timeline[slotIdx];

      if (slotIdx !== lastSlotIdx) {
        lastSlotIdx = slotIdx;
        stepInSlotCount = 0;
        const tones = voiceArpTones(slot.chord.midis, slot.chord.pitchClasses, highRegister);
        currentSeq = buildArpSequence(tones, groove.chordStyle);
      }

      if (currentSeq.length === 0) continue;
      const midi = currentSeq[stepInSlotCount % currentSeq.length];
      stepInSlotCount++;

      const baseTime = stepTime(groove, globalStep);
      const { dtSec, velMult } = humanizeStep(groove.humanize, ARP_SALT, globalStep, 0.0045, 0.08);
      const timeSec = clampLoopTime(baseTime + dtSec, period);

      // Accent on downbeats, softer on offbeats so the arp sits cleanly under player chords.
      let baseVel = 0.4;
      if (stepInBar % 4 === 0) {
        baseVel = 0.53;
      } else if (groove.style === 'house' && stepInBar % 4 === 2) {
        baseVel = 0.52;
      } else if (stepInBar % 2 === 0) {
        baseVel = 0.45;
      }
      const velocity = Math.min(0.6, Math.max(0.35, baseVel * velocityScale * velMult));

      let endLimit = period;
      if (slotIdx + 1 < numSlots && timeline[slotIdx + 1].chord.symbol !== slot.chord.symbol) {
        endLimit = Math.min(endLimit, timeline[slotIdx + 1].startSec);
      }
      const rawDur = gateSteps * step;
      const durationSec = Math.max(0.001, Math.min(rawDur, endLimit - timeSec));

      events.push({
        paneId: 'band:arp',
        timeSec,
        durationSec,
        midi,
        velocity,
        voice,
        chord: slot.chord.symbol,
        layer: 'arp',
      });
    }
  }

  return events;
}
