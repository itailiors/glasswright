import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { deleted, emptyGallery, saved } from '../content';
import { renderStillPng } from '../render';
import type { GlassWindow, SavedWindow } from '../types';
import { defaultTitleForWindow, windowChordNames } from './chords';
import './gallery.css';
import { GALLERY_MAX_ITEMS, type GalleryStore, createGalleryStore } from './store';
import { GALLERY_STRINGS } from './strings';

export type GalleryModalProps = {
  open: boolean;
  onClose: () => void;
  onOpenWindow: (w: SavedWindow) => void;
  store?: GalleryStore;
  currentWindow: GlassWindow;
  currentCommissionDate: string | null;
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

function formatSavedDate(iso: string, commissionDate: string | null): string {
  if (commissionDate) {
    return GALLERY_STRINGS.commissionBadge(commissionDate);
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return GALLERY_STRINGS.freePlayLabel;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function WindowThumbnail({ win, title }: { win: GlassWindow; title: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const target = canvasRef.current;
    if (!target) return;
    const dpr = typeof window !== 'undefined' ? Math.min(2, Math.max(1, window.devicePixelRatio || 1)) : 1;
    const renderSize = Math.round(180 * dpr);
    target.width = renderSize;
    target.height = renderSize;

    const rendered = renderStillPng(win, renderSize);
    if (!rendered) return;
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, renderSize, renderSize);
    ctx.drawImage(rendered as CanvasImageSource, 0, 0, renderSize, renderSize);
  }, [win]);

  return (
    <canvas
      ref={canvasRef}
      className="gw-gal-thumb-canvas"
      aria-label={`${title} preview`}
    />
  );
}

export function GalleryModal(props: GalleryModalProps) {
  const { open, onClose, onOpenWindow, store: injectedStore, currentWindow, currentCommissionDate } =
    props;

  const fallbackStoreRef = useRef<GalleryStore | null>(null);
  if (!injectedStore && !fallbackStoreRef.current) {
    fallbackStoreRef.current = createGalleryStore();
  }
  const store = injectedStore ?? fallbackStoreRef.current!;

  const headingId = useId();
  const inputId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [items, setItems] = useState<SavedWindow[]>(() => (open ? store.list() : []));
  const [titleDraft, setTitleDraft] = useState<string>(() => defaultTitleForWindow(currentWindow));
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; warn: boolean } | null>(null);

  const suggestedTitle = useMemo(() => defaultTitleForWindow(currentWindow), [currentWindow]);

  useEffect(() => {
    if (!open) return;
    setItems(store.list());
    setTitleDraft(suggestedTitle);
    setConfirmDeleteId(null);
    setNotice(null);
  }, [open, store, suggestedTitle]);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
      } else if (dialogRef.current) {
        dialogRef.current.focus();
      }
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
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
  }, [open, onClose]);

  if (!open) return null;

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = store.save(currentWindow, titleDraft, currentCommissionDate);
      setItems(res.items);
      setConfirmDeleteId(null);
      if (res.quotaExceeded && !res.persisted) {
        setNotice({ text: GALLERY_STRINGS.quotaFailedNotice, warn: true });
      } else if (res.quotaExceeded) {
        setNotice({ text: GALLERY_STRINGS.quotaNotice, warn: true });
      } else if (res.droppedOldest) {
        setNotice({ text: GALLERY_STRINGS.droppedOldestNotice(res.droppedCount), warn: false });
      } else {
        setNotice({ text: saved, warn: false });
      }
    } catch {
      setNotice({ text: GALLERY_STRINGS.quotaFailedNotice, warn: true });
    }
  };

  const handleDuplicate = (id: string) => {
    const res = store.duplicate(id);
    if (!res) return;
    setItems(res.items);
    setConfirmDeleteId(null);
    if (res.quotaExceeded && !res.persisted) {
      setNotice({ text: GALLERY_STRINGS.quotaFailedNotice, warn: true });
    } else if (res.quotaExceeded) {
      setNotice({ text: GALLERY_STRINGS.quotaNotice, warn: true });
    } else if (res.droppedOldest) {
      setNotice({ text: GALLERY_STRINGS.droppedOldestNotice(res.droppedCount), warn: false });
    } else {
      setNotice({ text: GALLERY_STRINGS.duplicatedNotice, warn: false });
    }
  };

  const handleConfirmDelete = (id: string) => {
    const res = store.remove(id);
    setItems(res.items);
    setConfirmDeleteId(null);
    if (res.removed) {
      setNotice({ text: deleted, warn: false });
    }
  };

  const atCap = items.length >= GALLERY_MAX_ITEMS;

  return (
    <div
      className="gw-gal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="gw-gal-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
      >
        <div className="gw-gal-handle" aria-hidden="true" />
        <div className="gw-gal-header">
          <h2 id={headingId} className="gw-gal-title">
            {GALLERY_STRINGS.galleryTitle}
            <span className="gw-gal-count">
              {items.length}/{GALLERY_MAX_ITEMS}
            </span>
          </h2>
          <button
            type="button"
            className="gw-gal-close"
            onClick={onClose}
            aria-label={GALLERY_STRINGS.close}
          >
            ✕
          </button>
        </div>

        <form className="gw-gal-savebar" onSubmit={handleSave}>
          <label htmlFor={inputId} className="gw-sr-only">
            {GALLERY_STRINGS.saveTitleLabel}
          </label>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            className="gw-gal-input"
            value={titleDraft}
            maxLength={80}
            onChange={(e) => setTitleDraft(e.target.value)}
            placeholder={GALLERY_STRINGS.saveTitlePlaceholder}
          />
          <button type="submit" className="gw-gal-btn is-primary">
            {GALLERY_STRINGS.saveCurrentBtn}
          </button>
        </form>

        {atCap && !notice && (
          <div className="gw-gal-notice is-muted" role="status">
            {GALLERY_STRINGS.capNotice(GALLERY_MAX_ITEMS)}
          </div>
        )}

        {notice && (
          <div
            className={`gw-gal-notice${notice.warn ? ' is-warn' : ''}`}
            role="status"
            aria-live="polite"
          >
            {notice.text}
          </div>
        )}

        <div className="gw-gal-body">
          {items.length === 0 ? (
            <div className="gw-gal-empty">
              <span className="gw-gal-empty-glyph" aria-hidden="true">
                ✦
              </span>
              <p>{emptyGallery}</p>
            </div>
          ) : (
            <div className="gw-gal-grid">
              {items.map((item) => {
                const chordLine = windowChordNames(item.window).join(' – ');
                const confirming = confirmDeleteId === item.id;
                return (
                  <article key={item.id} className="gw-gal-card">
                    <button
                      type="button"
                      className="gw-gal-thumb-btn"
                      onClick={() => {
                        onOpenWindow(item);
                        onClose();
                      }}
                      aria-label={`${GALLERY_STRINGS.openAction} ${item.title}`}
                    >
                      <WindowThumbnail win={item.window} title={item.title} />
                    </button>
                    <div className="gw-gal-card-body">
                      <h3 className="gw-gal-card-title" title={item.title}>
                        {item.title}
                      </h3>
                      <div className="gw-gal-card-meta">
                        <span>{formatSavedDate(item.savedAt, item.commissionDate)}</span>
                        <span>{GALLERY_STRINGS.paneCount(item.window.panes.length)}</span>
                      </div>
                      <div className="gw-gal-card-chords" title={chordLine}>
                        {chordLine || GALLERY_STRINGS.noChordsLabel}
                      </div>

                      <div className="gw-gal-card-actions">
                        {confirming ? (
                          <div className="gw-gal-confirm-row">
                            <span className="gw-gal-confirm-label">
                              {GALLERY_STRINGS.confirmDeletePrompt}
                            </span>
                            <button
                              type="button"
                              className="gw-gal-mini-btn is-danger"
                              onClick={() => handleConfirmDelete(item.id)}
                            >
                              {GALLERY_STRINGS.confirmDeleteYes}
                            </button>
                            <button
                              type="button"
                              className="gw-gal-mini-btn"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              {GALLERY_STRINGS.confirmDeleteNo}
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="gw-gal-mini-btn is-open"
                              onClick={() => {
                                onOpenWindow(item);
                                onClose();
                              }}
                            >
                              {GALLERY_STRINGS.openAction}
                            </button>
                            <button
                              type="button"
                              className="gw-gal-mini-btn"
                              onClick={() => handleDuplicate(item.id)}
                              aria-label={`${GALLERY_STRINGS.duplicateAction} ${item.title}`}
                              title={GALLERY_STRINGS.duplicateAction}
                            >
                              ⧉
                            </button>
                            <button
                              type="button"
                              className="gw-gal-mini-btn"
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label={`${GALLERY_STRINGS.deleteAction} ${item.title}`}
                              title={GALLERY_STRINGS.deleteAction}
                            >
                              ✕
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
