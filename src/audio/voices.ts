import type { VoiceId } from '../types';
import {
  BELL_ATTACK_SEC,
  BELL_BASE_GAIN,
  BELL_MAX_PARTIAL_HZ,
  BELL_PARTIALS,
  CLAP_BASE_GAIN,
  CLAP_BURST_OFFSETS_SEC,
  CLAP_FILTER_HZ,
  CLAP_TAIL_DECAY_SEC,
  HAT_ATTACK_SEC,
  HAT_BASE_GAIN,
  HAT_CLOSED_DECAY_SEC,
  HAT_HIGHPASS_HZ,
  HAT_LOWPASS_HZ,
  HAT_OPEN_THRESHOLD_SEC,
  KICK_ATTACK_SEC,
  KICK_BASE_GAIN,
  KICK_CLICK_HZ,
  KICK_CLICK_SEC,
  KICK_DECAY_SEC,
  KICK_END_HZ,
  KICK_START_HZ,
  KICK_SWEEP_SEC,
  PAD_ATTACK_SEC,
  PAD_BASE_GAIN,
  PAD_CHORD_ATTACK_SEC,
  PAD_CUTOFF_MAX_HZ,
  PAD_CUTOFF_MIN_HZ,
  PAD_CUTOFF_MULTIPLIER,
  PAD_DETUNE_CENTS,
  PAD_RELEASE_SEC,
  PLUCK_ATTACK_SEC,
  PLUCK_BASE_GAIN,
  PLUCK_CLICK_HZ,
  PLUCK_CLICK_SEC,
  PLUCK_FM_DECAY_SEC,
  PLUCK_FM_RATIO,
  RHODES_ATTACK_SEC,
  RHODES_BASE_GAIN,
  RHODES_RELEASE_SEC,
  RHODES_TINE_DECAY_SEC,
  RHODES_TINE_RATIO,
  SNARE_ATTACK_SEC,
  SNARE_BASE_GAIN,
  SNARE_DECAY_SEC,
  SNARE_NOISE_HZ,
  SNARE_TONE_HZ,
  SUB_ATTACK_SEC,
  SUB_BASE_GAIN,
  SUB_HARMONIC_DB,
  SUB_HARMONIC_LP_HZ,
  SUB_RELEASE_SEC,
  VOICE_OUTPUT_TRIM_DB,
  bellDecayDuration,
  bellEnvelopeAt,
  bellTotalDuration,
  centsToRatio,
  clamp,
  clapEnvelopeAt,
  clapTotalDuration,
  dbToGain,
  hatDecayDuration,
  hatEnvelopeAt,
  hatTotalDuration,
  kickEnvelopeAt,
  kickTotalDuration,
  midiToFreq,
  padEnvelopeAt,
  padLowpassCutoffHz,
  padTotalDuration,
  pluckDecayDuration,
  pluckEnvelopeAt,
  pluckFmScale,
  pluckTotalDuration,
  rhodesEnvelopeAt,
  rhodesTotalDuration,
  snareEnvelopeAt,
  snareTotalDuration,
  subEnvelopeAt,
  subTotalDuration,
  voiceEnvelopeAt,
  voiceOutputTrimGain,
  voiceTotalDuration,
} from './math';

export {
  BELL_ATTACK_SEC,
  BELL_BASE_GAIN,
  BELL_MAX_PARTIAL_HZ,
  BELL_PARTIALS,
  CLAP_BASE_GAIN,
  CLAP_BURST_OFFSETS_SEC,
  CLAP_FILTER_HZ,
  CLAP_TAIL_DECAY_SEC,
  HAT_ATTACK_SEC,
  HAT_BASE_GAIN,
  HAT_CLOSED_DECAY_SEC,
  HAT_HIGHPASS_HZ,
  HAT_LOWPASS_HZ,
  HAT_OPEN_THRESHOLD_SEC,
  KICK_ATTACK_SEC,
  KICK_BASE_GAIN,
  KICK_CLICK_HZ,
  KICK_CLICK_SEC,
  KICK_DECAY_SEC,
  KICK_END_HZ,
  KICK_START_HZ,
  KICK_SWEEP_SEC,
  PAD_ATTACK_SEC,
  PAD_BASE_GAIN,
  PAD_CHORD_ATTACK_SEC,
  PAD_CUTOFF_MAX_HZ,
  PAD_CUTOFF_MIN_HZ,
  PAD_CUTOFF_MULTIPLIER,
  PAD_DETUNE_CENTS,
  PAD_RELEASE_SEC,
  PLUCK_ATTACK_SEC,
  PLUCK_BASE_GAIN,
  PLUCK_CLICK_HZ,
  PLUCK_CLICK_SEC,
  PLUCK_FM_DECAY_SEC,
  PLUCK_FM_RATIO,
  RHODES_ATTACK_SEC,
  RHODES_BASE_GAIN,
  RHODES_RELEASE_SEC,
  RHODES_TINE_DECAY_SEC,
  RHODES_TINE_RATIO,
  SNARE_ATTACK_SEC,
  SNARE_BASE_GAIN,
  SNARE_DECAY_SEC,
  SNARE_NOISE_HZ,
  SNARE_TONE_HZ,
  SUB_ATTACK_SEC,
  SUB_BASE_GAIN,
  SUB_HARMONIC_DB,
  SUB_HARMONIC_LP_HZ,
  SUB_RELEASE_SEC,
  VOICE_OUTPUT_TRIM_DB,
  bellDecayDuration,
  bellEnvelopeAt,
  bellTotalDuration,
  centsToRatio,
  clapEnvelopeAt,
  clapTotalDuration,
  dbToGain,
  hatDecayDuration,
  hatEnvelopeAt,
  hatTotalDuration,
  kickEnvelopeAt,
  kickTotalDuration,
  midiToFreq,
  padEnvelopeAt,
  padLowpassCutoffHz,
  padTotalDuration,
  pluckDecayDuration,
  pluckEnvelopeAt,
  pluckFmScale,
  pluckTotalDuration,
  rhodesEnvelopeAt,
  rhodesTotalDuration,
  snareEnvelopeAt,
  snareTotalDuration,
  subEnvelopeAt,
  subTotalDuration,
  voiceEnvelopeAt,
  voiceOutputTrimGain,
  voiceTotalDuration,
};

export type VoiceDestinations = {
  dry: AudioNode;
  wet?: AudioNode;
};

export type VoiceHandle = {
  stop: (time?: number, releaseSec?: number) => void;
  cleanup: () => void;
  endTime: number;
};

export type VoicePlayOptions = {
  isChord?: boolean;
  attackSec?: number;
  gainScale?: number;
};

export type VoiceFn = (
  ctx: BaseAudioContext,
  dest: VoiceDestinations,
  midi: number,
  velocity: number,
  startTime: number,
  durationSec: number,
  opts?: VoicePlayOptions,
) => VoiceHandle;

type StoppableSource = AudioScheduledSourceNode;

const clickBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function createZeroMeanNoiseBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  seed: number,
): AudioBuffer {
  const length = Math.max(64, Math.round(durationSec * ctx.sampleRate));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);

  let state = seed >>> 0;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const rand = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    const sample = rand * 2 - 1;
    channel[i] = sample;
    sum += sample;
  }
  const mean = sum / length;
  for (let i = 0; i < length; i++) {
    channel[i] -= mean;
  }

  return buffer;
}

function getClickNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = clickBufferCache.get(ctx);
  if (existing) return existing;
  const buffer = createZeroMeanNoiseBuffer(ctx, 0.016, 0x243f6a88);
  clickBufferCache.set(ctx, buffer);
  return buffer;
}

function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const existing = noiseBufferCache.get(ctx);
  if (existing) return existing;
  const buffer = createZeroMeanNoiseBuffer(ctx, 0.5, 0x85ebca6b);
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}

function connectOut(outGain: GainNode, dest: VoiceDestinations): void {
  outGain.connect(dest.dry);
  if (dest.wet) {
    outGain.connect(dest.wet);
  }
}

function createNoopHandle(endTime: number): VoiceHandle {
  return {
    stop: () => {},
    cleanup: () => {},
    endTime,
  };
}

function resolvedGainScale(opts?: VoicePlayOptions): number {
  return clamp(opts?.gainScale ?? 1, 0, 2);
}

/**
 * Shared lifecycle builder: disconnects all nodes when `primarySource` ends and implements
 * click-free cancellation (before startTime) and exponential release (while sounding).
 */
function createVoiceHandle(
  ctx: BaseAudioContext,
  primarySource: StoppableSource,
  sources: readonly StoppableSource[],
  nodes: readonly AudioNode[],
  gainParam: AudioParam,
  startTime: number,
  endTime: number,
): VoiceHandle {
  let cleaned = false;
  let stopped = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    primarySource.onended = null;
    for (let i = 0; i < nodes.length; i++) {
      try {
        nodes[i].disconnect();
      } catch {
        // Already disconnected
      }
    }
  };

  primarySource.onended = cleanup;

  const stop = (time?: number, releaseSec?: number) => {
    if (cleaned || stopped) return;
    stopped = true;
    const t = Math.max(time ?? ctx.currentTime, ctx.currentTime);
    if (t >= endTime) return;

    if (t <= startTime) {
      gainParam.cancelScheduledValues(t);
      gainParam.setValueAtTime(0, t);
      for (let i = 0; i < sources.length; i++) {
        try {
          sources[i].stop(startTime);
        } catch {
          // Already stopped
        }
      }
      return;
    }

    // Hold the envelope's current level at t (plain cancelScheduledValues would snap the gain
    // back to an earlier value mid-envelope and click), then fade out from there.
    const rel = Math.max(0.002, releaseSec ?? 0.02);
    const holdable = gainParam as AudioParam & { cancelAndHoldAtTime?: (when: number) => AudioParam };
    if (typeof holdable.cancelAndHoldAtTime === 'function') {
      holdable.cancelAndHoldAtTime(t);
    } else {
      gainParam.cancelScheduledValues(t);
    }
    gainParam.setTargetAtTime(0, t, rel / 3.5);
    const stopAt = t + rel + 0.003;
    for (let i = 0; i < sources.length; i++) {
      try {
        sources[i].stop(stopAt);
      } catch {
        // Already stopped
      }
    }
  };

  return { stop, cleanup, endTime };
}

/**
 * Pad: two detuned (+-6 cents) sine/triangle oscillators + soft 2nd harmonic ->
 * note-tracking lowpass (clamp(freq * 5, 800, 3000) Hz) -> 90 ms (or 150 ms chord) linear attack,
 * 650 ms release, -3 dB output trim. Expects notes voiced in [52, 84].
 */
export const playPad: VoiceFn = (ctx, dest, midi, velocity, startTime, durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const f0 = midiToFreq(midi);
  const attackSec = opts?.attackSec ?? (opts?.isChord ? PAD_CHORD_ATTACK_SEC : PAD_ATTACK_SEC);
  const peak = PAD_BASE_GAIN * voiceOutputTrimGain('pad') * v;
  const sustainEnd = Math.max(startTime + attackSec, startTime + durationSec);
  const releaseEnd = sustainEnd + PAD_RELEASE_SEC;
  const endTime = releaseEnd + 0.01;

  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(f0 * centsToRatio(-PAD_DETUNE_CENTS), startTime);

  const osc2 = ctx.createOscillator();
  osc2.type = 'triangle';
  osc2.frequency.setValueAtTime(f0 * centsToRatio(PAD_DETUNE_CENTS), startTime);

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(0.55, startTime);

  const oscHarm = ctx.createOscillator();
  oscHarm.type = 'sine';
  oscHarm.frequency.setValueAtTime(f0 * 2, startTime);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(0.18, startTime);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(padLowpassCutoffHz(f0), startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0, startTime);
  envGain.gain.linearRampToValueAtTime(peak, startTime + attackSec);
  envGain.gain.setValueAtTime(peak, sustainEnd);
  envGain.gain.exponentialRampToValueAtTime(0.0001, releaseEnd);
  envGain.gain.linearRampToValueAtTime(0, releaseEnd + 0.005);

  osc1.connect(filter);
  osc2.connect(osc2Gain);
  osc2Gain.connect(filter);
  oscHarm.connect(harmGain);
  harmGain.connect(filter);
  filter.connect(envGain);
  connectOut(envGain, dest);

  const nodes: AudioNode[] = [osc1, osc2, osc2Gain, oscHarm, harmGain, filter, envGain];
  const sources: OscillatorNode[] = [osc1, osc2, oscHarm];

  for (let i = 0; i < sources.length; i++) {
    sources[i].start(startTime);
    sources[i].stop(endTime);
  }

  return createVoiceHandle(ctx, osc1, sources, nodes, envGain.gain, startTime, endTime);
};

/**
 * Pluck: sine carrier + 3:1 FM transient (45 ms decay) + 8 ms bandpass click at 2.4 kHz.
 */
export const playPluck: VoiceFn = (ctx, dest, midi, velocity, startTime, durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const f0 = midiToFreq(midi);
  const peak = PLUCK_BASE_GAIN * voiceOutputTrimGain('pluck') * v;
  const decay = pluckDecayDuration(durationSec);
  const decayEnd = startTime + PLUCK_ATTACK_SEC + decay;
  const endTime = decayEnd + 0.01;

  const carrier = ctx.createOscillator();
  carrier.type = 'sine';
  carrier.frequency.setValueAtTime(f0, startTime);

  const modulator = ctx.createOscillator();
  modulator.type = 'sine';
  modulator.frequency.setValueAtTime(f0 * PLUCK_FM_RATIO, startTime);

  const modGain = ctx.createGain();
  const fmDepth = f0 * 1.8 * pluckFmScale(midi) * (0.4 + 0.6 * clamp(velocity, 0, 1));
  modGain.gain.setValueAtTime(Math.max(0.01, fmDepth), startTime);
  modGain.gain.exponentialRampToValueAtTime(0.01, startTime + PLUCK_FM_DECAY_SEC);
  modGain.gain.setValueAtTime(0, startTime + PLUCK_FM_DECAY_SEC + 0.001);

  const carrierEnv = ctx.createGain();
  carrierEnv.gain.setValueAtTime(0, startTime);
  carrierEnv.gain.linearRampToValueAtTime(peak, startTime + PLUCK_ATTACK_SEC);
  carrierEnv.gain.exponentialRampToValueAtTime(0.0001, decayEnd);
  carrierEnv.gain.linearRampToValueAtTime(0, decayEnd + 0.005);

  const clickSrc = ctx.createBufferSource();
  clickSrc.buffer = getClickNoiseBuffer(ctx);

  const clickFilter = ctx.createBiquadFilter();
  clickFilter.type = 'bandpass';
  clickFilter.frequency.setValueAtTime(PLUCK_CLICK_HZ, startTime);
  clickFilter.Q.setValueAtTime(2.5, startTime);

  const clickEnv = ctx.createGain();
  const clickPeak = Math.max(0.001, peak * 0.35);
  clickEnv.gain.setValueAtTime(0, startTime);
  clickEnv.gain.linearRampToValueAtTime(clickPeak, startTime + 0.001);
  clickEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + PLUCK_CLICK_SEC);
  clickEnv.gain.linearRampToValueAtTime(0, startTime + PLUCK_CLICK_SEC + 0.001);

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(1, startTime);

  modulator.connect(modGain);
  modGain.connect(carrier.frequency);
  carrier.connect(carrierEnv);
  carrierEnv.connect(outGain);

  clickSrc.connect(clickFilter);
  clickFilter.connect(clickEnv);
  clickEnv.connect(outGain);

  connectOut(outGain, dest);

  carrier.start(startTime);
  carrier.stop(endTime);
  modulator.start(startTime);
  modulator.stop(startTime + PLUCK_FM_DECAY_SEC + 0.01);
  clickSrc.start(startTime);
  clickSrc.stop(startTime + PLUCK_CLICK_SEC + 0.004);

  const nodes: AudioNode[] = [
    carrier,
    modulator,
    modGain,
    carrierEnv,
    clickSrc,
    clickFilter,
    clickEnv,
    outGain,
  ];
  const sources: StoppableSource[] = [carrier, modulator, clickSrc];

  return createVoiceHandle(ctx, carrier, sources, nodes, outGain.gain, startTime, endTime);
};

/**
 * Bell: additive cylindrical-glass partials (1.0x, 2.76x @ -14 dB, 5.40x @ -22 dB),
 * 4 ms attack, crystalline exponential decay.
 */
export const playBell: VoiceFn = (ctx, dest, midi, velocity, startTime, durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const f0 = midiToFreq(midi);
  const baseDecay = bellDecayDuration(durationSec);
  const endTime = startTime + BELL_ATTACK_SEC + baseDecay + 0.01;
  const nyquistSafe = ctx.sampleRate * 0.45;
  const partialLimit = Math.min(nyquistSafe, BELL_MAX_PARTIAL_HZ);

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(1, startTime);
  connectOut(outGain, dest);

  const nodes: AudioNode[] = [outGain];
  const oscs: OscillatorNode[] = [];

  for (let i = 0; i < BELL_PARTIALS.length; i++) {
    const p = BELL_PARTIALS[i];
    const freq = f0 * p.ratio;
    if (i > 0 && freq > partialLimit) continue;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.min(freq, nyquistSafe), startTime);

    const partialPeak = Math.max(
      0.0002,
      BELL_BASE_GAIN * voiceOutputTrimGain('bell') * v * dbToGain(p.db),
    );
    const partialDecay = Math.max(0.12, baseDecay * p.decayMul);
    const decayEnd = startTime + BELL_ATTACK_SEC + partialDecay;

    const pGain = ctx.createGain();
    pGain.gain.setValueAtTime(0, startTime);
    pGain.gain.linearRampToValueAtTime(partialPeak, startTime + BELL_ATTACK_SEC);
    pGain.gain.exponentialRampToValueAtTime(0.0001, decayEnd);
    pGain.gain.linearRampToValueAtTime(0, decayEnd + 0.005);

    osc.connect(pGain);
    pGain.connect(outGain);

    osc.start(startTime);
    osc.stop(decayEnd + 0.008);

    oscs.push(osc);
    nodes.push(osc, pGain);
  }

  return createVoiceHandle(ctx, oscs[0], oscs, nodes, outGain.gain, startTime, endTime);
};

/**
 * Rhodes: FM tine (carrier sine + modulator at 14:1 with fast 75 ms decaying index)
 * + warm sine body, lowpassed to keep highs smooth, tremolo-free, 1.2 s release.
 */
export const playRhodes: VoiceFn = (ctx, dest, midi, velocity, startTime, durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const f0 = midiToFreq(midi);
  const nyquistSafe = ctx.sampleRate * 0.45;
  const peak = RHODES_BASE_GAIN * voiceOutputTrimGain('rhodes') * v;
  const sustainEnd = Math.max(startTime + RHODES_ATTACK_SEC, startTime + durationSec);
  const releaseEnd = sustainEnd + RHODES_RELEASE_SEC;
  const endTime = releaseEnd + 0.01;

  const carrier = ctx.createOscillator();
  carrier.type = 'sine';
  carrier.frequency.setValueAtTime(f0, startTime);

  const tineMod = ctx.createOscillator();
  tineMod.type = 'sine';
  tineMod.frequency.setValueAtTime(Math.min(f0 * RHODES_TINE_RATIO, nyquistSafe), startTime);

  const tineScale = clamp((midi - 48) / (84 - 48), 0, 1);
  const tineDepth = f0 * (1.2 - 0.55 * tineScale) * (0.4 + 0.6 * clamp(velocity, 0, 1));
  const tineModGain = ctx.createGain();
  tineModGain.gain.setValueAtTime(Math.max(0.01, tineDepth), startTime);
  tineModGain.gain.exponentialRampToValueAtTime(0.01, startTime + RHODES_TINE_DECAY_SEC);
  tineModGain.gain.setValueAtTime(0, startTime + RHODES_TINE_DECAY_SEC + 0.001);

  const warmHarm = ctx.createOscillator();
  warmHarm.type = 'sine';
  warmHarm.frequency.setValueAtTime(Math.min(f0 * 2, nyquistSafe), startTime);
  const warmHarmGain = ctx.createGain();
  warmHarmGain.gain.setValueAtTime(0.16, startTime);
  warmHarmGain.gain.exponentialRampToValueAtTime(0.03, sustainEnd + 0.3);

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(clamp(f0 * 7, 1600, 4800), startTime);
  filter.Q.setValueAtTime(0.7, startTime);

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0, startTime);
  envGain.gain.linearRampToValueAtTime(peak, startTime + RHODES_ATTACK_SEC);
  envGain.gain.setTargetAtTime(peak * 0.72, startTime + RHODES_ATTACK_SEC, 0.25);
  envGain.gain.setValueAtTime(peak * 0.72, sustainEnd);
  envGain.gain.exponentialRampToValueAtTime(0.0001, releaseEnd);
  envGain.gain.linearRampToValueAtTime(0, releaseEnd + 0.005);

  tineMod.connect(tineModGain);
  tineModGain.connect(carrier.frequency);
  carrier.connect(filter);
  warmHarm.connect(warmHarmGain);
  warmHarmGain.connect(filter);
  filter.connect(envGain);
  connectOut(envGain, dest);

  carrier.start(startTime);
  carrier.stop(endTime);
  warmHarm.start(startTime);
  warmHarm.stop(endTime);
  tineMod.start(startTime);
  tineMod.stop(startTime + RHODES_TINE_DECAY_SEC + 0.01);

  const nodes: AudioNode[] = [
    carrier,
    tineMod,
    tineModGain,
    warmHarm,
    warmHarmGain,
    filter,
    envGain,
  ];
  const sources: StoppableSource[] = [carrier, tineMod, warmHarm];

  return createVoiceHandle(ctx, carrier, sources, nodes, envGain.gain, startTime, endTime);
};

/**
 * Kick: sine sweep 150 -> 45 Hz over 90 ms + 3 kHz bandpass click, 250 ms punchy decay.
 */
export const playKick: VoiceFn = (ctx, dest, _midi, velocity, startTime, _durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const peak = KICK_BASE_GAIN * voiceOutputTrimGain('kick') * v;
  const decayEnd = startTime + KICK_ATTACK_SEC + KICK_DECAY_SEC;
  const endTime = decayEnd + 0.01;

  const bodyOsc = ctx.createOscillator();
  bodyOsc.type = 'sine';
  bodyOsc.frequency.setValueAtTime(KICK_START_HZ, startTime);
  bodyOsc.frequency.exponentialRampToValueAtTime(KICK_END_HZ, startTime + KICK_SWEEP_SEC);

  const bodyEnv = ctx.createGain();
  bodyEnv.gain.setValueAtTime(0, startTime);
  bodyEnv.gain.linearRampToValueAtTime(peak, startTime + KICK_ATTACK_SEC);
  bodyEnv.gain.exponentialRampToValueAtTime(0.0001, decayEnd);
  bodyEnv.gain.linearRampToValueAtTime(0, decayEnd + 0.005);

  const clickSrc = ctx.createBufferSource();
  clickSrc.buffer = getClickNoiseBuffer(ctx);

  const clickFilter = ctx.createBiquadFilter();
  clickFilter.type = 'bandpass';
  clickFilter.frequency.setValueAtTime(KICK_CLICK_HZ, startTime);
  clickFilter.Q.setValueAtTime(2.0, startTime);

  const clickEnv = ctx.createGain();
  const clickPeak = Math.max(0.001, peak * 0.28);
  clickEnv.gain.setValueAtTime(0, startTime);
  clickEnv.gain.linearRampToValueAtTime(clickPeak, startTime + 0.001);
  clickEnv.gain.exponentialRampToValueAtTime(0.0001, startTime + KICK_CLICK_SEC);
  clickEnv.gain.linearRampToValueAtTime(0, startTime + KICK_CLICK_SEC + 0.001);

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(1, startTime);

  bodyOsc.connect(bodyEnv);
  bodyEnv.connect(outGain);
  clickSrc.connect(clickFilter);
  clickFilter.connect(clickEnv);
  clickEnv.connect(outGain);
  connectOut(outGain, dest);

  bodyOsc.start(startTime);
  bodyOsc.stop(endTime);
  clickSrc.start(startTime);
  clickSrc.stop(startTime + KICK_CLICK_SEC + 0.004);

  const nodes: AudioNode[] = [bodyOsc, bodyEnv, clickSrc, clickFilter, clickEnv, outGain];
  const sources: StoppableSource[] = [bodyOsc, clickSrc];

  return createVoiceHandle(ctx, bodyOsc, sources, nodes, outGain.gain, startTime, endTime);
};

/**
 * Snare: bandpassed noise (~1.8 kHz) + 180 Hz tone body, 180 ms decay.
 */
export const playSnare: VoiceFn = (ctx, dest, _midi, velocity, startTime, _durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const peak = SNARE_BASE_GAIN * voiceOutputTrimGain('snare') * v;
  const decayEnd = startTime + SNARE_ATTACK_SEC + SNARE_DECAY_SEC;
  const endTime = decayEnd + 0.01;

  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBuffer(ctx);

  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.setValueAtTime(SNARE_NOISE_HZ, startTime);
  noiseFilter.Q.setValueAtTime(1.1, startTime);

  const noiseEnv = ctx.createGain();
  noiseEnv.gain.setValueAtTime(0, startTime);
  noiseEnv.gain.linearRampToValueAtTime(peak * 0.85, startTime + SNARE_ATTACK_SEC);
  noiseEnv.gain.exponentialRampToValueAtTime(0.0001, decayEnd);
  noiseEnv.gain.linearRampToValueAtTime(0, decayEnd + 0.005);

  const toneOsc = ctx.createOscillator();
  toneOsc.type = 'triangle';
  toneOsc.frequency.setValueAtTime(220, startTime);
  toneOsc.frequency.exponentialRampToValueAtTime(SNARE_TONE_HZ, startTime + 0.035);

  const toneDecayEnd = startTime + SNARE_ATTACK_SEC + 0.1;
  const toneEnv = ctx.createGain();
  toneEnv.gain.setValueAtTime(0, startTime);
  toneEnv.gain.linearRampToValueAtTime(peak * 0.45, startTime + SNARE_ATTACK_SEC);
  toneEnv.gain.exponentialRampToValueAtTime(0.0001, toneDecayEnd);
  toneEnv.gain.linearRampToValueAtTime(0, toneDecayEnd + 0.005);

  const outGain = ctx.createGain();
  outGain.gain.setValueAtTime(1, startTime);

  noiseSrc.connect(noiseFilter);
  noiseFilter.connect(noiseEnv);
  noiseEnv.connect(outGain);
  toneOsc.connect(toneEnv);
  toneEnv.connect(outGain);
  connectOut(outGain, dest);

  noiseSrc.start(startTime);
  noiseSrc.stop(endTime);
  toneOsc.start(startTime);
  toneOsc.stop(toneDecayEnd + 0.008);

  const nodes: AudioNode[] = [noiseSrc, noiseFilter, noiseEnv, toneOsc, toneEnv, outGain];
  const sources: StoppableSource[] = [noiseSrc, toneOsc];

  return createVoiceHandle(ctx, noiseSrc, sources, nodes, outGain.gain, startTime, endTime);
};

/**
 * Clap: 3 staggered noise bursts + 190 ms filtered noise tail.
 */
export const playClap: VoiceFn = (ctx, dest, _midi, velocity, startTime, _durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const peak = CLAP_BASE_GAIN * voiceOutputTrimGain('clap') * v;
  const lastOffset = CLAP_BURST_OFFSETS_SEC[CLAP_BURST_OFFSETS_SEC.length - 1];
  const tailEnd = startTime + lastOffset + CLAP_TAIL_DECAY_SEC;
  const endTime = tailEnd + 0.01;

  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(CLAP_FILTER_HZ, startTime);
  filter.Q.setValueAtTime(1.4, startTime);

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0, startTime);
  for (let i = 0; i < CLAP_BURST_OFFSETS_SEC.length; i++) {
    const t = startTime + CLAP_BURST_OFFSETS_SEC[i];
    const isLast = i === CLAP_BURST_OFFSETS_SEC.length - 1;
    const burstPeak = isLast ? peak : peak * 0.72;
    if (i > 0) {
      envGain.gain.setValueAtTime(0.08 * peak, t);
    }
    envGain.gain.linearRampToValueAtTime(burstPeak, t + 0.0015);
    if (!isLast) {
      envGain.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.08 * peak), t + 0.009);
    }
  }
  envGain.gain.exponentialRampToValueAtTime(0.0001, tailEnd);
  envGain.gain.linearRampToValueAtTime(0, tailEnd + 0.005);

  noiseSrc.connect(filter);
  filter.connect(envGain);
  connectOut(envGain, dest);

  noiseSrc.start(startTime);
  noiseSrc.stop(endTime);

  const nodes: AudioNode[] = [noiseSrc, filter, envGain];
  return createVoiceHandle(ctx, noiseSrc, [noiseSrc], nodes, envGain.gain, startTime, endTime);
};

/**
 * Hat: highpassed noise (7.5 kHz HPF + 12.5 kHz LPF to avoid harshness),
 * 40 ms closed or 160-420 ms open when durationSec > 0.12.
 */
export const playHat: VoiceFn = (ctx, dest, _midi, velocity, startTime, durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const peak = HAT_BASE_GAIN * voiceOutputTrimGain('hat') * v;
  const decay = hatDecayDuration(durationSec);
  const decayEnd = startTime + HAT_ATTACK_SEC + decay;
  const endTime = decayEnd + 0.01;

  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBuffer(ctx);

  const hpf = ctx.createBiquadFilter();
  hpf.type = 'highpass';
  hpf.frequency.setValueAtTime(HAT_HIGHPASS_HZ, startTime);
  hpf.Q.setValueAtTime(0.8, startTime);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.frequency.setValueAtTime(HAT_LOWPASS_HZ, startTime);
  lpf.Q.setValueAtTime(0.7, startTime);

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0, startTime);
  envGain.gain.linearRampToValueAtTime(peak, startTime + HAT_ATTACK_SEC);
  envGain.gain.exponentialRampToValueAtTime(0.0001, decayEnd);
  envGain.gain.linearRampToValueAtTime(0, decayEnd + 0.005);

  noiseSrc.connect(hpf);
  hpf.connect(lpf);
  lpf.connect(envGain);
  connectOut(envGain, dest);

  noiseSrc.start(startTime);
  noiseSrc.stop(endTime);

  const nodes: AudioNode[] = [noiseSrc, hpf, lpf, envGain];
  return createVoiceHandle(ctx, noiseSrc, [noiseSrc], nodes, envGain.gain, startTime, endTime);
};

/**
 * Sub: mono bass with sine fundamental + quiet (-14 dB) lowpassed triangle one octave up
 * so bass remains audible on small phone/laptop speakers. 10 ms attack, gated by durationSec.
 */
export const playSub: VoiceFn = (ctx, dest, midi, velocity, startTime, durationSec, opts) => {
  const v = clamp(velocity, 0, 1) * resolvedGainScale(opts);
  if (v <= 0) return createNoopHandle(startTime);

  const f0 = midiToFreq(midi);
  const peak = SUB_BASE_GAIN * voiceOutputTrimGain('sub') * v;
  const sustainEnd = Math.max(startTime + SUB_ATTACK_SEC, startTime + durationSec);
  const releaseEnd = sustainEnd + SUB_RELEASE_SEC;
  const endTime = releaseEnd + 0.01;

  const subOsc = ctx.createOscillator();
  subOsc.type = 'sine';
  subOsc.frequency.setValueAtTime(f0, startTime);

  const harmOsc = ctx.createOscillator();
  harmOsc.type = 'triangle';
  harmOsc.frequency.setValueAtTime(f0 * 2, startTime);

  const harmFilter = ctx.createBiquadFilter();
  harmFilter.type = 'lowpass';
  harmFilter.frequency.setValueAtTime(SUB_HARMONIC_LP_HZ, startTime);
  harmFilter.Q.setValueAtTime(0.7, startTime);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(dbToGain(SUB_HARMONIC_DB), startTime);

  const envGain = ctx.createGain();
  envGain.gain.setValueAtTime(0, startTime);
  envGain.gain.linearRampToValueAtTime(peak, startTime + SUB_ATTACK_SEC);
  envGain.gain.setValueAtTime(peak, sustainEnd);
  envGain.gain.exponentialRampToValueAtTime(0.0001, releaseEnd);
  envGain.gain.linearRampToValueAtTime(0, releaseEnd + 0.005);

  subOsc.connect(envGain);
  harmOsc.connect(harmFilter);
  harmFilter.connect(harmGain);
  harmGain.connect(envGain);
  connectOut(envGain, dest);

  subOsc.start(startTime);
  subOsc.stop(endTime);
  harmOsc.start(startTime);
  harmOsc.stop(endTime);

  const nodes: AudioNode[] = [subOsc, harmOsc, harmFilter, harmGain, envGain];
  return createVoiceHandle(
    ctx,
    subOsc,
    [subOsc, harmOsc],
    nodes,
    envGain.gain,
    startTime,
    endTime,
  );
};

/**
 * Rising filtered-noise riser used during the 1-bar Drop cutout before beat-1 impact.
 */
export function playRiser(
  ctx: BaseAudioContext,
  dest: VoiceDestinations,
  startTime: number,
  durationSec: number,
  peakGain = 0.14,
): VoiceHandle {
  const dur = Math.max(0.05, durationSec);
  const endTime = startTime + dur + 0.01;

  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = getNoiseBuffer(ctx);
  noiseSrc.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(250, startTime);
  filter.frequency.exponentialRampToValueAtTime(3600, startTime + dur);
  filter.Q.setValueAtTime(2.2, startTime);

  const envGain = ctx.createGain();
  const rampPeakEnd = Math.max(startTime + 0.01, startTime + dur - 0.02);
  envGain.gain.setValueAtTime(0, startTime);
  envGain.gain.linearRampToValueAtTime(peakGain, rampPeakEnd);
  envGain.gain.linearRampToValueAtTime(0, startTime + dur);

  noiseSrc.connect(filter);
  filter.connect(envGain);
  connectOut(envGain, dest);

  noiseSrc.start(startTime);
  noiseSrc.stop(endTime);

  const nodes: AudioNode[] = [noiseSrc, filter, envGain];
  return createVoiceHandle(ctx, noiseSrc, [noiseSrc], nodes, envGain.gain, startTime, endTime);
}

export function playVoice(
  ctx: BaseAudioContext,
  dest: VoiceDestinations,
  voice: VoiceId,
  midi: number,
  velocity: number,
  startTime: number,
  durationSec: number,
  opts?: VoicePlayOptions,
): VoiceHandle {
  switch (voice) {
    case 'pad':
      return playPad(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'pluck':
      return playPluck(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'bell':
      return playBell(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'rhodes':
      return playRhodes(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'kick':
      return playKick(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'snare':
      return playSnare(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'clap':
      return playClap(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'hat':
      return playHat(ctx, dest, midi, velocity, startTime, durationSec, opts);
    case 'sub':
      return playSub(ctx, dest, midi, velocity, startTime, durationSec, opts);
  }
}
