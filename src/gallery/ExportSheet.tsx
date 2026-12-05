import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { GlassWindow } from '../types';
import { canvasToPngBlob, renderCard } from './card';
import { slugifyFilename, windowChordNames } from './chords';
import { ClipExportError, isClipRecordingSupported, recordLoopClip } from './clip';
import './gallery.css';
import { downloadBlob, midiBlobForWindow } from './midi';
import { GALLERY_STRINGS } from './strings';
import { WavExportError, bounceLoopWav, isWavBounceSupported } from './wav';

export type ExportSheetProps = {
  open: boolean;
  onClose: () => void;
  win: GlassWindow;
  title: string;
  dateLabel: string;
  caption: string;
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

function canWebShareFiles(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  if (typeof File === 'undefined') return false;
  try {
    const probe = new File([new Uint8Array([0])], 'glasswright.png', { type: 'image/png' });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

export function ExportSheet(props: ExportSheetProps) {
  const { open, onClose, win, title, dateLabel, caption } = props;

  const headingId = useId();
  const captionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const captionInputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const [showTitleAndDate, setShowTitleAndDate] = useState(true);
  const [copied, setCopied] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);
  const [wavBusy, setWavBusy] = useState(false);
  const [wavError, setWavError] = useState<string | null>(null);
  const [clipRecording, setClipRecording] = useState(false);
  const [clipProgress, setClipProgress] = useState(0);
  const [clipUnsupported, setClipUnsupported] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const chordLine = useMemo(() => windowChordNames(win).join(' – '), [win]);
  const clipSupported = useMemo(() => (open ? isClipRecordingSupported() : true), [open]);
  const wavSupported = useMemo(() => (open ? isWavBounceSupported() : true), [open]);
  const webShareSupported = useMemo(() => (open ? canWebShareFiles() : false), [open]);
  const fileStem = useMemo(() => slugifyFilename(title), [title]);

  const cancelClipRecording = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      cancelClipRecording();
      setClipRecording(false);
      setClipProgress(0);
      return;
    }
    setCopied(false);
    setWavError(null);
    setStatusMessage(null);
    setClipUnsupported(!isClipRecordingSupported());
  }, [open, cancelClipRecording]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelClipRecording();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, [cancelClipRecording]);

  // Draw live 9:16 preview onto the visible preview canvas
  useEffect(() => {
    if (!open) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const previewW = 540;
    const previewH = 960;
    canvas.width = previewW;
    canvas.height = previewH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rendered = renderCard(win, {
      title,
      dateLabel,
      showTitleAndDate,
      width: previewW,
      height: previewH,
    });
    ctx.clearRect(0, 0, previewW, previewH);
    ctx.drawImage(rendered, 0, 0, previewW, previewH);
  }, [open, win, title, dateLabel, showTitleAndDate]);

  // Focus trap & Escape handling
  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      if (closeBtnRef.current) {
        closeBtnRef.current.focus();
      } else if (dialogRef.current) {
        dialogRef.current.focus();
      }
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelClipRecording();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const focusables = getFocusableElements(dialogRef.current);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (
        document.activeElement === last ||
        !dialogRef.current.contains(document.activeElement)
      ) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      if (prevFocus && typeof prevFocus.focus === 'function') {
        prevFocus.focus();
      }
    };
  }, [open, onClose, cancelClipRecording]);

  if (!open) return null;

  const handleCopyCaption = async () => {
    let ok = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(caption);
        ok = true;
      } catch {
        ok = false;
      }
    }

    if (!ok && captionInputRef.current) {
      try {
        captionInputRef.current.focus();
        captionInputRef.current.select();
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
    }

    if (ok) {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    } else {
      setStatusMessage(GALLERY_STRINGS.copyFailedNotice);
    }
  };

  const handleDownloadMidi = () => {
    const filename = `${fileStem}.mid`;
    const blob = midiBlobForWindow(win, { loops: 2 });
    downloadBlob(filename, blob);
    setStatusMessage(GALLERY_STRINGS.downloadedNotice(filename));
  };

  const handleDownloadWav = async () => {
    if (!wavSupported) {
      setWavError(GALLERY_STRINGS.wavUnsupportedNotice);
      return;
    }
    setWavBusy(true);
    setWavError(null);
    try {
      const blob = await bounceLoopWav(win);
      if (!mountedRef.current) return;
      const filename = `${fileStem}.wav`;
      downloadBlob(filename, blob);
      setStatusMessage(GALLERY_STRINGS.downloadedNotice(filename));
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof WavExportError && err.code === 'UNSUPPORTED') {
        setWavError(GALLERY_STRINGS.wavUnsupportedNotice);
      } else {
        setWavError(
          err instanceof Error && err.message ? err.message : GALLERY_STRINGS.wavFailedNotice,
        );
      }
    } finally {
      if (mountedRef.current) {
        setWavBusy(false);
      }
    }
  };

  const handleSavePng = async () => {
    setPngBusy(true);
    try {
      const cardCanvas = renderCard(win, {
        title,
        dateLabel,
        showTitleAndDate,
        width: 1080,
        height: 1920,
      });
      const blob = await canvasToPngBlob(cardCanvas);
      const filename = `${fileStem}.png`;
      downloadBlob(filename, blob);
      setStatusMessage(GALLERY_STRINGS.downloadedNotice(filename));
    } catch {
      setStatusMessage(GALLERY_STRINGS.clipFailedNotice);
    } finally {
      setPngBusy(false);
    }
  };

  const handleRecordClip = async () => {
    if (!clipSupported || clipUnsupported) {
      setClipUnsupported(true);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setClipRecording(true);
    setClipProgress(0);
    setStatusMessage(GALLERY_STRINGS.clipPreRollHint);

    try {
      const result = await recordLoopClip(win, {
        onProgress: (p) => setClipProgress(p),
        signal: controller.signal,
        title,
        dateLabel,
        showTitleAndDate,
      });
      const filename = `${fileStem}.${result.ext}`;
      downloadBlob(filename, result.blob);
      setStatusMessage(GALLERY_STRINGS.downloadedNotice(filename));
    } catch (err) {
      if (err instanceof ClipExportError && err.code === 'ABORTED') {
        setStatusMessage(GALLERY_STRINGS.clipCancelled);
      } else if (err instanceof ClipExportError && err.code === 'UNSUPPORTED') {
        setClipUnsupported(true);
        setStatusMessage(null);
      } else {
        setStatusMessage(GALLERY_STRINGS.clipFailedNotice);
      }
    } finally {
      abortControllerRef.current = null;
      setClipRecording(false);
    }
  };

  const handleWebShare = async () => {
    if (!webShareSupported) return;
    setPngBusy(true);
    try {
      const cardCanvas = renderCard(win, {
        title,
        dateLabel,
        showTitleAndDate,
        width: 1080,
        height: 1920,
      });
      const blob = await canvasToPngBlob(cardCanvas);
      const file = new File([blob], `${fileStem}.png`, { type: 'image/png' });
      if (!navigator.canShare({ files: [file] })) {
        downloadBlob(`${fileStem}.png`, blob);
        return;
      }
      await navigator.share({
        title: title || 'Glasswright',
        text: caption,
        files: [file],
      });
    } catch {
      // User cancelled share or share failed — leave dialog usable
    } finally {
      setPngBusy(false);
    }
  };

  const pct = Math.min(100, Math.max(0, Math.round(clipProgress * 100)));
  const ringR = 8;
  const ringCirc = 2 * Math.PI * ringR;
  const ringOffset = ringCirc * (1 - Math.min(1, Math.max(0, clipProgress)));

  return (
    <div
      className="gw-gal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          cancelClipRecording();
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="gw-exp-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
      >
        <div className="gw-gal-handle" aria-hidden="true" />
        <div className="gw-gal-header">
          <h2 id={headingId} className="gw-gal-title">
            {GALLERY_STRINGS.exportTitle}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="gw-gal-close"
            onClick={() => {
              cancelClipRecording();
              onClose();
            }}
            aria-label={GALLERY_STRINGS.close}
          >
            ✕
          </button>
        </div>

        <div className="gw-exp-body">
          <div className="gw-exp-preview-wrap">
            <div className="gw-exp-preview-frame">
              <canvas
                ref={previewCanvasRef}
                className="gw-exp-preview-canvas"
                aria-label={GALLERY_STRINGS.exportPreviewLabel}
              />
            </div>
          </div>

          <div className="gw-exp-controls">
            <label className="gw-exp-toggle">
              <span>{GALLERY_STRINGS.showTitleDateToggle}</span>
              <input
                type="checkbox"
                checked={showTitleAndDate}
                onChange={(e) => setShowTitleAndDate(e.target.checked)}
              />
            </label>

            <div className="gw-exp-caption-box">
              <label htmlFor={captionId} className="gw-exp-caption-label">
                {GALLERY_STRINGS.captionLabel}
              </label>
              <div className="gw-exp-caption-row">
                <textarea
                  ref={captionInputRef}
                  id={captionId}
                  className="gw-exp-caption-text"
                  rows={2}
                  readOnly
                  value={caption}
                />
                <button
                  type="button"
                  className="gw-gal-btn"
                  onClick={handleCopyCaption}
                >
                  {copied ? GALLERY_STRINGS.copiedButton : GALLERY_STRINGS.copyButton}
                </button>
              </div>
            </div>

            <div className="gw-exp-audio-row">
              <button
                type="button"
                className="gw-exp-midi-cta"
                onClick={handleDownloadMidi}
              >
                <span className="gw-exp-midi-title">♫ {GALLERY_STRINGS.midiCta}</span>
                <span className="gw-exp-midi-sub">
                  {chordLine ? `${chordLine} · ` : ''}
                  {GALLERY_STRINGS.midiSub}
                </span>
              </button>

              <button
                type="button"
                className="gw-exp-wav-cta"
                disabled={wavBusy || !wavSupported}
                onClick={handleDownloadWav}
              >
                <span className="gw-exp-midi-title">
                  {wavBusy ? (
                    <>
                      <span className="gw-exp-spinner" aria-hidden="true" />
                      {GALLERY_STRINGS.wavRendering}
                    </>
                  ) : (
                    `∿ ${GALLERY_STRINGS.wavCta}`
                  )}
                </span>
                <span className="gw-exp-midi-sub">{GALLERY_STRINGS.wavSub}</span>
              </button>
            </div>

            {(wavError || !wavSupported) && (
              <div className="gw-exp-inline-error" role="alert">
                {wavError ?? GALLERY_STRINGS.wavUnsupportedNotice}
              </div>
            )}

            <div className="gw-exp-action-row">
              <button
                type="button"
                className="gw-gal-btn is-primary"
                disabled={pngBusy}
                onClick={handleSavePng}
              >
                {pngBusy ? GALLERY_STRINGS.pngSaving : GALLERY_STRINGS.pngCta}
              </button>

              {webShareSupported && (
                <button
                  type="button"
                  className="gw-gal-btn"
                  disabled={pngBusy}
                  onClick={handleWebShare}
                >
                  {GALLERY_STRINGS.shareCta}
                </button>
              )}
            </div>

            {clipUnsupported || !clipSupported ? (
              <div className="gw-gal-notice is-muted" role="status">
                {GALLERY_STRINGS.clipUnsupportedNotice}
              </div>
            ) : (
              <div className="gw-exp-clip-row">
                <button
                  type="button"
                  className="gw-gal-btn gw-exp-clip-btn"
                  disabled={clipRecording}
                  onClick={handleRecordClip}
                >
                  {clipRecording ? (
                    <>
                      <svg className="gw-exp-ring" viewBox="0 0 22 22" aria-hidden="true">
                        <circle className="gw-exp-ring-track" cx="11" cy="11" r={ringR} />
                        <circle
                          className="gw-exp-ring-fill"
                          cx="11"
                          cy="11"
                          r={ringR}
                          strokeDasharray={ringCirc}
                          strokeDashoffset={ringOffset}
                        />
                      </svg>
                      <span>{GALLERY_STRINGS.clipRecording(pct)}</span>
                    </>
                  ) : (
                    <span>● {GALLERY_STRINGS.clipCta}</span>
                  )}
                </button>

                {clipRecording && (
                  <button
                    type="button"
                    className="gw-gal-btn is-danger"
                    onClick={cancelClipRecording}
                  >
                    {GALLERY_STRINGS.cancel}
                  </button>
                )}
              </div>
            )}

            {statusMessage && (
              <div className="gw-exp-status" role="status" aria-live="polite">
                {statusMessage}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
