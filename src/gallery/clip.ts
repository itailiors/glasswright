import { createAudioEngine } from '../audio';
import { computeAll } from '../band';
import { wrapPhase } from '../engine';
import { periodFor } from '../groove';
import type { GlassWindow, NoteEvent } from '../types';
import { drawCardFrame, litAtFromNotes } from './card';

/**
 * Filters a `NoteEvent` list down to chord-layer events (`layer === 'chords'` or missing)
 * so pane lighting visuals never fire on drum, bass, or arp events.
 */
export function chordLayerNotes(events: readonly NoteEvent[]): NoteEvent[] {
  return events.filter((ev) => ev.layer === undefined || ev.layer === 'chords');
}

export type ClipExt = 'mp4' | 'webm';

export type MimeSelection = {
  mime: string;
  ext: ClipExt;
};

export type ClipTiming = {
  periodSec: number;
  preRollCycles: 1;
  recordCycles: 1 | 2;
  preRollSec: number;
  recordSec: number;
  totalSec: number;
};

export type ClipDimensions = {
  width: 1080 | 720;
  height: 1920 | 1280;
  downgraded: boolean;
};

export type ClipErrorCode = 'UNSUPPORTED' | 'ABORTED' | 'AUDIO_ERROR' | 'RECORDER_ERROR';

export class ClipExportError extends Error {
  readonly code: ClipErrorCode;

  constructor(code: ClipErrorCode, message: string) {
    super(message);
    this.name = 'ClipExportError';
    this.code = code;
  }
}

export const CLIP_BENCHMARK_THRESHOLD_MS = 24;
export const CLIP_FPS = 30;

export const CLIP_MIME_CANDIDATES: ReadonlyArray<MimeSelection> = [
  { mime: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
  { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
  { mime: 'video/webm', ext: 'webm' },
];

/**
 * Selects the best supported MediaRecorder MIME type in priority order:
 * `video/mp4;codecs=avc1` -> `video/webm;codecs=vp9,opus` -> `vp8,opus` -> `video/webm`.
 */
export function pickMime(isTypeSupported: (mime: string) => boolean): MimeSelection | null {
  if (typeof isTypeSupported !== 'function') return null;
  for (let i = 0; i < CLIP_MIME_CANDIDATES.length; i++) {
    const candidate = CLIP_MIME_CANDIDATES[i];
    try {
      if (isTypeSupported(candidate.mime)) {
        return candidate;
      }
    } catch {
      // Ignore probe failure and continue down the priority list
    }
  }
  return null;
}

/**
 * Computes pre-roll and loop recording durations from `periodSec`:
 * 1 silent pre-roll cycle to seed reverb tails, then 2 recorded cycles (1 if `periodSec >= 6`).
 */
export function computeClipTiming(periodSec: number): ClipTiming {
  const safePeriod = Number.isFinite(periodSec) && periodSec > 0 ? periodSec : 4;
  const recordCycles: 1 | 2 = safePeriod >= 6 ? 1 : 2;
  const preRollSec = safePeriod;
  const recordSec = recordCycles * safePeriod;
  return {
    periodSec: safePeriod,
    preRollCycles: 1,
    recordCycles,
    preRollSec,
    recordSec,
    totalSec: preRollSec + recordSec,
  };
}

/**
 * Computes normalized progress `[0, 1]` across pre-roll and recording phases.
 */
export function computeClipProgress(
  elapsedSec: number,
  timing: ClipTiming,
): { phase: 'preroll' | 'recording' | 'done'; overallProgress: number; recordProgress: number } {
  const t = Number.isFinite(elapsedSec) ? Math.max(0, elapsedSec) : 0;
  const overallProgress = timing.totalSec > 0 ? Math.min(1, t / timing.totalSec) : 1;

  if (t < timing.preRollSec) {
    return {
      phase: 'preroll',
      overallProgress,
      recordProgress: 0,
    };
  }

  const recorded = Math.max(0, t - timing.preRollSec);
  const recordProgress = timing.recordSec > 0 ? Math.min(1, recorded / timing.recordSec) : 1;
  return {
    phase: t >= timing.totalSec ? 'done' : 'recording',
    overallProgress,
    recordProgress,
  };
}

/**
 * Selects 1080x1920 or falls back to 720x1280 when the 3-frame render benchmark exceeds 24 ms.
 */
export function chooseClipDimensions(avgFrameMs: number): ClipDimensions {
  if (Number.isFinite(avgFrameMs) && avgFrameMs > CLIP_BENCHMARK_THRESHOLD_MS) {
    return { width: 720, height: 1280, downgraded: true };
  }
  return { width: 1080, height: 1920, downgraded: false };
}

/**
 * Checks whether the current browser environment supports canvas + MediaRecorder clip capture.
 */
export function isClipRecordingSupported(): boolean {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return false;
  }
  if (typeof MediaRecorder === 'undefined' || typeof MediaStream === 'undefined') {
    return false;
  }
  if (
    typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  ) {
    return false;
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return false;
  }
  return pickMime((mime) => MediaRecorder.isTypeSupported(mime)) !== null;
}

export type RecordLoopClipOptions = {
  onProgress: (p: number) => void;
  signal?: AbortSignal;
  title?: string;
  dateLabel?: string;
  caption?: string;
  showTitleAndDate?: boolean;
  reducedMotion?: boolean;
};

export type RecordedClip = {
  blob: Blob;
  mime: string;
  ext: ClipExt;
};

type CanvasWithCaptureStream = HTMLCanvasElement & {
  captureStream(frameRate?: number): MediaStream;
};

/**
 * Records a seamless 9:16 video + audio loop clip of `win` using its own `AudioEngine`
 * instance, `canvas.captureStream(30)` + `audio.mediaStream()`, and `MediaRecorder`.
 * Must be triggered from a user gesture so Web Audio can unlock.
 */
export async function recordLoopClip(
  win: GlassWindow,
  opts: RecordLoopClipOptions,
): Promise<RecordedClip> {
  if (opts.signal?.aborted) {
    throw new ClipExportError('ABORTED', 'Loop clip recording was cancelled.');
  }

  if (!isClipRecordingSupported()) {
    throw new ClipExportError(
      'UNSUPPORTED',
      'MediaRecorder or canvas.captureStream is unavailable in this browser.',
    );
  }

  const selection = pickMime((mime) => MediaRecorder.isTypeSupported(mime));
  if (!selection) {
    throw new ClipExportError('UNSUPPORTED', 'No supported video MIME type found.');
  }

  // Capture-only engine: no speaker output (the Editor may be playing) and `stop` also closes the context.
  const audioEngine = createAudioEngine({ computeNotes: computeAll, silentOutput: true });
  const audio = { ...audioEngine, stop: () => audioEngine.dispose() };
  try {
    await audio.unlock();
  } catch (err) {
    audio.stop();
    throw new ClipExportError(
      'AUDIO_ERROR',
      err instanceof Error ? err.message : 'Unable to unlock audio context.',
    );
  }

  if (opts.signal?.aborted) {
    audio.stop();
    throw new ClipExportError('ABORTED', 'Loop clip recording was cancelled.');
  }

  const canvas = document.createElement('canvas') as CanvasWithCaptureStream;
  canvas.width = 1080;
  canvas.height = 1920;
  // Keep canvas attached offscreen so browsers reliably pump captureStream frames
  canvas.style.position = 'fixed';
  canvas.style.left = '-99999px';
  canvas.style.top = '0';
  canvas.style.width = '1px';
  canvas.style.height = '1px';
  canvas.style.opacity = '0.01';
  canvas.style.pointerEvents = 'none';
  if (document.body) {
    document.body.appendChild(canvas);
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    audio.stop();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    throw new ClipExportError('UNSUPPORTED', 'Could not create 2D context for clip capture.');
  }

  const chordNotes = chordLayerNotes(computeAll(win));
  const periodSec =
    win?.groove &&
    Number.isFinite(win.groove.bpm) &&
    win.groove.bpm > 0 &&
    (win.groove.bars === 2 || win.groove.bars === 4)
      ? periodFor(win.groove)
      : win.ray.periodSec;
  const timing = computeClipTiming(periodSec);
  const frameTitle = opts.title ?? 'Glasswright';
  const frameDate = opts.dateLabel ?? 'ORIGINAL WINDOW';
  const frameCaption = opts.caption;
  const showTitleAndDate = opts.showTitleAndDate !== false;
  const reducedMotion = Boolean(opts.reducedMotion);

  // 3-frame benchmark at 1080x1920; downgrade to 720x1280 if avg > 24ms
  const nowMs = () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const benchStart = nowMs();
  for (let i = 0; i < 3; i++) {
    const t = (i / 3) * timing.periodSec;
    drawCardFrame(ctx, win, {
      title: frameTitle,
      dateLabel: frameDate,
      caption: frameCaption,
      width: canvas.width,
      height: canvas.height,
      showTitleAndDate,
      hits: litAtFromNotes(chordNotes, timing.periodSec, t),
      rayPos: t / timing.periodSec,
      reducedMotion,
      bandPulse: { kick: 0.5, bass: 0.4, hat: 0.3 },
    });
  }
  const avgFrameMs = (nowMs() - benchStart) / 3;
  const dims = chooseClipDimensions(avgFrameMs);
  if (dims.width !== canvas.width || dims.height !== canvas.height) {
    canvas.width = dims.width;
    canvas.height = dims.height;
  }

  const videoStream = canvas.captureStream(CLIP_FPS);
  const audioStream = audio.mediaStream();
  const combinedStream = new MediaStream();
  const videoTracks = videoStream.getVideoTracks();
  for (let i = 0; i < videoTracks.length; i++) {
    combinedStream.addTrack(videoTracks[i]);
  }
  if (audioStream) {
    const audioTracks = audioStream.getAudioTracks();
    for (let i = 0; i < audioTracks.length; i++) {
      combinedStream.addTrack(audioTracks[i]);
    }
  }

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(combinedStream, {
      mimeType: selection.mime,
      videoBitsPerSecond: dims.downgraded ? 3_500_000 : 6_000_000,
    });
  } catch {
    try {
      recorder = new MediaRecorder(combinedStream, { mimeType: selection.mime });
    } catch (err) {
      audio.stop();
      for (const track of combinedStream.getTracks()) track.stop();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      throw new ClipExportError(
        'RECORDER_ERROR',
        err instanceof Error ? err.message : 'Failed to initialize MediaRecorder.',
      );
    }
  }

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  let rafId: number | null = null;
  let settled = false;
  let recorderStarted = false;
  let recorderStopping = false;

  return new Promise<RecordedClip>((resolve, reject) => {
    const cleanup = () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (opts.signal) {
        opts.signal.removeEventListener('abort', onAbort);
      }
      audio.stop();
      for (const track of videoStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      for (const track of combinedStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
    };

    const fail = (err: ClipExportError) => {
      if (settled) return;
      settled = true;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore
        }
      }
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      fail(new ClipExportError('ABORTED', 'Loop clip recording was cancelled.'));
    };

    if (opts.signal) {
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }

    recorder.onerror = () => {
      fail(new ClipExportError('RECORDER_ERROR', 'MediaRecorder encountered an error.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const mime = recorder.mimeType || selection.mime;
      const ext: ClipExt = mime.includes('mp4') ? 'mp4' : selection.ext;
      const blob = new Blob(chunks, { type: mime });
      if (blob.size === 0) {
        reject(new ClipExportError('RECORDER_ERROR', 'Recorded video was empty.'));
        return;
      }
      opts.onProgress(1);
      resolve({ blob, mime, ext });
    };

    audio.start(win);
    let lastPhase = wrapPhase(audio.phase(), timing.periodSec);
    let elapsedSec = 0;
    const wallStartMs = nowMs();

    const drawCurrentFrame = (phaseSec: number) => {
      const p = wrapPhase(phaseSec, timing.periodSec);
      drawCardFrame(ctx, win, {
        title: frameTitle,
        dateLabel: frameDate,
        caption: frameCaption,
        width: canvas.width,
        height: canvas.height,
        showTitleAndDate,
        hits: litAtFromNotes(chordNotes, timing.periodSec, p),
        rayPos: p / timing.periodSec,
        reducedMotion,
        bandPulse: audio.bandPulse(),
      });
    };

    drawCurrentFrame(lastPhase);
    opts.onProgress(0);

    const step = () => {
      if (settled) return;
      if (opts.signal?.aborted) {
        onAbort();
        return;
      }

      const currentPhase = wrapPhase(audio.phase(), timing.periodSec);
      let delta = currentPhase - lastPhase;
      if (delta < -timing.periodSec * 0.5) {
        delta += timing.periodSec;
      } else if (delta < 0) {
        delta = 0;
      }
      lastPhase = currentPhase;
      elapsedSec += delta;

      const wallElapsedSec = (nowMs() - wallStartMs) / 1000;
      if (delta === 0 && wallElapsedSec > elapsedSec + 0.05) {
        elapsedSec = wallElapsedSec;
      }

      drawCurrentFrame(currentPhase);

      const prog = computeClipProgress(elapsedSec, timing);
      opts.onProgress(prog.overallProgress);

      if (!recorderStarted && elapsedSec >= timing.preRollSec) {
        recorderStarted = true;
        try {
          recorder.start(250);
        } catch (err) {
          fail(
            new ClipExportError(
              'RECORDER_ERROR',
              err instanceof Error ? err.message : 'Unable to start MediaRecorder.',
            ),
          );
          return;
        }
      }

      if (recorderStarted && !recorderStopping && elapsedSec >= timing.totalSec) {
        recorderStopping = true;
        try {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        } catch (err) {
          fail(
            new ClipExportError(
              'RECORDER_ERROR',
              err instanceof Error ? err.message : 'Unable to stop MediaRecorder.',
            ),
          );
        }
        return;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  });
}
