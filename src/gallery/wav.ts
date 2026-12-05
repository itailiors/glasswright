import { renderWindowOffline } from '../audio';
import { computeAll } from '../band';
import { normalizeGroove, periodFor } from '../groove';
import type { GlassWindow } from '../types';

export type AudioBufferLike = {
  readonly numberOfChannels: number;
  readonly sampleRate: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
};

export type WavErrorCode = 'UNSUPPORTED' | 'INVALID_BUFFER' | 'RENDER_ERROR';

export class WavExportError extends Error {
  readonly code: WavErrorCode;

  constructor(code: WavErrorCode, message: string) {
    super(message);
    this.name = 'WavExportError';
    this.code = code;
  }
}

export type BounceLoopWavOptions = {
  sampleRate?: number;
};

const WAV_HEADER_BYTES = 44;

function writeAscii4CC(view: DataView, offset: number, tag: string): void {
  for (let i = 0; i < 4; i++) {
    view.setUint8(offset + i, tag.charCodeAt(i) & 0xff);
  }
}

/**
 * Returns `true` if `OfflineAudioContext` is available for offline WAV loop rendering.
 */
export function isWavBounceSupported(): boolean {
  return typeof OfflineAudioContext !== 'undefined';
}

/**
 * Slices `[startFrame, endFrame)` from an `AudioBufferLike` without copying samples.
 */
export function sliceAudioBuffer(
  buffer: AudioBufferLike,
  startFrame: number,
  endFrame: number,
): AudioBufferLike {
  if (!buffer || !Number.isInteger(buffer.numberOfChannels) || buffer.numberOfChannels < 1) {
    throw new WavExportError('INVALID_BUFFER', 'Audio buffer has no channels to slice.');
  }
  const safeStart = Math.max(0, Math.min(buffer.length, Math.floor(startFrame)));
  const safeEnd = Math.max(safeStart, Math.min(buffer.length, Math.floor(endFrame)));
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    channels.push(buffer.getChannelData(ch).subarray(safeStart, safeEnd));
  }
  return {
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: buffer.sampleRate,
    length: safeEnd - safeStart,
    getChannelData: (ch: number) => channels[ch],
  };
}

/**
 * Encodes a mono or multi-channel `AudioBufferLike` as a 16-bit PCM RIFF/WAVE file
 * using TPDF-free simple rounding and hard clamping to `[-1, 1]`.
 */
export function encodeWav(buffer: AudioBufferLike): Uint8Array<ArrayBuffer> {
  if (
    !buffer ||
    !Number.isInteger(buffer.numberOfChannels) ||
    buffer.numberOfChannels < 1 ||
    !Number.isFinite(buffer.sampleRate) ||
    buffer.sampleRate <= 0 ||
    !Number.isInteger(buffer.length) ||
    buffer.length < 0
  ) {
    throw new WavExportError('INVALID_BUFFER', 'Invalid audio buffer metadata for WAV encoding.');
  }

  const numChannels = buffer.numberOfChannels;
  const sampleRate = Math.round(buffer.sampleRate);
  const frameCount = buffer.length;

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    const data = buffer.getChannelData(ch);
    if (!data || data.length < frameCount) {
      throw new WavExportError('INVALID_BUFFER', `Channel ${ch} has insufficient sample data.`);
    }
    channels.push(data);
  }

  const blockAlign = numChannels * 2;
  const byteRate = sampleRate * blockAlign;
  const dataSize = frameCount * blockAlign;
  const outBuffer = new ArrayBuffer(WAV_HEADER_BYTES + dataSize);
  const view = new DataView(outBuffer);

  // RIFF chunk descriptor
  writeAscii4CC(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii4CC(view, 8, 'WAVE');

  // fmt sub-chunk (16-bit PCM)
  writeAscii4CC(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  // data sub-chunk
  writeAscii4CC(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = WAV_HEADER_BYTES;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const raw = channels[ch][i];
      const clamped = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
      const scaled = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
      const int16 = Math.max(-32768, Math.min(32767, scaled));
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return new Uint8Array(outBuffer);
}

/**
 * Renders 2 loop cycles offline using `computeAll` and returns a 16-bit PCM `audio/wav` Blob
 * containing ONLY the second cycle (`[period*sr, 2*period*sr)`) so reverb tails wrap seamlessly.
 */
export async function bounceLoopWav(
  win: GlassWindow,
  opts?: BounceLoopWavOptions,
): Promise<Blob> {
  if (!isWavBounceSupported()) {
    throw new WavExportError(
      'UNSUPPORTED',
      'OfflineAudioContext is not available in this browser.',
    );
  }

  const sampleRate = opts?.sampleRate ?? 44100;
  try {
    const rendered = await renderWindowOffline(
      win,
      { computeNotes: computeAll },
      { cycles: 2, sampleRate, extraTailSec: 0.01 },
    );

    const periodSec = periodFor(normalizeGroove(win?.groove));
    const sr = rendered.sampleRate;
    // The compressors delay the signal by their 6 ms lookahead: shift the slice so beat 1 sits at frame 0.
    const delayFrames = Math.round(0.006 * sr);
    const startFrame = Math.round(periodSec * sr) + delayFrames;
    const endFrame = Math.min(rendered.length, Math.round(2 * periodSec * sr) + delayFrames);
    const secondCycle = sliceAudioBuffer(rendered, startFrame, endFrame);
    const wavBytes = encodeWav(secondCycle);
    return new Blob([wavBytes], { type: 'audio/wav' });
  } catch (err) {
    if (err instanceof WavExportError) {
      throw err;
    }
    throw new WavExportError(
      'RENDER_ERROR',
      err instanceof Error ? err.message : 'Failed to render offline WAV loop.',
    );
  }
}
