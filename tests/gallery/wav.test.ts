import { describe, expect, it } from 'vitest';
import { defaultGroove, periodFor, withGroove } from '../../src/groove';
import {
  WavExportError,
  bounceLoopWav,
  encodeWav,
  isWavBounceSupported,
  sliceAudioBuffer,
  type AudioBufferLike,
} from '../../src/gallery/wav';
import type { GlassWindow } from '../../src/types';

function readAscii4CC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

function makeFakeBuffer(channels: Float32Array[], sampleRate = 44100): AudioBufferLike {
  return {
    numberOfChannels: channels.length,
    sampleRate,
    length: channels[0]?.length ?? 0,
    getChannelData: (ch: number) => channels[ch],
  };
}

function makeSampleWindow(): GlassWindow {
  const groove = defaultGroove('lofi');
  return withGroove(
    {
      version: 1,
      scale: 'minor',
      root: 62,
      richness: 'ninth',
      ray: { periodSec: periodFor(groove), angle: 0 },
      groove,
      panes: [
        {
          id: 'p1',
          colorId: 'c0',
          points: [
            { x: 0.1, y: 0.2 },
            { x: 0.4, y: 0.2 },
            { x: 0.4, y: 0.7 },
            { x: 0.1, y: 0.7 },
          ],
        },
      ],
    },
    groove,
  );
}

describe('wav encoder and loop bounce', () => {
  it('writes valid 44-byte RIFF/WAVE/fmt/data headers and byte sizes for mono and stereo', () => {
    const mono = encodeWav(makeFakeBuffer([new Float32Array([0, 0.5, -0.5])], 48000));
    expect(mono.byteLength).toBe(44 + 3 * 2);
    expect(readAscii4CC(mono, 0)).toBe('RIFF');
    expect(readAscii4CC(mono, 8)).toBe('WAVE');
    expect(readAscii4CC(mono, 12)).toBe('fmt ');
    expect(readAscii4CC(mono, 36)).toBe('data');

    const monoView = new DataView(mono.buffer);
    expect(monoView.getUint32(4, true)).toBe(36 + 6);
    expect(monoView.getUint32(16, true)).toBe(16); // PCM fmt size
    expect(monoView.getUint16(20, true)).toBe(1); // PCM format
    expect(monoView.getUint16(22, true)).toBe(1); // mono
    expect(monoView.getUint32(24, true)).toBe(48000);
    expect(monoView.getUint32(28, true)).toBe(48000 * 2);
    expect(monoView.getUint16(32, true)).toBe(2); // blockAlign
    expect(monoView.getUint16(34, true)).toBe(16); // bitsPerSample
    expect(monoView.getUint32(40, true)).toBe(6);

    const stereo = encodeWav(
      makeFakeBuffer([new Float32Array([0.1, 0.2]), new Float32Array([-0.1, -0.2])], 44100),
    );
    expect(stereo.byteLength).toBe(44 + 2 * 2 * 2);
    const stereoView = new DataView(stereo.buffer);
    expect(stereoView.getUint32(4, true)).toBe(36 + 8);
    expect(stereoView.getUint16(22, true)).toBe(2);
    expect(stereoView.getUint32(24, true)).toBe(44100);
    expect(stereoView.getUint32(28, true)).toBe(44100 * 4);
    expect(stereoView.getUint16(32, true)).toBe(4);
    expect(stereoView.getUint16(34, true)).toBe(16);
    expect(stereoView.getUint32(40, true)).toBe(8);
  });

  it('interleaves stereo frames accurately and clips values outside [-1, 1] and non-finite inputs', () => {
    const left = new Float32Array([1.5, -1.5, 0.5, Number.NaN]);
    const right = new Float32Array([-1.0, 1.0, -0.5, 0]);
    const bytes = encodeWav(makeFakeBuffer([left, right], 44100));
    const view = new DataView(bytes.buffer);

    // Frame 0: L=+1.5 -> 32767, R=-1.0 -> -32768
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
    // Frame 1: L=-1.5 -> -32768, R=+1.0 -> 32767
    expect(view.getInt16(48, true)).toBe(-32768);
    expect(view.getInt16(50, true)).toBe(32767);
    // Frame 2: TPDF-free deterministic simple rounding
    expect(view.getInt16(52, true)).toBe(Math.round(0.5 * 32767));
    expect(view.getInt16(54, true)).toBe(Math.round(-0.5 * 32768));
    // Frame 3: NaN -> 0, 0 -> 0
    expect(view.getInt16(56, true)).toBe(0);
    expect(view.getInt16(58, true)).toBe(0);
  });

  it('encodes silence buffers as exact zero PCM payloads and is deterministic', () => {
    const silence = makeFakeBuffer([new Float32Array(64), new Float32Array(64)], 44100);
    const a = encodeWav(silence);
    const b = encodeWav(silence);
    expect(a).toEqual(b);
    expect(a.byteLength).toBe(44 + 64 * 4);
    for (let i = 44; i < a.byteLength; i++) {
      expect(a[i]).toBe(0);
    }
  });

  it('throws WavExportError(INVALID_BUFFER) on malformed buffer metadata', () => {
    expect(() => encodeWav(makeFakeBuffer([], 44100))).toThrow(WavExportError);
    expect(() =>
      encodeWav({
        numberOfChannels: 2,
        sampleRate: 0,
        length: 10,
        getChannelData: () => new Float32Array(10),
      }),
    ).toThrowError(WavExportError);
  });

  it('slices the second cycle cleanly via sliceAudioBuffer', () => {
    const ch0 = new Float32Array([1, 2, 3, 4, 5, 6]);
    const ch1 = new Float32Array([-1, -2, -3, -4, -5, -6]);
    const sliced = sliceAudioBuffer(makeFakeBuffer([ch0, ch1], 44100), 3, 6);
    expect(sliced.length).toBe(3);
    expect(Array.from(sliced.getChannelData(0))).toEqual([4, 5, 6]);
    expect(Array.from(sliced.getChannelData(1))).toEqual([-4, -5, -6]);
  });

  it('guards missing OfflineAudioContext with WavExportError(UNSUPPORTED)', async () => {
    expect(isWavBounceSupported()).toBe(false);
    await expect(bounceLoopWav(makeSampleWindow())).rejects.toMatchObject({
      name: 'WavExportError',
      code: 'UNSUPPORTED',
    });
  });
});
