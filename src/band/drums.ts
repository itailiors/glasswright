import { periodFor } from '../groove';
import type { GlassWindow, NoteEvent } from '../types';
import { STYLE_REGISTRY, type DrumHitSpec } from './patterns';
import { clampLoopTime, humanizeStep, stepTime } from './time';
import type { Slot } from './timeline';

const DRUM_SALT = 0x4452554d;

/**
 * Generates the drums layer (`layer: 'drums'`, velocities in `0.5..0.95` with kick strongest).
 * Applies style swing via `stepTime`, deterministic humanize (<= +-6 ms), and final-bar fills.
 */
export function generateDrums(win: GlassWindow, timeline: readonly Slot[]): NoteEvent[] {
  if (timeline.length === 0) return [];

  const { groove } = win;
  const period = periodFor(groove);
  const pattern = STYLE_REGISTRY[groove.style].drums[groove.feel];
  const events: NoteEvent[] = [];

  for (let bar = 0; bar < groove.bars; bar++) {
    const baseHits = bar % 2 === 0 ? pattern.barA : pattern.barB;
    const isLastBar = bar === groove.bars - 1;
    let barHits: DrumHitSpec[] =
      isLastBar && pattern.barLast ? pattern.barLast.slice() : baseHits.slice();

    if (isLastBar && pattern.fillLastBeat && pattern.fillLastBeat.length > 0) {
      const suppressKickAfter = pattern.fillSuppressKickAfter;
      const suppressHats = pattern.fillSuppressHatSteps;
      const suppressHatFrom = pattern.fillSuppressHatFrom;

      barHits = barHits.filter((h) => {
        if (suppressKickAfter !== undefined && h.voice === 'kick' && h.step > suppressKickAfter) {
          return false;
        }
        if (suppressHats && h.voice === 'hat' && suppressHats.includes(h.step)) {
          return false;
        }
        if (suppressHatFrom !== undefined && h.voice === 'hat' && h.step >= suppressHatFrom) {
          return false;
        }
        if ((h.voice === 'snare' || h.voice === 'clap') && h.step >= 12) {
          return false;
        }
        return true;
      });
      barHits.push(...pattern.fillLastBeat);
      barHits.sort((a, b) => a.step - b.step || a.midi - b.midi);
    }

    for (let i = 0; i < barHits.length; i++) {
      const hit = barHits[i];
      const globalStep = bar * 16 + hit.step;
      const wholeStep = Math.floor(globalStep);
      const fracStep = globalStep - wholeStep;
      const baseTime =
        fracStep === 0
          ? stepTime(groove, wholeStep)
          : stepTime(groove, wholeStep) +
            fracStep * (stepTime(groove, wholeStep + 1) - stepTime(groove, wholeStep));
      const stepKey = fracStep === 0 ? wholeStep : Math.round(globalStep * 4) + 10000;

      const isKick = hit.voice === 'kick';
      const isSnareOrClap = hit.voice === 'snare' || hit.voice === 'clap';
      const maxJitter = isKick ? 0.002 : isSnareOrClap ? 0.0035 : 0.0055;
      const lateBias = isSnareOrClap ? (pattern.snareLateBiasSec ?? 0) : 0;

      const { dtSec, velMult } = humanizeStep(
        groove.humanize,
        DRUM_SALT ^ (hit.midi * 257),
        stepKey,
        maxJitter,
        0.06,
      );

      // Keep total kick/snare offset strictly within +-6 ms of the grid.
      const totalOffset = Math.max(-0.006, Math.min(0.006, dtSec + lateBias));
      const timeSec = clampLoopTime(baseTime + totalOffset, period);
      const velocity = Math.min(0.95, Math.max(0.5, hit.velocity * velMult));
      const durationSec = Math.max(0.02, Math.min(hit.durationSec, period - timeSec));

      events.push({
        paneId: 'band:drums',
        timeSec,
        durationSec,
        midi: hit.midi,
        velocity,
        voice: hit.voice,
        layer: 'drums',
      });
    }
  }

  return events;
}
