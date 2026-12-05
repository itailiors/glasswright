import { defaultGroove, periodFor, withGroove } from '../groove';
import type { GlassWindow, NoteEvent } from '../types';
import { createAudioEngineWithLabControls } from './engine';
import {
  LOW_BAND_CUTOFF_HZ,
  LOW_BAND_MAX_RELATIVE_DB,
  MASTER_CEILING_GAIN,
  measureBandRmsDb,
  measureLowBandRmsDb,
} from './math';
import { MAX_VOICES } from './scheduler';

export type SelfTestCheck = {
  name: string;
  pass: boolean;
  detail: string;
};

export type SelfTestWindowResult = {
  title: string;
  pass: boolean;
  noteCount: number;
  peakVoices: number;
  checks: SelfTestCheck[];
};

export type SelfTestReport = {
  pass: boolean;
  elapsedMs: number;
  results: SelfTestWindowResult[];
};

export type RenderOfflineDeps = {
  computeNotes: (win: GlassWindow) => NoteEvent[];
};

export type RenderOfflineOptions = {
  cycles?: number;
  sampleRate?: number;
  /** Extra seconds rendered after the last cycle (e.g. to cover the compressor lookahead delay). */
  extraTailSec?: number;
};

const AUDIBLE_THRESHOLD = 0.0002; // ~ -74 dBFS
const ONSET_TOLERANCE_MS = 5.0;
/** Web Audio DynamicsCompressorNode delays its output by a fixed 6 ms lookahead on both buses. */
const COMPRESSOR_LOOKAHEAD_MS = 6.0;
const KICK_BAND_LOW_HZ = 40;
const KICK_BAND_HIGH_HZ = 100;
const KICK_BAND_MIN_EXCESS_DB = 6.0;

/**
 * Renders `cycles` loops (default 2) of `win` offline through the two-bus audio graph,
 * honouring `win.groove.layers` (no Drop).
 */
export async function renderWindowOffline(
  win: GlassWindow,
  deps: RenderOfflineDeps,
  opts?: RenderOfflineOptions,
): Promise<AudioBuffer> {
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('OfflineAudioContext is not available in this environment.');
  }
  const cycles = Math.max(1, Math.round(opts?.cycles ?? 2));
  const sampleRate = opts?.sampleRate ?? 44100;
  const durationSec = Math.max(0.05, periodFor(win.groove) * cycles + Math.max(0, opts?.extraTailSec ?? 0));
  const frameCount = Math.ceil(durationSec * sampleRate);
  const offlineCtx = new OfflineAudioContext(2, frameCount, sampleRate);

  const engine = createAudioEngineWithLabControls({
    computeNotes: deps.computeNotes,
    ctx: offlineCtx,
  });
  engine.scheduleWindowOffline(win, 0, durationSec);
  const rendered = await offlineCtx.startRendering();
  engine.dispose();
  return rendered;
}

function findFirstAudibleSample(
  left: Float32Array,
  right: Float32Array,
  threshold = AUDIBLE_THRESHOLD,
): number {
  const len = Math.min(left.length, right.length);
  for (let i = 0; i < len; i++) {
    if (Math.abs(left[i]) >= threshold || Math.abs(right[i]) >= threshold) {
      return i;
    }
  }
  return -1;
}

async function measureNoteOnsetDeltaMs(
  event: NoteEvent,
  sampleRate: number,
): Promise<{ deltaMs: number; found: boolean }> {
  const probeDuration = 0.08;
  const subMs = (event.timeSec * 1000) % 10;
  const scheduledTime = 0.015 + subMs / 1000;
  const probeCtx = new OfflineAudioContext(2, Math.ceil(probeDuration * sampleRate), sampleRate);

  const groove = defaultGroove();
  const probeWin: GlassWindow = {
    version: 1,
    panes: [],
    scale: 'major',
    root: 60,
    richness: 'seventh',
    groove,
    ray: { periodSec: periodFor(groove), angle: 0 },
  };
  const probeEvent: NoteEvent = {
    ...event,
    timeSec: scheduledTime,
  };

  const engine = createAudioEngineWithLabControls({
    computeNotes: () => [probeEvent],
    ctx: probeCtx,
  });
  engine.scheduleWindowOffline(probeWin, 0, probeDuration);
  const buffer = await probeCtx.startRendering();
  engine.dispose();

  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const idx = findFirstAudibleSample(left, right);
  if (idx < 0) {
    return { deltaMs: Infinity, found: false };
  }
  const actualTime = idx / sampleRate;
  return { deltaMs: (actualTime - scheduledTime) * 1000, found: true };
}

function selectOnsetProbeEvents(scheduled: readonly { event: NoteEvent; startTime: number }[]): NoteEvent[] {
  const seenKey = new Set<string>();
  const probes: NoteEvent[] = [];
  for (let i = 0; i < scheduled.length; i++) {
    const ev = scheduled[i].event;
    const key = `${ev.layer ?? 'chords'}:${ev.voice}:${ev.durationSec > 0.12 ? 'open' : 'short'}`;
    if (!seenKey.has(key)) {
      seenKey.add(key);
      probes.push(ev);
    }
  }
  return probes;
}

export async function runAudioSelfTest(
  windows: readonly { title: string; window: GlassWindow }[],
  computeNotes: (win: GlassWindow) => NoteEvent[],
  durationSec = 8,
  sampleRate = 44100,
): Promise<SelfTestReport> {
  if (typeof OfflineAudioContext === 'undefined') {
    throw new Error('OfflineAudioContext is not available in this environment.');
  }

  const startedAt = performance.now();
  const results: SelfTestWindowResult[] = [];

  for (let wIdx = 0; wIdx < windows.length; wIdx++) {
    const { title, window: rawWin } = windows[wIdx];
    const allLayersWin = withGroove(rawWin, {
      ...rawWin.groove,
      layers: { chords: true, arp: true, bass: true, drums: true },
    });

    const frameCount = Math.ceil(durationSec * sampleRate);
    const offlineCtx = new OfflineAudioContext(2, frameCount, sampleRate);
    const engine = createAudioEngineWithLabControls({ computeNotes, ctx: offlineCtx });

    const { scheduled, peakVoices } = engine.scheduleWindowOffline(allLayersWin, 0, durationSec);
    const rendered = await offlineCtx.startRendering();
    engine.dispose();

    const left = rendered.getChannelData(0);
    const right = rendered.getChannelData(1);

    let peak = 0;
    let nonFiniteCount = 0;
    let sumL = 0;
    let sumR = 0;

    for (let i = 0; i < left.length; i++) {
      const l = left[i];
      const r = right[i];
      if (!Number.isFinite(l) || !Number.isFinite(r)) {
        nonFiniteCount++;
        continue;
      }
      sumL += l;
      sumR += r;
      const absL = Math.abs(l);
      const absR = Math.abs(r);
      if (absL > peak) peak = absL;
      if (absR > peak) peak = absR;
    }

    const dcOffset = Math.max(Math.abs(sumL / left.length), Math.abs(sumR / right.length));

    let maxOnsetDeltaMs = -Infinity;
    let minOnsetDeltaMs = Infinity;
    let missingOnsets = 0;

    const probeEvents = selectOnsetProbeEvents(scheduled);
    if (scheduled.length > 0) {
      const firstFullIdx = findFirstAudibleSample(left, right);
      if (firstFullIdx < 0) {
        missingOnsets++;
      } else {
        const fullDeltaMs = (firstFullIdx / sampleRate - scheduled[0].startTime) * 1000;
        maxOnsetDeltaMs = Math.max(maxOnsetDeltaMs, fullDeltaMs);
        minOnsetDeltaMs = Math.min(minOnsetDeltaMs, fullDeltaMs);
      }

      for (let i = 0; i < probeEvents.length; i++) {
        const { deltaMs, found } = await measureNoteOnsetDeltaMs(probeEvents[i], sampleRate);
        if (!found) {
          missingOnsets++;
        } else {
          if (deltaMs > maxOnsetDeltaMs) maxOnsetDeltaMs = deltaMs;
          if (deltaMs < minOnsetDeltaMs) minOnsetDeltaMs = deltaMs;
        }
      }
    }

    const onsetPass =
      scheduled.length > 0 &&
      missingOnsets === 0 &&
      minOnsetDeltaMs - COMPRESSOR_LOOKAHEAD_MS >= -0.5 &&
      maxOnsetDeltaMs - COMPRESSOR_LOOKAHEAD_MS <= ONSET_TOLERANCE_MS;

    // Chord-only render: sub-120 Hz "no rumble" check + baseline 40-100 Hz energy.
    const chordOnlyWin = withGroove(rawWin, {
      ...rawWin.groove,
      layers: { chords: true, arp: false, bass: false, drums: false },
    });
    const chordCtx = new OfflineAudioContext(2, frameCount, sampleRate);
    const chordEngine = createAudioEngineWithLabControls({ computeNotes, ctx: chordCtx });
    chordEngine.scheduleWindowOffline(chordOnlyWin, 0, durationSec);
    const chordRendered = await chordCtx.startRendering();
    chordEngine.dispose();

    const chordL = chordRendered.getChannelData(0);
    const chordR = chordRendered.getChannelData(1);
    const lowBand = measureLowBandRmsDb(chordL, chordR, sampleRate, LOW_BAND_CUTOFF_HZ);
    const lowBandPass = lowBand.totalRms > 0 && lowBand.relativeDb <= LOW_BAND_MAX_RELATIVE_DB;
    const lowBandDetail = Number.isFinite(lowBand.relativeDb)
      ? `< ${LOW_BAND_CUTOFF_HZ} Hz = ${lowBand.relativeDb.toFixed(1)} dB vs total`
      : `no sub-${LOW_BAND_CUTOFF_HZ} Hz energy`;

    // Rhythm-only render: 40-100 Hz kick energy must exceed chord-only by >= 6 dB.
    const rhythmOnlyWin = withGroove(rawWin, {
      ...rawWin.groove,
      layers: { chords: false, arp: false, bass: true, drums: true },
    });
    const rhythmCtx = new OfflineAudioContext(2, frameCount, sampleRate);
    const rhythmEngine = createAudioEngineWithLabControls({ computeNotes, ctx: rhythmCtx });
    const rhythmSched = rhythmEngine.scheduleWindowOffline(rhythmOnlyWin, 0, durationSec);
    const rhythmRendered = await rhythmCtx.startRendering();
    rhythmEngine.dispose();

    const chordKickBand = measureBandRmsDb(
      chordL,
      chordR,
      sampleRate,
      KICK_BAND_LOW_HZ,
      KICK_BAND_HIGH_HZ,
    );
    const rhythmKickBand = measureBandRmsDb(
      rhythmRendered.getChannelData(0),
      rhythmRendered.getChannelData(1),
      sampleRate,
      KICK_BAND_LOW_HZ,
      KICK_BAND_HIGH_HZ,
    );
    const kickDeltaDb = rhythmKickBand.bandDb - chordKickBand.bandDb;
    const hasRhythmEvents = rhythmSched.scheduled.length > 0;
    const kickEnergyPass = hasRhythmEvents
      ? Number.isFinite(kickDeltaDb) && kickDeltaDb >= KICK_BAND_MIN_EXCESS_DB
      : true;
    const kickDetail = hasRhythmEvents
      ? `rhythm ${rhythmKickBand.bandDb.toFixed(1)} dB vs chord ${chordKickBand.bandDb.toFixed(1)} dB (+${kickDeltaDb.toFixed(1)} dB)`
      : 'no rhythm events in window';

    const peakDb = peak > 0 ? 20 * Math.log10(peak) : -Infinity;

    const checks: SelfTestCheck[] = [
      {
        name: 'Peak < -1 dBFS (0.89)',
        pass: peak < MASTER_CEILING_GAIN && peak > 0.005,
        detail: `peak = ${peak.toFixed(4)} (${peakDb.toFixed(2)} dBFS)`,
      },
      {
        name: 'No NaN / Infinity',
        pass: nonFiniteCount === 0,
        detail: `${nonFiniteCount} non-finite samples`,
      },
      {
        name: 'DC offset < 0.01',
        pass: dcOffset < 0.01,
        detail: `dc = ${dcOffset.toFixed(6)}`,
      },
      {
        name: `Max <= ${MAX_VOICES} voices`,
        pass: peakVoices <= MAX_VOICES,
        detail: `peak active = ${peakVoices}/${MAX_VOICES}`,
      },
      {
        name: 'All note/drum onsets <= 5 ms',
        pass: onsetPass,
        detail:
          scheduled.length === 0
            ? 'no scheduled notes'
            : missingOnsets > 0
              ? `${missingOnsets} silent note(s)`
              : `range [${minOnsetDeltaMs.toFixed(2)}, ${maxOnsetDeltaMs.toFixed(2)}] ms (${probeEvents.length} voice types)`,
      },
      {
        name: `Chord-only sub-${LOW_BAND_CUTOFF_HZ} Hz <= ${LOW_BAND_MAX_RELATIVE_DB} dB`,
        pass: lowBandPass,
        detail: lowBandDetail,
      },
      {
        name: `Kick 40-100 Hz > chord by >= ${KICK_BAND_MIN_EXCESS_DB} dB`,
        pass: kickEnergyPass,
        detail: kickDetail,
      },
    ];

    const winPass = checks.every((c) => c.pass);
    results.push({
      title,
      pass: winPass,
      noteCount: scheduled.length,
      peakVoices,
      checks,
    });
  }

  return {
    pass: results.every((r) => r.pass),
    elapsedMs: Math.round(performance.now() - startedAt),
    results,
  };
}
