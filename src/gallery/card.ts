import { EPS, computeNotes, litAt, polygonArea, wrapPhase } from '../engine';
import { periodFor } from '../groove';
import { PALETTE, colorById } from '../palette';
import { drawWindow, windowLayout } from '../render';
import type { BandPulse, GlassWindow, NoteEvent, RayHit } from '../types';
import { formatWindowSpec, usedColorsInWindow, windowChordNames } from './chords';

function resolvePeriodSec(win: GlassWindow): number {
  if (
    win?.groove &&
    Number.isFinite(win.groove.bpm) &&
    win.groove.bpm > 0 &&
    (win.groove.bars === 2 || win.groove.bars === 4)
  ) {
    return periodFor(win.groove);
  }
  return win?.ray && Number.isFinite(win.ray.periodSec) && win.ray.periodSec > 0
    ? win.ray.periodSec
    : 4;
}

export const CARD_DEFAULT_WIDTH = 1080;
export const CARD_DEFAULT_HEIGHT = 1920;
export const CARD_SAFE_TOP = 150;
export const CARD_SAFE_BOTTOM = 300;
export const CARD_SIDE_MARGIN = 80;

export type CardLayout = {
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  scale: number;
  safeTop: number;
  safeBottom: number;
  contentTop: number;
  contentBottom: number;
  sideMargin: number;
  contentWidth: number;
  headerLabelY: number;
  headerLabelFontPx: number;
  titleY: number;
  titleFontPx: number;
  heroX: number;
  heroY: number;
  heroSize: number;
  heroRadius: number;
  causticY: number;
  causticRx: number;
  causticRy: number;
  chordsY: number;
  chordsFontPx: number;
  specY: number;
  specFontPx: number;
  dotsY: number;
  dotRadius: number;
  dotGap: number;
  captionY: number;
  captionFontPx: number;
  markY: number;
  markFontPx: number;
};

export type CardFrameOptions = {
  title: string;
  dateLabel: string;
  caption?: string;
  width?: number;
  height?: number;
  showTitleAndDate?: boolean;
  hits?: RayHit[];
  rayPos?: number;
  reducedMotion?: boolean;
  bandPulse?: BandPulse;
};

export type CardRenderOptions = {
  title: string;
  dateLabel: string;
  caption?: string;
  width?: number;
  height?: number;
  showTitleAndDate?: boolean;
  timeSec?: number;
  rayPos?: number;
  hits?: RayHit[];
  reducedMotion?: boolean;
};

/**
 * Computes pure responsive layout coordinates for the 9:16 share card,
 * strictly respecting 150px top and 300px bottom safe zones at 1080x1920.
 */
export function computeCardLayout(
  width = CARD_DEFAULT_WIDTH,
  height = CARD_DEFAULT_HEIGHT,
): CardLayout {
  const w = Number.isFinite(width) && width > 0 ? Math.round(width) : CARD_DEFAULT_WIDTH;
  const h = Number.isFinite(height) && height > 0 ? Math.round(height) : CARD_DEFAULT_HEIGHT;
  const scaleX = w / CARD_DEFAULT_WIDTH;
  const scaleY = h / CARD_DEFAULT_HEIGHT;
  const scale = Math.min(scaleX, scaleY);

  const safeTop = Math.round(CARD_SAFE_TOP * scaleY);
  const safeBottom = Math.round(CARD_SAFE_BOTTOM * scaleY);
  const contentTop = safeTop;
  const contentBottom = h - safeBottom;
  const sideMargin = Math.round(CARD_SIDE_MARGIN * scaleX);
  const contentWidth = Math.max(1, w - sideMargin * 2);

  const headerLabelY = Math.round(206 * scaleY);
  const headerLabelFontPx = Math.max(10, Math.round(24 * scale));
  const titleY = Math.round(280 * scaleY);
  const titleFontPx = Math.max(16, Math.round(52 * scale));

  const heroSize = Math.min(contentWidth, Math.round(920 * scale));
  const heroX = Math.round((w - heroSize) * 0.5);
  const heroY = Math.round(376 * scaleY);
  const heroRadius = Math.max(8, Math.round(heroSize * 0.032));

  const causticY = Math.round(1388 * scaleY);
  const causticRx = Math.round(420 * scaleX);
  const causticRy = Math.round(115 * scaleY);

  const chordsY = Math.round(1366 * scaleY);
  const chordsFontPx = Math.max(12, Math.round(30 * scale));
  const specY = Math.round(1422 * scaleY);
  const specFontPx = Math.max(10, Math.round(22 * scale));
  const dotsY = Math.round(1476 * scaleY);
  const dotRadius = Math.max(4, Math.round(10 * scale));
  const dotGap = Math.max(12, Math.round(28 * scale));
  const captionY = Math.round(1528 * scaleY);
  const captionFontPx = Math.max(10, Math.round(20 * scale));
  const markY = Math.round(1578 * scaleY);
  const markFontPx = Math.max(12, Math.round(26 * scale));

  return {
    width: w,
    height: h,
    scaleX,
    scaleY,
    scale,
    safeTop,
    safeBottom,
    contentTop,
    contentBottom,
    sideMargin,
    contentWidth,
    headerLabelY,
    headerLabelFontPx,
    titleY,
    titleFontPx,
    heroX,
    heroY,
    heroSize,
    heroRadius,
    causticY,
    causticRx,
    causticRy,
    chordsY,
    chordsFontPx,
    specY,
    specFontPx,
    dotsY,
    dotRadius,
    dotGap,
    captionY,
    captionFontPx,
    markY,
    markFontPx,
  };
}

/**
 * Evaluates lit pane intensities at phase `t` using precomputed `notes` (identical math to `litAt`).
 */
export function litAtFromNotes(
  notes: readonly NoteEvent[],
  periodSec: number,
  t: number,
): RayHit[] {
  if (!Number.isFinite(t) || !Number.isFinite(periodSec) || periodSec <= 0 || notes.length === 0) {
    return [];
  }

  const tNorm = wrapPhase(t, periodSec);
  const latestByPane = new Map<string, { dt: number; durationSec: number }>();

  for (let i = 0; i < notes.length; i++) {
    const ev = notes[i];
    if (ev.layer !== undefined && ev.layer !== 'chords') continue;
    const dt = wrapPhase(tNorm - ev.timeSec, periodSec);
    const prev = latestByPane.get(ev.paneId);
    if (
      !prev ||
      dt < prev.dt - EPS ||
      (Math.abs(dt - prev.dt) <= EPS && ev.durationSec > prev.durationSec)
    ) {
      latestByPane.set(ev.paneId, { dt, durationSec: ev.durationSec });
    }
  }

  const hits: RayHit[] = [];
  for (const [paneId, { dt, durationSec }] of latestByPane.entries()) {
    if (dt > durationSec * 1.5) continue;
    const intensity = dt === 0 ? 1 : Math.exp((-3.2 * dt) / durationSec);
    if (intensity > 0.01) {
      hits.push({ paneId, intensity });
    }
  }

  hits.sort((a, b) => (a.paneId < b.paneId ? -1 : a.paneId > b.paneId ? 1 : 0));
  return hits;
}

/**
 * Finds the timestamp `t` in `[0, periodSec)` maximizing total weighted lit pane area
 * (`sum(area(pane) * intensity(pane, t))`). Pure and deterministic.
 */
export function peakHarmonyTime(win: GlassWindow): number {
  const periodSec = resolvePeriodSec(win);

  if (!win || !Array.isArray(win.panes) || win.panes.length === 0) {
    return periodSec * 0.5;
  }

  const notes = computeNotes(win);
  if (notes.length === 0) {
    return periodSec * 0.5;
  }

  const areaByPane = new Map<string, number>();
  for (let i = 0; i < win.panes.length; i++) {
    const pane = win.panes[i];
    if (!pane || !Array.isArray(pane.points) || pane.points.length < 3) continue;
    areaByPane.set(pane.id, polygonArea(pane.points));
  }

  const candidates: number[] = [];
  const gridSamples = 64;
  for (let i = 0; i < gridSamples; i++) {
    candidates.push((i / gridSamples) * periodSec);
  }
  for (let i = 0; i < notes.length; i++) {
    const t0 = wrapPhase(notes[i].timeSec, periodSec);
    candidates.push(t0);
    candidates.push(wrapPhase(t0 + 0.002, periodSec));
  }

  candidates.sort((a, b) => a - b);

  let bestTime = candidates[0] ?? 0;
  let bestScore = -1;
  let lastTested = -Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const t = candidates[i];
    if (t - lastTested < 1e-6) continue;
    lastTested = t;

    const hits = litAtFromNotes(notes, periodSec, t);
    let score = 0;
    for (let h = 0; h < hits.length; h++) {
      const area = areaByPane.get(hits[h].paneId) ?? 0;
      score += area * hits[h].intensity;
    }

    if (score > bestScore + 1e-9) {
      bestScore = score;
      bestTime = t;
    }
  }

  return bestTime;
}

const GRAIN_TILE_SIZE = 128;
let cachedGrainSource: HTMLCanvasElement | OffscreenCanvas | null | undefined;
const grainPatternByCtx = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();

function getGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (grainPatternByCtx.has(ctx)) {
    return grainPatternByCtx.get(ctx) ?? null;
  }

  if (cachedGrainSource === undefined) {
    let source: HTMLCanvasElement | OffscreenCanvas | null = null;
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const el = document.createElement('canvas');
      el.width = GRAIN_TILE_SIZE;
      el.height = GRAIN_TILE_SIZE;
      source = el;
    } else if (typeof OffscreenCanvas !== 'undefined') {
      source = new OffscreenCanvas(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
    }

    if (source) {
      const sCtx = source.getContext('2d') as
        | CanvasRenderingContext2D
        | OffscreenCanvasRenderingContext2D
        | null;
      if (sCtx && typeof ImageData !== 'undefined') {
        const data = new Uint8ClampedArray(GRAIN_TILE_SIZE * GRAIN_TILE_SIZE * 4);
        let state = 0x9e3779b9;
        for (let i = 0; i < GRAIN_TILE_SIZE * GRAIN_TILE_SIZE; i++) {
          state ^= state << 13;
          state ^= state >>> 17;
          state ^= state << 5;
          const v = (state >>> 24) & 0xff;
          const idx = i * 4;
          data[idx] = v;
          data[idx + 1] = v;
          data[idx + 2] = v;
          data[idx + 3] = 5; // ~2% opacity monochrome grain
        }
        sCtx.putImageData(new ImageData(data, GRAIN_TILE_SIZE, GRAIN_TILE_SIZE), 0, 0);
        cachedGrainSource = source;
      } else {
        cachedGrainSource = null;
      }
    } else {
      cachedGrainSource = null;
    }
  }

  if (!cachedGrainSource || typeof ctx.createPattern !== 'function') {
    grainPatternByCtx.set(ctx, null);
    return null;
  }

  const pattern = ctx.createPattern(cachedGrainSource, 'repeat');
  grainPatternByCtx.set(ctx, pattern);
  return pattern;
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const num = Number.parseInt(full, 16);
  if (!Number.isFinite(num)) return `rgba(230, 185, 102, ${alpha})`;
  const r = (num >> 16) & 0xff;
  const g = (num >> 8) & 0xff;
  const b = num & 0xff;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function measureWidth(ctx: CanvasRenderingContext2D, text: string): number | null {
  if (typeof ctx.measureText !== 'function') return null;
  const metrics = ctx.measureText(text) as { width?: number } | undefined;
  return metrics && typeof metrics.width === 'number' && Number.isFinite(metrics.width)
    ? metrics.width
    : null;
}

function fitTextLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontTemplate: (px: number) => string,
  startPx: number,
  minPx: number,
): { text: string; fontPx: number } {
  let px = startPx;
  while (px > minPx) {
    ctx.font = fontTemplate(px);
    const w = measureWidth(ctx, text);
    if (w === null || w <= maxWidth) {
      return { text, fontPx: px };
    }
    px -= 2;
  }

  ctx.font = fontTemplate(minPx);
  const minW = measureWidth(ctx, text);
  if (minW === null || minW <= maxWidth) {
    return { text, fontPx: minPx };
  }

  let clipped = text;
  while (clipped.length > 1) {
    const cw = measureWidth(ctx, `${clipped}…`);
    if (cw === null || cw <= maxWidth) break;
    clipped = clipped.slice(0, -1).trimEnd();
  }
  return { text: `${clipped}…`, fontPx: minPx };
}

/**
 * Draws a single 9:16 share-card frame onto `ctx` using the shared `drawWindow` renderer.
 */
export function drawCardFrame(
  ctx: CanvasRenderingContext2D,
  win: GlassWindow,
  opts: CardFrameOptions,
): void {
  const width = opts.width ?? CARD_DEFAULT_WIDTH;
  const height = opts.height ?? CARD_DEFAULT_HEIGHT;
  const layout = computeCardLayout(width, height);
  const showTitleAndDate = opts.showTitleAndDate !== false;
  const usedColors = usedColorsInWindow(win);
  const hits = opts.hits ?? [];
  const rayPos = opts.rayPos ?? 0.5;
  const reducedMotion = Boolean(opts.reducedMotion);

  // 1. Stone backdrop gradient + subtle 2% monochrome grain
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  const bgGrad = ctx.createLinearGradient(0, 0, 0, layout.height);
  bgGrad.addColorStop(0, '#151221');
  bgGrad.addColorStop(0.52, '#0d0b15');
  bgGrad.addColorStop(1, '#09080e');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, layout.width, layout.height);

  const grain = getGrainPattern(ctx);
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, layout.width, layout.height);
  }

  // 2. Coloured caustic floor wash beneath hero window
  const washColors =
    usedColors.length > 0
      ? usedColors.slice(0, 4).map((c) => c.hex)
      : [PALETTE[0].hex, PALETTE[4].hex];

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < washColors.length; i++) {
    const spread = washColors.length === 1 ? 0 : (i / (washColors.length - 1) - 0.5) * 0.72;
    const cx = layout.width * 0.5 + spread * layout.heroSize;
    const cy = layout.causticY;
    const r = Math.max(1, layout.causticRx * 0.75);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, hexToRgba(washColors[i], 0.22));
    g.addColorStop(0.55, hexToRgba(washColors[i], 0.08));
    g.addColorStop(1, hexToRgba(washColors[i], 0));
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  ctx.restore();

  // 3. Hero window rendered via shared `drawWindow`
  const subSize = Math.max(1, Math.round(layout.heroSize / 0.93));
  const subLayout = windowLayout(subSize, subSize);

  ctx.save();
  traceRoundedRect(
    ctx,
    layout.heroX,
    layout.heroY,
    layout.heroSize,
    layout.heroSize,
    layout.heroRadius,
  );
  ctx.clip();
  ctx.translate(layout.heroX - subLayout.frameX, layout.heroY - subLayout.frameY);
  drawWindow(ctx, win, {
    width: subSize,
    height: subSize,
    hits,
    rayPos,
    reducedMotion,
    bandPulse: opts.bandPulse,
  });
  ctx.restore();

  // Outer bezel hairline framing the clipped hero card
  traceRoundedRect(
    ctx,
    layout.heroX,
    layout.heroY,
    layout.heroSize,
    layout.heroSize,
    layout.heroRadius,
  );
  ctx.strokeStyle = '#2a2638';
  ctx.lineWidth = Math.max(1, 2 * layout.scale);
  ctx.stroke();

  // 4. Header inscription (Georgia serif title over tracked uppercase date label)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (showTitleAndDate) {
    const labelText = (opts.dateLabel || 'ORIGINAL WINDOW').toUpperCase();
    ctx.font = `600 ${layout.headerLabelFontPx}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
    ctx.fillStyle = '#9e96ad';
    ctx.fillText(labelText, layout.width * 0.5, layout.headerLabelY, layout.contentWidth);

    const rawTitle = opts.title.trim() || 'Untitled Window';
    const fittedTitle = fitTextLine(
      ctx,
      rawTitle,
      layout.contentWidth,
      (px) => `600 ${px}px Georgia, serif`,
      layout.titleFontPx,
      Math.max(14, Math.round(layout.titleFontPx * 0.54)),
    );
    ctx.font = `600 ${fittedTitle.fontPx}px Georgia, serif`;
    ctx.fillStyle = '#f2ece1';
    ctx.fillText(fittedTitle.text, layout.width * 0.5, layout.titleY, layout.contentWidth);
  }

  // 5. Footer: left-to-right chord names, key/mode/richness/panes strip, colour dots, caption, mark
  const chordNames = windowChordNames(win);
  const chordLine = chordNames.length > 0 ? chordNames.join(' · ') : 'UNCOLOURED GLASS';
  const fittedChords = fitTextLine(
    ctx,
    chordLine,
    layout.contentWidth,
    (px) => `600 ${px}px Georgia, serif`,
    layout.chordsFontPx,
    Math.max(11, Math.round(layout.chordsFontPx * 0.58)),
  );
  ctx.font = `600 ${fittedChords.fontPx}px Georgia, serif`;
  ctx.fillStyle = '#f2ece1';
  ctx.fillText(fittedChords.text, layout.width * 0.5, layout.chordsY, layout.contentWidth);

  const spec = formatWindowSpec(win);
  const specText = `${spec.styleBpmLabel} · ${spec.keyModeLabel} · ${spec.richnessLabel} · ${spec.paneCountLabel}`;
  const fittedSpec = fitTextLine(
    ctx,
    specText,
    layout.contentWidth,
    (px) => `600 ${px}px system-ui, -apple-system, 'Segoe UI', sans-serif`,
    layout.specFontPx,
    Math.max(9, Math.round(layout.specFontPx * 0.65)),
  );
  ctx.font = `600 ${fittedSpec.fontPx}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
  ctx.fillStyle = '#9e96ad';
  ctx.fillText(fittedSpec.text, layout.width * 0.5, layout.specY, layout.contentWidth);

  // Coloured dots of used colours
  const dots = usedColors.length > 0 ? usedColors : [colorById('c0') ?? PALETTE[0]];
  const totalDotsWidth = (dots.length - 1) * layout.dotGap;
  const startDotX = layout.width * 0.5 - totalDotsWidth * 0.5;
  for (let i = 0; i < dots.length; i++) {
    const cx = startDotX + i * layout.dotGap;
    const cy = layout.dotsY;
    ctx.beginPath();
    ctx.arc(cx, cy, layout.dotRadius, 0, Math.PI * 2);
    ctx.fillStyle = dots[i].hex;
    ctx.fill();
    ctx.strokeStyle = 'rgba(242, 236, 225, 0.35)';
    ctx.lineWidth = Math.max(1, 1.5 * layout.scale);
    ctx.stroke();
  }

  if (opts.caption && opts.caption.trim().length > 0) {
    const fittedCaption = fitTextLine(
      ctx,
      opts.caption.trim(),
      layout.contentWidth,
      (px) => `italic 400 ${px}px Georgia, serif`,
      layout.captionFontPx,
      Math.max(10, Math.round(layout.captionFontPx * 0.72)),
    );
    ctx.font = `italic 400 ${fittedCaption.fontPx}px Georgia, serif`;
    ctx.fillStyle = '#9e96ad';
    ctx.fillText(fittedCaption.text, layout.width * 0.5, layout.captionY, layout.contentWidth);
  }

  // GLASSWRIGHT mark inside safe zone
  ctx.save();
  ctx.globalAlpha = 0.72;
  ctx.font = `600 ${layout.markFontPx}px Georgia, serif`;
  ctx.fillStyle = '#e6b966';
  ctx.fillText('✦ GLASSWRIGHT', layout.width * 0.5, layout.markY, layout.contentWidth);
  ctx.restore();

  ctx.restore();
}

/**
 * Renders a 9:16 PNG share card canvas frozen at `peakHarmonyTime(win)` (unless overridden).
 */
export function renderCard(win: GlassWindow, opts: CardRenderOptions): HTMLCanvasElement {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    throw new Error('renderCard requires a browser DOM document.');
  }

  const width = opts.width ?? CARD_DEFAULT_WIDTH;
  const height = opts.height ?? CARD_DEFAULT_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context for share card.');
  }

  const periodSec = resolvePeriodSec(win);
  const timeSec = opts.timeSec ?? peakHarmonyTime(win);
  const rayPos = opts.rayPos ?? wrapPhase(timeSec, periodSec) / periodSec;
  const hits = opts.hits ?? litAt(win, timeSec);

  drawCardFrame(ctx, win, {
    title: opts.title,
    dateLabel: opts.dateLabel,
    caption: opts.caption,
    width,
    height,
    showTitleAndDate: opts.showTitleAndDate,
    hits,
    rayPos,
    reducedMotion: opts.reducedMotion,
  });

  return canvas;
}

/**
 * Encodes an `HTMLCanvasElement` into a PNG `Blob`.
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (!canvas || typeof canvas.toBlob !== 'function') {
      reject(new Error('Canvas PNG export is unavailable.'));
      return;
    }
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode PNG blob from canvas.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}
