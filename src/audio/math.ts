import type { VoiceId } from '../types';

export const ALL_VOICE_IDS: readonly VoiceId[] = [
  'pad',
  'pluck',
  'bell',
  'rhodes',
  'kick',
  'snare',
  'hat',
  'clap',
  'sub',
];

export const MASTER_CEILING_GAIN = 0.89; // ~ -1.01 dBFS
export const MASTER_HIGHPASS_HZ = 110;
export const MASTER_HIGHPASS_Q = 0.707;
export const MASTER_LOWSHELF_HZ = 220;
export const MASTER_LOWSHELF_DB = -3;

export const RHYTHM_HIGHPASS_HZ = 30;
export const RHYTHM_HIGHPASS_Q = 0.707;
export const RHYTHM_COMP_THRESHOLD = -10;
export const RHYTHM_COMP_RATIO = 8;
export const RHYTHM_COMP_KNEE = 6;
export const RHYTHM_COMP_ATTACK_SEC = 0.002;
export const RHYTHM_COMP_RELEASE_SEC = 0.08;
export const RHYTHM_REVERB_DECAY_SEC = 0.65;
export const RHYTHM_REVERB_PREDELAY_SEC = 0.008;
export const RHYTHM_REVERB_DAMPING_HZ = 3800;
export const RHYTHM_WET_SCALE = 0.55;

export const DUCK_DB = 3;
export const DUCK_ATTACK_SEC = 0.005;
export const DUCK_RECOVERY_SEC = 0.08;

export const ARP_WET_SEND = 0.18;

export const WET_SEND_LEVELS: Readonly<Record<VoiceId, number>> = {
  pad: 0.3,
  pluck: 0.22,
  bell: 0.34,
  rhodes: 0.24,
  kick: 0,
  snare: 0.14,
  clap: 0.18,
  hat: 0,
  sub: 0,
};

export const VOICE_OUTPUT_TRIM_DB: Readonly<Record<VoiceId, number>> = {
  pad: -3,
  pluck: 0,
  bell: -1,
  rhodes: -2,
  kick: 0,
  snare: -1,
  clap: -2,
  hat: -4,
  sub: -4,
};

export const PAD_ATTACK_SEC = 0.09;
export const PAD_CHORD_ATTACK_SEC = 0.15;
export const PAD_RELEASE_SEC = 0.65;
export const PAD_DETUNE_CENTS = 6;
export const PAD_CUTOFF_MULTIPLIER = 5;
export const PAD_CUTOFF_MIN_HZ = 800;
export const PAD_CUTOFF_MAX_HZ = 3000;
export const PAD_BASE_GAIN = 0.22;

export const PLUCK_ATTACK_SEC = 0.002;
export const PLUCK_FM_RATIO = 3;
export const PLUCK_FM_DECAY_SEC = 0.045;
export const PLUCK_CLICK_SEC = 0.008;
export const PLUCK_CLICK_HZ = 2400;
export const PLUCK_BASE_GAIN = 0.28;

export const BELL_ATTACK_SEC = 0.004;
export const BELL_BASE_GAIN = 0.22;
export const BELL_MAX_PARTIAL_HZ = 8000;
export const BELL_PARTIALS = [
  { ratio: 1.0, db: 0, decayMul: 1.0 },
  { ratio: 2.76, db: -14, decayMul: 0.62 },
  { ratio: 5.4, db: -22, decayMul: 0.38 },
] as const;

export const RHODES_ATTACK_SEC = 0.005;
export const RHODES_RELEASE_SEC = 1.2;
export const RHODES_TINE_RATIO = 14;
export const RHODES_TINE_DECAY_SEC = 0.075;
export const RHODES_BASE_GAIN = 0.24;

export const KICK_START_HZ = 150;
export const KICK_END_HZ = 45;
export const KICK_SWEEP_SEC = 0.09;
export const KICK_ATTACK_SEC = 0.002;
export const KICK_DECAY_SEC = 0.25;
export const KICK_CLICK_HZ = 3000;
export const KICK_CLICK_SEC = 0.012;
export const KICK_BASE_GAIN = 0.52;

export const SNARE_ATTACK_SEC = 0.002;
export const SNARE_DECAY_SEC = 0.18;
export const SNARE_NOISE_HZ = 1800;
export const SNARE_TONE_HZ = 180;
export const SNARE_BASE_GAIN = 0.42;

export const CLAP_BURST_OFFSETS_SEC = [0, 0.011, 0.022] as const;
export const CLAP_TAIL_DECAY_SEC = 0.19;
export const CLAP_FILTER_HZ = 1350;
export const CLAP_BASE_GAIN = 0.4;

export const HAT_ATTACK_SEC = 0.0015;
export const HAT_CLOSED_DECAY_SEC = 0.04;
export const HAT_OPEN_THRESHOLD_SEC = 0.12;
export const HAT_HIGHPASS_HZ = 7500;
export const HAT_LOWPASS_HZ = 12500;
export const HAT_BASE_GAIN = 0.24;

export const SUB_ATTACK_SEC = 0.01;
export const SUB_RELEASE_SEC = 0.035;
export const SUB_HARMONIC_DB = -14;
export const SUB_HARMONIC_LP_HZ = 750;
export const SUB_BASE_GAIN = 0.34;

export const REVERB_DECAY_SEC = 2.4;
export const REVERB_PREDELAY_SEC = 0.022;
export const REVERB_DAMPING_HZ = 4200;

export const LOW_BAND_CUTOFF_HZ = 120;
export const LOW_BAND_MAX_RELATIVE_DB = -12;

export function clamp(x: number, min: number, max: number): number {
  if (x < min) return min;
  if (x > max) return max;
  return x;
}

export function positiveMod(a: number, m: number): number {
  if (m <= 0 || !Number.isFinite(m)) return 0;
  const r = a % m;
  if (r < 0) return r + m;
  return r === 0 ? 0 : r;
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

export function centsToRatio(cents: number): number {
  return Math.pow(2, cents / 1200);
}

export function voiceOutputTrimGain(voice: VoiceId): number {
  return dbToGain(VOICE_OUTPUT_TRIM_DB[voice]);
}

/**
 * Reference per-note gain scaling for N-tone chords so a 5-note chord is not louder than a 3-note chord.
 * Note: `src/engine` already applies `1 / Math.sqrt(nTones / 3)` into `NoteEvent.velocity`, so audio
 * does NOT double-apply it on scheduled events.
 */
export function chordToneGainScale(nTones: number): number {
  return 1 / Math.sqrt(Math.max(1, nTones) / 3);
}

export function padLowpassCutoffHz(freqHz: number): number {
  return clamp(freqHz * PAD_CUTOFF_MULTIPLIER, PAD_CUTOFF_MIN_HZ, PAD_CUTOFF_MAX_HZ);
}

export function pluckFmScale(midi: number): number {
  const t = clamp((midi - 52) / (72 - 52), 0, 1);
  return 0.35 + 0.65 * t;
}

function attackExpEnvelopeAt(
  t: number,
  attackSec: number,
  decaySec: number,
  peak: number,
  fadeSec = 0.005,
): number {
  const decayEnd = attackSec + decaySec;
  const fadeEnd = decayEnd + fadeSec;
  if (t >= fadeEnd || t < 0) return 0;
  if (t < attackSec) {
    return peak * (t / attackSec);
  }
  if (t <= decayEnd) {
    const floor = 0.0001;
    if (peak <= floor) return floor;
    const ratio = (t - attackSec) / decaySec;
    return peak * Math.pow(floor / peak, ratio);
  }
  return 0.0001 * (1 - (t - decayEnd) / fadeSec);
}

function gatedEnvelopeAt(
  t: number,
  attackSec: number,
  durationSec: number,
  releaseSec: number,
  peak: number,
): number {
  const sustainEnd = Math.max(attackSec, durationSec);
  const releaseEnd = sustainEnd + releaseSec;
  const fadeEnd = releaseEnd + 0.005;
  if (t >= fadeEnd || t < 0) return 0;
  if (t < attackSec) {
    return peak * (t / attackSec);
  }
  if (t <= sustainEnd) {
    return peak;
  }
  if (t <= releaseEnd) {
    const floor = 0.0001;
    if (peak <= floor) return floor;
    const ratio = (t - sustainEnd) / releaseSec;
    return peak * Math.pow(floor / peak, ratio);
  }
  return 0.0001 * (1 - (t - releaseEnd) / 0.005);
}

export function padTotalDuration(durationSec: number, attackSec = PAD_ATTACK_SEC): number {
  return Math.max(attackSec, durationSec) + PAD_RELEASE_SEC + 0.01;
}

export function padEnvelopeAt(
  t: number,
  durationSec: number,
  velocity: number,
  attackSec = PAD_ATTACK_SEC,
): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = PAD_BASE_GAIN * voiceOutputTrimGain('pad') * v;
  return gatedEnvelopeAt(t, attackSec, durationSec, PAD_RELEASE_SEC, peak);
}

export function pluckDecayDuration(durationSec: number): number {
  return clamp(durationSec, 0.18, 2.4);
}

export function pluckTotalDuration(durationSec: number): number {
  return PLUCK_ATTACK_SEC + pluckDecayDuration(durationSec) + 0.01;
}

export function pluckEnvelopeAt(t: number, durationSec: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = PLUCK_BASE_GAIN * voiceOutputTrimGain('pluck') * v;
  return attackExpEnvelopeAt(t, PLUCK_ATTACK_SEC, pluckDecayDuration(durationSec), peak);
}

export function bellDecayDuration(durationSec: number): number {
  return clamp(durationSec, 0.35, 3.2);
}

export function bellTotalDuration(durationSec: number): number {
  return BELL_ATTACK_SEC + bellDecayDuration(durationSec) + 0.01;
}

export function bellEnvelopeAt(t: number, durationSec: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = BELL_BASE_GAIN * voiceOutputTrimGain('bell') * v;
  return attackExpEnvelopeAt(t, BELL_ATTACK_SEC, bellDecayDuration(durationSec), peak);
}

export function rhodesTotalDuration(durationSec: number): number {
  return Math.max(RHODES_ATTACK_SEC, durationSec) + RHODES_RELEASE_SEC + 0.01;
}

export function rhodesEnvelopeAt(t: number, durationSec: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = RHODES_BASE_GAIN * voiceOutputTrimGain('rhodes') * v;
  return gatedEnvelopeAt(t, RHODES_ATTACK_SEC, durationSec, RHODES_RELEASE_SEC, peak);
}

export function kickTotalDuration(): number {
  return KICK_ATTACK_SEC + KICK_DECAY_SEC + 0.01;
}

export function kickEnvelopeAt(t: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = KICK_BASE_GAIN * voiceOutputTrimGain('kick') * v;
  return attackExpEnvelopeAt(t, KICK_ATTACK_SEC, KICK_DECAY_SEC, peak);
}

export function snareTotalDuration(): number {
  return SNARE_ATTACK_SEC + SNARE_DECAY_SEC + 0.01;
}

export function snareEnvelopeAt(t: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = SNARE_BASE_GAIN * voiceOutputTrimGain('snare') * v;
  return attackExpEnvelopeAt(t, SNARE_ATTACK_SEC, SNARE_DECAY_SEC, peak);
}

export function clapTotalDuration(): number {
  const lastOffset = CLAP_BURST_OFFSETS_SEC[CLAP_BURST_OFFSETS_SEC.length - 1];
  return lastOffset + CLAP_TAIL_DECAY_SEC + 0.01;
}

export function clapEnvelopeAt(t: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const lastOffset = CLAP_BURST_OFFSETS_SEC[CLAP_BURST_OFFSETS_SEC.length - 1];
  const peak = CLAP_BASE_GAIN * voiceOutputTrimGain('clap') * v;
  if (t < lastOffset) {
    return peak * 0.65;
  }
  return attackExpEnvelopeAt(t - lastOffset, 0.002, CLAP_TAIL_DECAY_SEC, peak);
}

export function hatDecayDuration(durationSec: number): number {
  return durationSec > HAT_OPEN_THRESHOLD_SEC
    ? clamp(durationSec, 0.16, 0.42)
    : HAT_CLOSED_DECAY_SEC;
}

export function hatTotalDuration(durationSec: number): number {
  return HAT_ATTACK_SEC + hatDecayDuration(durationSec) + 0.01;
}

export function hatEnvelopeAt(t: number, durationSec: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = HAT_BASE_GAIN * voiceOutputTrimGain('hat') * v;
  return attackExpEnvelopeAt(t, HAT_ATTACK_SEC, hatDecayDuration(durationSec), peak);
}

export function subTotalDuration(durationSec: number): number {
  return Math.max(SUB_ATTACK_SEC, durationSec) + SUB_RELEASE_SEC + 0.01;
}

export function subEnvelopeAt(t: number, durationSec: number, velocity: number): number {
  const v = clamp(velocity, 0, 1);
  if (v <= 0 || t < 0) return 0;
  const peak = SUB_BASE_GAIN * voiceOutputTrimGain('sub') * v;
  return gatedEnvelopeAt(t, SUB_ATTACK_SEC, durationSec, SUB_RELEASE_SEC, peak);
}

export function voiceEnvelopeAt(
  voice: VoiceId,
  t: number,
  durationSec: number,
  velocity: number,
  attackSec?: number,
): number {
  switch (voice) {
    case 'pad':
      return padEnvelopeAt(t, durationSec, velocity, attackSec);
    case 'pluck':
      return pluckEnvelopeAt(t, durationSec, velocity);
    case 'bell':
      return bellEnvelopeAt(t, durationSec, velocity);
    case 'rhodes':
      return rhodesEnvelopeAt(t, durationSec, velocity);
    case 'kick':
      return kickEnvelopeAt(t, velocity);
    case 'snare':
      return snareEnvelopeAt(t, velocity);
    case 'clap':
      return clapEnvelopeAt(t, velocity);
    case 'hat':
      return hatEnvelopeAt(t, durationSec, velocity);
    case 'sub':
      return subEnvelopeAt(t, durationSec, velocity);
  }
}

export function voiceTotalDuration(
  voice: VoiceId,
  durationSec: number,
  attackSec?: number,
): number {
  switch (voice) {
    case 'pad':
      return padTotalDuration(durationSec, attackSec);
    case 'pluck':
      return pluckTotalDuration(durationSec);
    case 'bell':
      return bellTotalDuration(durationSec);
    case 'rhodes':
      return rhodesTotalDuration(durationSec);
    case 'kick':
      return kickTotalDuration();
    case 'snare':
      return snareTotalDuration();
    case 'clap':
      return clapTotalDuration();
    case 'hat':
      return hatTotalDuration(durationSec);
    case 'sub':
      return subTotalDuration(durationSec);
  }
}

/**
 * Soft-knee waveshaper curve: unity linear inside [-0.75, 0.75], smooth tanh saturation outside.
 * Combined with MASTER_CEILING_GAIN (0.89), keeps output below -1 dBFS.
 */
export function createSoftLimiterCurve(samples = 2048): Float32Array<ArrayBuffer> {
  const count = Math.max(3, samples);
  const curve = new Float32Array(new ArrayBuffer(count * 4));
  const knee = 0.75;
  const headroom = 0.2;
  for (let i = 0; i < count; i++) {
    const x = (2 * i) / (count - 1) - 1;
    const absX = Math.abs(x);
    if (absX <= knee) {
      curve[i] = x;
    } else {
      curve[i] = Math.sign(x) * (knee + headroom * Math.tanh((absX - knee) / headroom));
    }
  }
  return curve;
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ReverbImpulseOptions = {
  decaySec?: number;
  preDelaySec?: number;
  dampingHz?: number;
  seed?: number;
};

export type ReverbImpulseData = {
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
  length: number;
  preDelaySamples: number;
};

const impulseCache = new Map<string, ReverbImpulseData>();

/**
 * Deterministic procedural stereo cathedral impulse response:
 * 22 ms silent pre-delay, 2.4 s exponential decay (-60 dB), 2-pole damping above 4.2 kHz.
 */
export function generateReverbImpulseData(
  sampleRate: number,
  opts?: ReverbImpulseOptions,
): ReverbImpulseData {
  const decaySec = opts?.decaySec ?? REVERB_DECAY_SEC;
  const preDelaySec = opts?.preDelaySec ?? REVERB_PREDELAY_SEC;
  const dampingHz = opts?.dampingHz ?? REVERB_DAMPING_HZ;
  const seed = opts?.seed ?? 0x51a7c0de;

  const cacheKey = `${sampleRate}:${decaySec}:${preDelaySec}:${dampingHz}:${seed}`;
  const cached = impulseCache.get(cacheKey);
  if (cached) return cached;

  const preDelaySamples = Math.max(0, Math.round(preDelaySec * sampleRate));
  const decaySamples = Math.max(1, Math.round(decaySec * sampleRate));
  const length = preDelaySamples + decaySamples;

  const left = new Float32Array(new ArrayBuffer(length * 4));
  const right = new Float32Array(new ArrayBuffer(length * 4));

  const alpha = 1 - Math.exp((-2 * Math.PI * dampingHz) / sampleRate);
  const fadeSamples = Math.min(decaySamples, Math.max(1, Math.round(0.005 * sampleRate)));
  const decayLn = 6.907755278982137; // ln(1000) -> -60 dB at decaySec

  const fillChannel = (out: Float32Array<ArrayBuffer>, channelSeed: number) => {
    const rand = createMulberry32(channelSeed);
    let lp1 = 0;
    let lp2 = 0;
    let sum = 0;

    for (let i = preDelaySamples; i < length; i++) {
      const n = i - preDelaySamples;
      const t = n / sampleRate;
      const white = rand() * 2 - 1;
      lp1 += alpha * (white - lp1);
      lp2 += alpha * (lp1 - lp2);

      let env = Math.exp((-decayLn * t) / decaySec);
      const fromEnd = length - 1 - i;
      if (fromEnd < fadeSamples) {
        env *= 0.5 * (1 - Math.cos((Math.PI * (fromEnd + 1)) / fadeSamples));
      }
      const sample = lp2 * env;
      out[i] = sample;
      sum += sample;
    }

    const mean = sum / decaySamples;
    let energy = 0;
    for (let i = preDelaySamples; i < length; i++) {
      const centered = out[i] - mean;
      out[i] = centered;
      energy += centered * centered;
    }

    const rmsEnergy = Math.sqrt(energy);
    if (rmsEnergy > 1e-12) {
      const targetNorm = 0.85;
      const scale = targetNorm / rmsEnergy;
      for (let i = preDelaySamples; i < length; i++) {
        out[i] *= scale;
      }
    }
  };

  fillChannel(left, seed);
  fillChannel(right, (seed ^ 0x9e3779b9) >>> 0);

  const result: ReverbImpulseData = { left, right, length, preDelaySamples };
  if (impulseCache.size < 8) {
    impulseCache.set(cacheKey, result);
  }
  return result;
}

type BiquadCoeffs = {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
};

function createLowpassBiquadCoeffs(sampleRate: number, cutoffHz: number, q: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * cutoffHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);

  const a0 = 1 + alpha;
  const b1 = (1 - cosW0) / a0;
  const b0 = b1 * 0.5;
  const b2 = b0;
  const a1 = (-2 * cosW0) / a0;
  const a2 = (1 - alpha) / a0;

  return { b0, b1, b2, a1, a2 };
}

function createHighpassBiquadCoeffs(sampleRate: number, cutoffHz: number, q: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * cutoffHz) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);

  const a0 = 1 + alpha;
  const b0 = (1 + cosW0) / (2 * a0);
  const b1 = -(1 + cosW0) / a0;
  const b2 = b0;
  const a1 = (-2 * cosW0) / a0;
  const a2 = (1 - alpha) / a0;

  return { b0, b1, b2, a1, a2 };
}

function runCascadedBiquads(
  samples: Float32Array,
  stages: readonly BiquadCoeffs[],
): { filteredEnergy: number; totalEnergy: number } {
  const z1 = new Float64Array(stages.length);
  const z2 = new Float64Array(stages.length);
  let filteredEnergy = 0;
  let totalEnergy = 0;

  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    totalEnergy += x * x;

    let y = x;
    for (let s = 0; s < stages.length; s++) {
      const c = stages[s];
      const out = c.b0 * y + z1[s];
      z1[s] = c.b1 * y - c.a1 * out + z2[s];
      z2[s] = c.b2 * y - c.a2 * out;
      y = out;
    }

    filteredEnergy += y * y;
  }

  return { filteredEnergy, totalEnergy };
}

/**
 * Measures stereo RMS energy below `cutoffHz` relative to total RMS using a
 * 4th-order Butterworth biquad low-pass filter. Used by the offline 'no rumble' self-test.
 */
export function measureLowBandRmsDb(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  cutoffHz = LOW_BAND_CUTOFF_HZ,
): { lowRms: number; totalRms: number; relativeDb: number } {
  const len = Math.min(left.length, right.length);
  if (len === 0 || sampleRate <= 0) {
    return { lowRms: 0, totalRms: 0, relativeDb: 0 };
  }

  const stages = [
    createLowpassBiquadCoeffs(sampleRate, cutoffHz, 0.541196100146197),
    createLowpassBiquadCoeffs(sampleRate, cutoffHz, 1.3065629648763766),
  ];

  const leftSlice = left.length === len ? left : left.subarray(0, len);
  const rightSlice = right.length === len ? right : right.subarray(0, len);
  const resL = runCascadedBiquads(leftSlice, stages);
  const resR = runCascadedBiquads(rightSlice, stages);

  const count = 2 * len;
  const lowRms = Math.sqrt((resL.filteredEnergy + resR.filteredEnergy) / count);
  const totalRms = Math.sqrt((resL.totalEnergy + resR.totalEnergy) / count);
  const relativeDb =
    totalRms > 0 ? (lowRms > 0 ? 20 * Math.log10(lowRms / totalRms) : -Infinity) : 0;

  return { lowRms, totalRms, relativeDb };
}

/**
 * Measures stereo RMS energy inside `[lowHz, highHz]` using cascaded 4th-order
 * Butterworth high-pass and low-pass biquads. Used for the 40-100 Hz kick energy self-test.
 */
export function measureBandRmsDb(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  lowHz: number,
  highHz: number,
): { bandRms: number; bandDb: number; totalRms: number; relativeDb: number } {
  const len = Math.min(left.length, right.length);
  if (len === 0 || sampleRate <= 0 || lowHz >= highHz) {
    return { bandRms: 0, bandDb: -Infinity, totalRms: 0, relativeDb: -Infinity };
  }

  const stages = [
    createHighpassBiquadCoeffs(sampleRate, lowHz, 0.541196100146197),
    createHighpassBiquadCoeffs(sampleRate, lowHz, 1.3065629648763766),
    createLowpassBiquadCoeffs(sampleRate, highHz, 0.541196100146197),
    createLowpassBiquadCoeffs(sampleRate, highHz, 1.3065629648763766),
  ];

  const leftSlice = left.length === len ? left : left.subarray(0, len);
  const rightSlice = right.length === len ? right : right.subarray(0, len);
  const resL = runCascadedBiquads(leftSlice, stages);
  const resR = runCascadedBiquads(rightSlice, stages);

  const count = 2 * len;
  const bandRms = Math.sqrt((resL.filteredEnergy + resR.filteredEnergy) / count);
  const totalRms = Math.sqrt((resL.totalEnergy + resR.totalEnergy) / count);
  const bandDb = bandRms > 0 ? 20 * Math.log10(bandRms) : -Infinity;
  const relativeDb =
    totalRms > 0 ? (bandRms > 0 ? 20 * Math.log10(bandRms / totalRms) : -Infinity) : -Infinity;

  return { bandRms, bandDb, totalRms, relativeDb };
}
