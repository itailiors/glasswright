import { intersectPolygonWithLine } from '../engine/geometry';
import type { Pane, RayHit } from '../types';
import { rayLineAt } from './beam';
import { traceRoundedRect } from './bezel';
import { hexToRgba, shiftLightness, tracePanePath, type PaneGeometry } from './glass';
import { fromUnit, type WindowLayout } from './layout';

export type PreparedPane = {
  pane: Pane;
  geom: PaneGeometry;
  colorHex: string;
};

/**
 * Resolves `hits` into a bounded `paneId -> intensity` map.
 * Capped at `0.35` when `reducedMotion` is true for flash-rate safety.
 */
export function resolveHitIntensities(
  hits: readonly RayHit[],
  reducedMotion: boolean,
): Map<string, number> {
  const map = new Map<string, number>();
  const cap = reducedMotion ? 0.35 : 1;

  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    if (!hit || typeof hit.paneId !== 'string') continue;
    if (!Number.isFinite(hit.intensity) || hit.intensity <= 0.005) continue;

    const clamped = Math.min(cap, hit.intensity);
    const prev = map.get(hit.paneId);
    if (prev === undefined || clamped > prev) {
      map.set(hit.paneId, clamped);
    }
  }

  return map;
}

/**
 * Layer 6a (inside aperture clip): lit-pane bloom and white intersection chord flash.
 */
export function drawLitBloom(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  prepared: readonly PreparedPane[],
  hitMap: ReadonlyMap<string, number>,
  angle: number,
  rayPos: number,
  reducedMotion: boolean,
): void {
  if (hitMap.size === 0 || layout.size <= 0) return;

  const blurPx = reducedMotion ? 0 : Math.max(4, 18 * layout.unitScale);

  // Single-pass bloom per lit pane (lightness +28% capped at 0.92 keeps jump <= +45% luminance)
  for (let i = 0; i < prepared.length; i++) {
    const { pane, geom, colorHex } = prepared[i];
    const intensity = hitMap.get(pane.id);
    if (intensity === undefined || geom.edges.length < 3) continue;

    const bloomHex = shiftLightness(colorHex, 28, 0.92);
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.65 * intensity;
    ctx.fillStyle = bloomHex;
    ctx.shadowColor = bloomHex;
    ctx.shadowBlur = blurPx;
    tracePanePath(ctx, layout, geom.edges);
    ctx.fill();
    ctx.restore();
  }

  // White intersection chord flash along the ray (skipped when reducedMotion is true)
  if (reducedMotion) return;

  const line = rayLineAt(angle, rayPos);
  for (let i = 0; i < prepared.length; i++) {
    const { pane } = prepared[i];
    const intensity = hitMap.get(pane.id);
    if (intensity === undefined) continue;

    const chords = intersectPolygonWithLine(pane.points, line.dir, line.s);
    if (chords.length === 0) continue;

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.55 * intensity;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, 4.5 * layout.unitScale);
    ctx.lineCap = 'round';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = Math.max(2, 8 * layout.unitScale);
    ctx.beginPath();

    for (let c = 0; c < chords.length; c++) {
      const [u0, u1] = chords[c];
      const p0 = fromUnit(layout, {
        x: line.s * line.dir.x + u0 * line.perp.x,
        y: line.s * line.dir.y + u0 * line.perp.y,
      });
      const p1 = fromUnit(layout, {
        x: line.s * line.dir.x + u1 * line.perp.x,
        y: line.s * line.dir.y + u1 * line.perp.y,
      });
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
    }

    ctx.stroke();
    ctx.restore();
  }
}

type CausticGradCache = {
  radius: number;
  grads: Map<string, CanvasGradient>;
};

const causticGradCacheByCtx = new WeakMap<CanvasRenderingContext2D, CausticGradCache>();

function getCausticGradient(
  ctx: CanvasRenderingContext2D,
  radius: number,
  bloomHex: string,
): CanvasGradient {
  let cache = causticGradCacheByCtx.get(ctx);
  if (!cache || cache.radius !== radius) {
    cache = { radius, grads: new Map() };
    causticGradCacheByCtx.set(ctx, cache);
  }
  const existing = cache.grads.get(bloomHex);
  if (existing) return existing;

  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  grad.addColorStop(0, hexToRgba(bloomHex, 1));
  grad.addColorStop(0.55, hexToRgba(bloomHex, 0.35));
  grad.addColorStop(1, hexToRgba(bloomHex, 0));
  cache.grads.set(bloomHex, grad);
  return grad;
}

/**
 * Layer 6b (outside aperture clip): coloured caustic spill cast onto the stone bezel and wall.
 */
export function drawBezelCaustics(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  prepared: readonly PreparedPane[],
  hitMap: ReadonlyMap<string, number>,
  reducedMotion: boolean,
): void {
  if (hitMap.size === 0 || layout.size <= 0) return;

  ctx.save();
  // Clip to outer frame/wall minus the inner aperture using evenodd rule.
  traceRoundedRect(ctx, layout.x, layout.y, layout.size, layout.size, layout.apertureRadius);
  ctx.rect(0, 0, layout.width, layout.height);
  ctx.clip('evenodd');

  ctx.globalCompositeOperation = 'screen';

  const radius = Math.max(1, layout.bezelThickness * 2.8 + layout.size * 0.16);
  const maxAlpha = reducedMotion ? 0.14 : 0.28;

  for (let i = 0; i < prepared.length; i++) {
    const { pane, geom, colorHex } = prepared[i];
    const intensity = hitMap.get(pane.id);
    if (intensity === undefined) continue;

    const centerPx = fromUnit(layout, geom.centroid);
    const bloomHex = shiftLightness(colorHex, 24, 0.92);
    const grad = getCausticGradient(ctx, radius, bloomHex);

    ctx.save();
    ctx.translate(centerPx.x, centerPx.y);
    ctx.globalAlpha = maxAlpha * intensity;
    ctx.fillStyle = grad;
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Layer 7: Gilded brass selection outline and 12px-equivalent vertex handles.
 */
export function drawSelection(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  prepared: readonly PreparedPane[],
  selectedPaneId: string | null | undefined,
): void {
  if (!selectedPaneId || layout.size <= 0) return;

  const target = prepared.find((p) => p.pane.id === selectedPaneId);
  if (!target || target.geom.edges.length < 3) return;

  const { pane, geom } = target;
  const { unitScale } = layout;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Dark contrast halo beneath brass outline
  tracePanePath(ctx, layout, geom.edges);
  ctx.strokeStyle = 'rgba(11, 10, 16, 0.72)';
  ctx.lineWidth = Math.max(4, 6.2 * unitScale);
  ctx.stroke();

  // Gilded brass outline
  ctx.strokeStyle = '#e6b966';
  ctx.lineWidth = Math.max(2, 3.2 * unitScale);
  ctx.stroke();

  // 12px-equivalent vertex handles (r ≈ 6px on ~360-640px stages)
  const handleR = Math.max(3.5, 6 * Math.min(1.5, Math.max(0.6, layout.size / 420)));
  const handleStroke = Math.max(1.5, handleR * 0.34);

  for (let i = 0; i < pane.points.length; i++) {
    const pt = fromUnit(layout, pane.points[i]);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, handleR, 0, Math.PI * 2);
    ctx.fillStyle = '#141219';
    ctx.fill();
    ctx.strokeStyle = '#e6b966';
    ctx.lineWidth = handleStroke;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(1.2, handleR * 0.34), 0, Math.PI * 2);
    ctx.fillStyle = '#fff8e6';
    ctx.fill();
  }

  ctx.restore();
}
