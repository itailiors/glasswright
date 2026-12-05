import { tracePanePath, type PaneGeometry } from './glass';
import type { WindowLayout } from './layout';

/**
 * Layer 4: Lead came drawn per pane immediately after that pane's fills
 * so lower-pane leads never slice through upper panes.
 */
export function drawPaneLead(
  ctx: CanvasRenderingContext2D,
  layout: WindowLayout,
  geom: PaneGeometry,
): void {
  if (geom.edges.length < 3) return;

  const { x, y, size, unitScale } = layout;

  // Base dark lead came
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#141219';
  ctx.lineWidth = Math.max(1.5, 7.5 * unitScale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  tracePanePath(ctx, layout, geom.edges);
  ctx.stroke();

  // Pewter specular ridge offset up-left
  const offset = -1.2 * unitScale;
  ctx.save();
  ctx.translate(offset, offset);
  ctx.strokeStyle = '#464156';
  ctx.lineWidth = Math.max(0.6, 1.6 * unitScale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  tracePanePath(ctx, layout, geom.edges);
  ctx.stroke();
  ctx.restore();

  // Soldered vertex beads (batched into 2 fills)
  const beadR = Math.max(1.2, 4.4 * unitScale);
  const dotR = Math.max(0.5, 1.4 * unitScale);
  const dotOffset = -0.9 * unitScale;

  ctx.beginPath();
  for (let i = 0; i < geom.edges.length; i++) {
    const p = geom.edges[i].a;
    const vx = x + p.x * size;
    const vy = y + p.y * size;
    ctx.moveTo(vx + beadR, vy);
    ctx.arc(vx, vy, beadR, 0, Math.PI * 2);
  }
  ctx.fillStyle = '#1b1824';
  ctx.fill();

  ctx.beginPath();
  for (let i = 0; i < geom.edges.length; i++) {
    const p = geom.edges[i].a;
    const vx = x + p.x * size + dotOffset;
    const vy = y + p.y * size + dotOffset;
    ctx.moveTo(vx + dotR, vy);
    ctx.arc(vx, vy, dotR, 0, Math.PI * 2);
  }
  ctx.fillStyle = '#5c5670';
  ctx.fill();
}
