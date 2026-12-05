import { describe, expect, it } from 'vitest';
import { computeAll } from '../../src/band';
import { computeNotes, litAt } from '../../src/engine';
import { litAtFromNotes } from '../../src/gallery/card';
import { defaultGroove, periodFor, withGroove } from '../../src/groove';
import {
  ClipExportError,
  chordLayerNotes,
  chooseClipDimensions,
  computeClipProgress,
  computeClipTiming,
  pickMime,
  recordLoopClip,
} from '../../src/gallery/clip';
import type { GlassWindow } from '../../src/types';

function makeWindow(periodSec = 4): GlassWindow {
  return withGroove({
    version: 1,
    scale: 'dorian',
    root: 62,
    richness: 'seventh',
    ray: { periodSec, angle: 0.3 },
    groove: defaultGroove(),
    panes: [
      {
        id: 'p1',
        colorId: 'c0',
        points: [
          { x: 0.15, y: 0.2 },
          { x: 0.45, y: 0.2 },
          { x: 0.45, y: 0.6 },
          { x: 0.15, y: 0.6 },
        ],
      },
      {
        id: 'p2',
        colorId: 'c4',
        points: [
          { x: 0.55, y: 0.3 },
          { x: 0.85, y: 0.3 },
          { x: 0.85, y: 0.7 },
          { x: 0.55, y: 0.7 },
        ],
      },
    ],
  }, defaultGroove());
}

describe('clip export pure logic', () => {
  it('picks MIME in priority order: mp4/avc1 -> webm/vp9,opus -> webm/vp8,opus -> webm', () => {
    expect(pickMime(() => true)).toEqual({
      mime: 'video/mp4;codecs=avc1,mp4a.40.2',
      ext: 'mp4',
    });

    expect(
      pickMime((m) => m === 'video/webm;codecs=vp9,opus' || m === 'video/webm'),
    ).toEqual({
      mime: 'video/webm;codecs=vp9,opus',
      ext: 'webm',
    });

    expect(
      pickMime((m) => m === 'video/webm;codecs=vp8,opus' || m === 'video/webm'),
    ).toEqual({
      mime: 'video/webm;codecs=vp8,opus',
      ext: 'webm',
    });

    expect(pickMime((m) => m === 'video/webm')).toEqual({
      mime: 'video/webm',
      ext: 'webm',
    });

    expect(pickMime(() => false)).toBeNull();
    expect(
      pickMime((m) => {
        if (m.includes('mp4')) throw new Error('bad probe');
        return m === 'video/webm';
      }),
    ).toEqual({ mime: 'video/webm', ext: 'webm' });
  });

  it('computes 1 pre-roll cycle and 2 recorded cycles when periodSec < 6, or 1 cycle when >= 6', () => {
    const short = computeClipTiming(4);
    expect(short.preRollCycles).toBe(1);
    expect(short.recordCycles).toBe(2);
    expect(short.preRollSec).toBe(4);
    expect(short.recordSec).toBe(8);
    expect(short.totalSec).toBe(12);

    const threshold = computeClipTiming(6);
    expect(threshold.preRollCycles).toBe(1);
    expect(threshold.recordCycles).toBe(1);
    expect(threshold.preRollSec).toBe(6);
    expect(threshold.recordSec).toBe(6);
    expect(threshold.totalSec).toBe(12);

    const long = computeClipTiming(8);
    expect(long.recordCycles).toBe(1);
    expect(long.totalSec).toBe(16);

    const invalid = computeClipTiming(0);
    expect(invalid.periodSec).toBe(4);
    expect(invalid.totalSec).toBe(12);
  });

  it('computes progress across pre-roll, recording, and completion', () => {
    const timing = computeClipTiming(4); // 4s preroll, 8s record, 12s total
    expect(computeClipProgress(-1, timing)).toEqual({
      phase: 'preroll',
      overallProgress: 0,
      recordProgress: 0,
    });
    expect(computeClipProgress(2, timing)).toEqual({
      phase: 'preroll',
      overallProgress: 2 / 12,
      recordProgress: 0,
    });
    expect(computeClipProgress(8, timing)).toEqual({
      phase: 'recording',
      overallProgress: 8 / 12,
      recordProgress: 0.5,
    });
    expect(computeClipProgress(15, timing)).toEqual({
      phase: 'done',
      overallProgress: 1,
      recordProgress: 1,
    });
  });

  it('downgrades clip dimensions to 720x1280 when 3-frame benchmark averages > 24ms', () => {
    expect(chooseClipDimensions(12)).toEqual({
      width: 1080,
      height: 1920,
      downgraded: false,
    });
    expect(chooseClipDimensions(24)).toEqual({
      width: 1080,
      height: 1920,
      downgraded: false,
    });
    expect(chooseClipDimensions(24.1)).toEqual({
      width: 720,
      height: 1280,
      downgraded: true,
    });
  });

  it('matches engine litAt exactly using precomputed notes and ignores non-chord band layers', () => {
    const win = makeWindow(4);
    const notes = computeNotes(win);
    const allNotes = computeAll(win);
    expect(allNotes.some((n) => n.layer !== 'chords')).toBe(true);
    expect(chordLayerNotes(allNotes).every((n) => (n.layer ?? 'chords') === 'chords')).toBe(true);

    const periodSec = periodFor(win.groove);
    for (const f of [0, 0.02, 0.08, 0.15, 0.25, 0.4, 0.6, 0.8, 0.95]) {
      const t = f * periodSec;
      expect(litAtFromNotes(notes, periodSec, t)).toEqual(litAt(win, t));
      expect(litAtFromNotes(allNotes, periodSec, t)).toEqual(litAt(win, t));
    }
  });

  it('selects 1 recorded loop for 4-bar 82 BPM Lo-fi (~11.7s) and 2 loops for 2-bar 140 BPM Trap (~3.4s)', () => {
    const lofiPeriod = periodFor(defaultGroove('lofi'));
    expect(lofiPeriod).toBeGreaterThan(6);
    const lofiTiming = computeClipTiming(lofiPeriod);
    expect(lofiTiming.preRollCycles).toBe(1);
    expect(lofiTiming.recordCycles).toBe(1);

    const trapPeriod = periodFor({ ...defaultGroove('trap'), bars: 2 });
    expect(trapPeriod).toBeLessThan(6);
    const trapTiming = computeClipTiming(trapPeriod);
    expect(trapTiming.preRollCycles).toBe(1);
    expect(trapTiming.recordCycles).toBe(2);
  });

  it('rejects with typed ClipExportError(UNSUPPORTED) in headless Node without MediaRecorder', async () => {
    const win = makeWindow(4);
    await expect(
      recordLoopClip(win, { onProgress: () => undefined }),
    ).rejects.toMatchObject({
      name: 'ClipExportError',
      code: 'UNSUPPORTED',
    });

    const controller = new AbortController();
    controller.abort();
    await expect(
      recordLoopClip(win, { onProgress: () => undefined, signal: controller.signal }),
    ).rejects.toBeInstanceOf(ClipExportError);
  });
});
