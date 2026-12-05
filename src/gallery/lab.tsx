import { StrictMode, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { THEMES, shareCaption } from '../content';
import { defaultGroove, periodFor } from '../groove';
import { renderStillPng } from '../render';
import '../styles.css';
import type { GlassWindow, SavedWindow } from '../types';
import { ExportSheet, GalleryModal, createGalleryStore, defaultTitleForWindow } from './index';

const SAMPLE_WINDOW: GlassWindow = {
  version: 1,
  scale: 'major',
  root: 60,
  richness: 'seventh',
  ray: { periodSec: periodFor(defaultGroove()), angle: 0 },
  groove: defaultGroove(),
  panes: [
    {
      id: 'p1',
      colorId: 'c0',
      points: [
        { x: 0.08, y: 0.18 },
        { x: 0.3, y: 0.14 },
        { x: 0.34, y: 0.62 },
        { x: 0.1, y: 0.72 },
      ],
    },
    {
      id: 'p2',
      colorId: 'c4',
      points: [
        { x: 0.34, y: 0.2 },
        { x: 0.56, y: 0.16 },
        { x: 0.58, y: 0.52 },
        { x: 0.36, y: 0.48 },
      ],
    },
    {
      id: 'p3',
      colorId: 'c5',
      points: [
        { x: 0.56, y: 0.34 },
        { x: 0.78, y: 0.28 },
        { x: 0.74, y: 0.78 },
        { x: 0.52, y: 0.7 },
      ],
    },
    {
      id: 'p4',
      colorId: 'c1',
      points: [
        { x: 0.72, y: 0.16 },
        { x: 0.92, y: 0.22 },
        { x: 0.88, y: 0.56 },
        { x: 0.7, y: 0.46 },
      ],
    },
  ],
};

function GalleryLabApp() {
  const store = useMemo(() => createGalleryStore(), []);
  const [win, setWin] = useState<GlassWindow>(SAMPLE_WINDOW);
  const [title, setTitle] = useState<string>(THEMES[0].title);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  const dateStr = '2026-12-05';
  const caption = useMemo(
    () => shareCaption(THEMES[0], 0, win.panes.length, dateStr),
    [win.panes.length],
  );

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas) return;
    canvas.width = 420;
    canvas.height = 420;
    const rendered = renderStillPng(win, 420);
    if (!rendered) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 420, 420);
    ctx.drawImage(rendered as CanvasImageSource, 0, 0, 420, 420);
  }, [win]);

  const handleOpenSaved = (savedWin: SavedWindow) => {
    setWin(savedWin.window);
    setTitle(savedWin.title || defaultTitleForWindow(savedWin.window));
  };

  return (
    <main className="gw-lab-page">
      <div className="gw-lab-card">
        <h1 className="gw-gal-title">Glasswright · Gallery &amp; Export Lab</h1>
        <div className="gw-lab-preview">
          <canvas ref={previewRef} className="gw-gal-thumb-canvas" />
        </div>
        <div className="gw-lab-actions">
          <button
            type="button"
            className="gw-gal-btn is-primary"
            onClick={() => setGalleryOpen(true)}
          >
            Open Gallery
          </button>
          <button
            type="button"
            className="gw-gal-btn"
            onClick={() => setExportOpen(true)}
          >
            Open Export Sheet
          </button>
        </div>
      </div>

      <GalleryModal
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        onOpenWindow={handleOpenSaved}
        store={store}
        currentWindow={win}
        currentCommissionDate={dateStr}
      />

      <ExportSheet
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        win={win}
        title={title}
        dateLabel={`DAILY COMMISSION · ${dateStr}`}
        caption={caption}
      />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GalleryLabApp />
  </StrictMode>,
);
