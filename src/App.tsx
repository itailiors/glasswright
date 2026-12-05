import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { THEMES, shareCaption } from './content';
import { useDaily } from './daily';
import { ExportSheet, GalleryModal, createGalleryStore, defaultTitleForWindow } from './gallery';
import { Editor } from './ui';
import { loadDraft } from './ui/onboarding';
import { createStarterWindow } from './ui/state';
import type { GlassWindow, SavedWindow } from './types';
import './styles.css';

const DAILY_APPLIED_KEY = 'glasswright.dailyApplied.v1';

/** On the first visit of each day, start from that day's commission (its key and limit-fitting starter), not an old draft. */
function dailyStartWindow(date: string, commission: Parameters<typeof createStarterWindow>[0]): GlassWindow | undefined {
  try {
    if (localStorage.getItem(DAILY_APPLIED_KEY) === date) return undefined;
  } catch {
    return undefined;
  }
  return createStarterWindow(commission);
}

export function App() {
  const daily = useDaily();
  const { commission } = daily;

  const winRef = useRef<GlassWindow | null>(null);
  const [current, setCurrent] = useState<GlassWindow | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [loaded, setLoaded] = useState<{ win: GlassWindow; key: number } | null>(() => {
    const start = dailyStartWindow(commission.date, commission);
    return start ? { win: start, key: 0 } : null;
  });
  const [notice, setNotice] = useState<string | null>(null);

  // Mark today as applied after mount (not in the initializer, which StrictMode runs twice).
  // On a new day the previous unsaved draft is quietly kept in the Gallery before the starter replaces it.
  useEffect(() => {
    try {
      if (localStorage.getItem(DAILY_APPLIED_KEY) === commission.date) return;
      const draft = loadDraft();
      if (draft && draft.panes.some((p) => !p.id.startsWith('starter-'))) {
        createGalleryStore().save(draft, defaultTitleForWindow(draft), null);
      }
      localStorage.setItem(DAILY_APPLIED_KEY, commission.date);
    } catch {
      /* storage unavailable: harmless */
    }
  }, [commission.date]);

  const onChange = useCallback((w: GlassWindow) => {
    winRef.current = w;
    setCurrent(w);
  }, []);

  const tryComplete = useCallback(
    (w: GlassWindow | null) => {
      if (!w) return;
      const res = daily.complete(w);
      setNotice(res.ok ? 'Daily commission complete ✦' : (res.reasons[0] ?? null));
      if (!res.ok) window.setTimeout(() => setNotice(null), 4000);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [daily.complete],
  );

  const openExport = useCallback(
    (w: GlassWindow) => {
      winRef.current = w;
      setCurrent(w);
      setExportOpen(true);
    },
    [],
  );

  // The Editor swaps the window in place (no remount), so the music keeps playing.
  const openFromGallery = useCallback((s: SavedWindow) => {
    setLoaded({ win: s.window, key: 0 });
    setGalleryOpen(false);
  }, []);

  const win = current ?? winRef.current;
  const paneCount = win?.panes.length ?? 0;

  const exportInfo = useMemo(() => {
    const theme = THEMES.find((t) => t.id === commission.themeId);
    return {
      title: commission.title,
      dateLabel: `DAILY COMMISSION · ${commission.date}`,
      // Rebuild with the player's real pane count (the commission's own caption uses the day's maximum).
      caption: theme
        ? shareCaption(theme, commission.number - 1, Math.max(1, paneCount), commission.date)
        : commission.shareCaption,
    };
  }, [commission, paneCount]);

  return (
    <>
      <Editor
        initial={loaded?.win}
        commission={commission}
        hint={commission.hint}
        onChange={onChange}
        onRequestGallery={() => setGalleryOpen(true)}
        onRequestExport={openExport}
      />
      {win && (
        <GalleryModal
          open={galleryOpen}
          onClose={() => setGalleryOpen(false)}
          onOpenWindow={openFromGallery}
          currentWindow={win}
          currentCommissionDate={commission.date}
        />
      )}
      {win && (
        <ExportSheet
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          win={win}
          title={exportInfo.title}
          dateLabel={exportInfo.dateLabel}
          caption={exportInfo.caption}
        />
      )}
      {!daily.done && win?.panes.some((p) => !p.id.startsWith('starter-')) && (
        <button
          type="button"
          onClick={() => tryComplete(win)}
          style={{
            position: 'fixed',
            left: 12,
            bottom: 60,
            padding: '3px 10px',
            borderRadius: 999,
            background: 'rgba(23,21,32,0.92)',
            border: '1px solid #e6b966',
            color: '#e6b966',
            fontSize: 12,
            zIndex: 5,
            cursor: 'pointer',
          }}
        >
          Complete today’s commission
        </button>
      )}
      {(notice || daily.done) && (
        <div
          role="status"
          style={{
            position: 'fixed',
            left: 12,
            bottom: 12,
            padding: '6px 12px',
            borderRadius: 999,
            background: 'rgba(23,21,32,0.92)',
            border: '1px solid #2a2638',
            color: '#e6b966',
            fontSize: 12,
            zIndex: 5,
            pointerEvents: 'none',
          }}
        >
          {notice ?? 'Daily done'} · streak {daily.streak}
        </div>
      )}
    </>
  );
}
