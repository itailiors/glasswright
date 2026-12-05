import { describe, expect, it } from 'vitest';
import {
  ALL_VOICE_IDS,
  ARP_WET_SEND,
  BELL_ATTACK_SEC,
  HAT_CLOSED_DECAY_SEC,
  MASTER_CEILING_GAIN,
  PAD_ATTACK_SEC,
  PAD_BASE_GAIN,
  PAD_CHORD_ATTACK_SEC,
  PAD_CUTOFF_MAX_HZ,
  PAD_CUTOFF_MIN_HZ,
  PAD_RELEASE_SEC,
  PLUCK_ATTACK_SEC,
  REVERB_DECAY_SEC,
  REVERB_PREDELAY_SEC,
  VOICE_OUTPUT_TRIM_DB,
  WET_SEND_LEVELS,
  bellEnvelopeAt,
  centsToRatio,
  chordToneGainScale,
  createSoftLimiterCurve,
  dbToGain,
  generateReverbImpulseData,
  hatDecayDuration,
  measureBandRmsDb,
  measureLowBandRmsDb,
  midiToFreq,
  padEnvelopeAt,
  padLowpassCutoffHz,
  pluckEnvelopeAt,
  pluckFmScale,
  positiveMod,
  voiceEnvelopeAt,
  voiceOutputTrimGain,
  voiceTotalDuration,
} from '../../src/audio/math';

function makeSineBuffer(freqHz: number, durationSec: number, sampleRate: number, amp = 0.5): Float32Array {
  const len = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

describe('audio/math', () => {
  it('computes equal-temperament frequencies from MIDI notes', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 8);
    expect(midiToFreq(60)).toBeCloseTo(261.625565, 5);
    expect(midiToFreq(48) * 2).toBeCloseTo(midiToFreq(60), 8);
    expect(midiToFreq(84)).toBeCloseTo(midiToFreq(60) * 4, 8);
  });

  it('converts dB, cents, and positive modulo accurately', () => {
    expect(dbToGain(0)).toBeCloseTo(1, 8);
    expect(dbToGain(-20)).toBeCloseTo(0.1, 8);
    expect(centsToRatio(1200)).toBeCloseTo(2, 8);
    expect(centsToRatio(6) * centsToRatio(-6)).toBeCloseTo(1, 10);

    expect(positiveMod(4.5, 4)).toBeCloseTo(0.5, 8);
    expect(positiveMod(-0.25, 4)).toBeCloseTo(3.75, 8);
    expect(positiveMod(5, 0)).toBe(0);
  });

  it('covers every VoiceId in trim, wet send, duration, and envelope tables', () => {
    expect(ALL_VOICE_IDS).toHaveLength(9);
    expect(ARP_WET_SEND).toBeCloseTo(0.18, 8);

    for (const voice of ALL_VOICE_IDS) {
      expect(Number.isFinite(VOICE_OUTPUT_TRIM_DB[voice])).toBe(true);
      expect(Number.isFinite(WET_SEND_LEVELS[voice])).toBe(true);
      expect(WET_SEND_LEVELS[voice]).toBeGreaterThanOrEqual(0);
      expect(WET_SEND_LEVELS[voice]).toBeLessThanOrEqual(1);
      expect(voiceOutputTrimGain(voice)).toBeCloseTo(dbToGain(VOICE_OUTPUT_TRIM_DB[voice]), 8);

      const dur = voiceTotalDuration(voice, 0.4);
      expect(dur).toBeGreaterThan(0.03);
      expect(Number.isFinite(dur)).toBe(true);
      expect(voiceEnvelopeAt(voice, 0.015, 0.4, 0.8)).toBeGreaterThan(0);
      expect(voiceEnvelopeAt(voice, dur + 0.05, 0.4, 0.8)).toBe(0);
    }

    // Dry rhythm voices have 0 wet send; snare/clap have light dry-ish send
    expect(WET_SEND_LEVELS.kick).toBe(0);
    expect(WET_SEND_LEVELS.hat).toBe(0);
    expect(WET_SEND_LEVELS.sub).toBe(0);
    expect(WET_SEND_LEVELS.snare).toBeGreaterThan(0);
    expect(WET_SEND_LEVELS.clap).toBeGreaterThan(0);

    // Hat closed vs open threshold (> 0.12 s)
    expect(hatDecayDuration(0.05)).toBe(HAT_CLOSED_DECAY_SEC);
    expect(hatDecayDuration(0.12)).toBe(HAT_CLOSED_DECAY_SEC);
    expect(hatDecayDuration(0.25)).toBeGreaterThan(0.15);

    expect(chordToneGainScale(3)).toBeCloseTo(1, 8);
    expect(chordToneGainScale(4)).toBeCloseTo(Math.sqrt(3 / 4), 8);
    expect(chordToneGainScale(5)).toBeCloseTo(Math.sqrt(3 / 5), 8);
  });

  it('tracks pad lowpass cutoff with clamp bounds [800, 3000] Hz', () => {
    expect(padLowpassCutoffHz(100)).toBe(PAD_CUTOFF_MIN_HZ);
    expect(padLowpassCutoffHz(160)).toBe(800);
    expect(padLowpassCutoffHz(midiToFreq(60))).toBeCloseTo(midiToFreq(60) * 5, 6);
    expect(padLowpassCutoffHz(400)).toBe(2000);
    expect(padLowpassCutoffHz(600)).toBe(3000);
    expect(padLowpassCutoffHz(1200)).toBe(PAD_CUTOFF_MAX_HZ);
  });

  it('scales pluck FM depth down for lower chord tones', () => {
    expect(pluckFmScale(48)).toBeCloseTo(0.35, 8);
    expect(pluckFmScale(52)).toBeCloseTo(0.35, 8);
    expect(pluckFmScale(62)).toBeCloseTo(0.675, 8);
    expect(pluckFmScale(72)).toBeCloseTo(1.0, 8);
    expect(pluckFmScale(84)).toBeCloseTo(1.0, 8);
  });

  it('shapes pad, pluck, and bell envelopes accurately including pad -3 dB trim and 0.15 s chord attack', () => {
    expect(padEnvelopeAt(-0.01, 0.5, 1)).toBe(0);
    expect(padEnvelopeAt(0, 0.5, 1)).toBe(0);
    expect(padEnvelopeAt(0.005, 0.5, 0.35)).toBeGreaterThan(0.001);
    const padPeak = padEnvelopeAt(PAD_ATTACK_SEC, 0.5, 1);
    expect(padPeak).toBeCloseTo(PAD_BASE_GAIN * dbToGain(-3), 6);
    expect(padEnvelopeAt(0.3, 0.5, 1)).toBeCloseTo(padPeak, 8);
    expect(padEnvelopeAt(0.5 + PAD_RELEASE_SEC / 2, 0.5, 1)).toBeLessThan(padPeak * 0.1);
    expect(padEnvelopeAt(0.5 + PAD_RELEASE_SEC + 0.01, 0.5, 1)).toBe(0);

    expect(PAD_CHORD_ATTACK_SEC).toBe(0.15);
    expect(padEnvelopeAt(0.075, 0.5, 1, PAD_CHORD_ATTACK_SEC)).toBeCloseTo(padPeak * 0.5, 6);
    expect(padEnvelopeAt(PAD_CHORD_ATTACK_SEC, 0.5, 1, PAD_CHORD_ATTACK_SEC)).toBeCloseTo(padPeak, 8);

    expect(pluckEnvelopeAt(0, 0.6, 1)).toBe(0);
    const pluckPeak = pluckEnvelopeAt(PLUCK_ATTACK_SEC, 0.6, 1);
    expect(pluckPeak).toBeGreaterThan(0.25);
    expect(pluckEnvelopeAt(0.3, 0.6, 1)).toBeLessThan(pluckPeak * 0.1);
    expect(pluckEnvelopeAt(0.7, 0.6, 1)).toBe(0);

    expect(bellEnvelopeAt(0, 1.0, 0.8)).toBe(0);
    const bellFull = bellEnvelopeAt(BELL_ATTACK_SEC, 1.0, 1.0);
    const bellHalf = bellEnvelopeAt(BELL_ATTACK_SEC, 1.0, 0.5);
    expect(bellHalf).toBeCloseTo(bellFull * 0.5, 8);
    expect(bellEnvelopeAt(0.5, 1.0, 1.0)).toBeLessThan(bellFull * 0.05);
    expect(bellEnvelopeAt(1.02, 1.0, 1.0)).toBe(0);
  });

  it('builds a smooth odd-symmetric soft limiter curve', () => {
    const curve = createSoftLimiterCurve(1025);
    expect(curve).toHaveLength(1025);
    expect(curve[512]).toBeCloseTo(0, 8);
    const idxHalf = Math.round(0.75 * 1024);
    expect(curve[idxHalf]).toBeCloseTo(0.5, 6);
    for (let i = 0; i < curve.length; i++) {
      expect(Number.isFinite(curve[i])).toBe(true);
      expect(Math.abs(curve[i])).toBeLessThan(0.96);
    }
    expect(curve[curve.length - 1] * MASTER_CEILING_GAIN).toBeLessThan(0.89);
    expect(curve[0]).toBeCloseTo(-curve[curve.length - 1], 6);
  });

  it('generates finite, decaying, damped stereo reverb impulse responses', () => {
    const sampleRate = 44100;
    const ir = generateReverbImpulseData(sampleRate);
    const expectedPreDelay = Math.round(REVERB_PREDELAY_SEC * sampleRate);
    const expectedDecay = Math.round(REVERB_DECAY_SEC * sampleRate);

    expect(ir.preDelaySamples).toBe(expectedPreDelay);
    expect(ir.length).toBe(expectedPreDelay + expectedDecay);
    expect(ir.left).toHaveLength(ir.length);
    expect(ir.right).toHaveLength(ir.length);

    for (let i = 0; i < expectedPreDelay; i++) {
      expect(ir.left[i]).toBe(0);
      expect(ir.right[i]).toBe(0);
    }

    let sumL = 0;
    let sumR = 0;
    let diffEnergy = 0;
    for (let i = 0; i < ir.length; i++) {
      expect(Number.isFinite(ir.left[i])).toBe(true);
      expect(Number.isFinite(ir.right[i])).toBe(true);
      sumL += ir.left[i];
      sumR += ir.right[i];
      const d = ir.left[i] - ir.right[i];
      diffEnergy += d * d;
    }
    expect(Math.abs(sumL / ir.length)).toBeLessThan(1e-6);
    expect(Math.abs(sumR / ir.length)).toBeLessThan(1e-6);
    expect(diffEnergy).toBeGreaterThan(0.1);

    const rmsWindow = (startSec: number, lenSec: number) => {
      const s = expectedPreDelay + Math.round(startSec * sampleRate);
      const n = Math.round(lenSec * sampleRate);
      let acc = 0;
      for (let i = s; i < s + n; i++) {
        acc += ir.left[i] * ir.left[i];
      }
      return Math.sqrt(acc / n);
    };
    expect(rmsWindow(0.0, 0.3)).toBeGreaterThan(rmsWindow(0.6, 0.3));
    expect(rmsWindow(0.6, 0.3)).toBeGreaterThan(rmsWindow(1.2, 0.3));
    expect(rmsWindow(1.2, 0.3)).toBeGreaterThan(rmsWindow(1.8, 0.3));

    let hfEnergy = 0;
    let totalEnergy = 0;
    for (let i = expectedPreDelay + 1; i < expectedPreDelay + 8000; i++) {
      const diff = ir.left[i] - ir.left[i - 1];
      hfEnergy += diff * diff;
      totalEnergy += ir.left[i] * ir.left[i];
    }
    expect(hfEnergy / totalEnergy).toBeLessThan(0.5);
  });

  it('measures sub-120 Hz and 40-100 Hz band RMS accurately', () => {
    const sr = 44100;
    const subSine = makeSineBuffer(60, 1.0, sr);
    const subRes = measureLowBandRmsDb(subSine, subSine, sr, 120);
    expect(subRes.relativeDb).toBeGreaterThan(-1.5);

    const cutoffSine = makeSineBuffer(120, 1.0, sr);
    const cutoffRes = measureLowBandRmsDb(cutoffSine, cutoffSine, sr, 120);
    expect(cutoffRes.relativeDb).toBeCloseTo(-3.0, 0.5);

    const highSine = makeSineBuffer(440, 1.0, sr);
    const highRes = measureLowBandRmsDb(highSine, highSine, sr, 120);
    expect(highRes.relativeDb).toBeLessThan(-20);

    // 40-100 Hz band measurement isolates 60 Hz kick fundamental from 261 Hz chords
    const kickBandHit = measureBandRmsDb(subSine, subSine, sr, 40, 100);
    const chordBandHit = measureBandRmsDb(highSine, highSine, sr, 40, 100);
    expect(kickBandHit.bandDb - chordBandHit.bandDb).toBeGreaterThan(20);
  });
});
