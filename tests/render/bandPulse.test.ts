import { describe, expect, it } from 'vitest';
import { defaultGroove } from '../../src/groove';
import { PALETTE } from '../../src/palette';
import { drawWindow, PULSE_LIMITS, windowLayout } from '../../src/render';
import { hashString } from '../../src/render/prng';
import { computeHatSparks } from '../../src/render/pulse';
import type { BandPulse, DrawOptions, GlassWindow, Pane } from '../../src/types';
import { createFakeCanvasContext, type FakeGradient, type RecordedCall } from './fakeCtx';

function makeRectPane(id: string, colorId: string, x: number, y: number, w: number, h: number): Pane {
  return {
    id,
    colorId,
    points: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
  };
}

function makeBaselineWindow(): GlassWindow {
  return {
    version: 1,
    richness: 'seventh',
    scale: 'major',
    root: 60,
    ray: { periodSec: 4, angle: 0.25 },
    groove: defaultGroove(),
    panes: [
      makeRectPane('p0', 'c0', 0.15, 0.15, 0.4, 0.4),
      makeRectPane('p1', 'c4', 0.35, 0.35, 0.45, 0.45),
    ],
  };
}

function isFakeGradient(val: unknown): val is FakeGradient {
  return Boolean(val && typeof val === 'object' && 'kind' in val && 'stops' in val);
}

function normalizeStyle(style: unknown): unknown {
  if (isFakeGradient(style)) {
    return { kind: style.kind, stops: style.stops };
  }
  return style;
}

function normalizeCalls(calls: readonly RecordedCall[]) {
  return calls.map((c) => ({
    name: c.name,
    args: c.args,
    state: {
      ...c.state,
      fillStyle: normalizeStyle(c.state.fillStyle),
      strokeStyle: normalizeStyle(c.state.strokeStyle),
    },
  }));
}

function recordWindow(win: GlassWindow, opts: DrawOptions) {
  const bundle = createFakeCanvasContext();
  drawWindow(bundle.ctx, win, opts);
  return {
    ...bundle,
    normalized: normalizeCalls(bundle.calls),
  };
}

function djb2Hash(str: string): number {
  let h = 5381;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  }
  return h;
}

function isKickRimCall(c: RecordedCall): boolean {
  return (
    c.name === 'stroke' &&
    c.state.globalCompositeOperation === 'screen' &&
    (c.state.strokeStyle === '#ffefc8' || c.state.strokeStyle === '#fff5d6')
  );
}

function isKickWashCall(c: RecordedCall): boolean {
  return (
    c.name === 'fillRect' &&
    c.state.globalCompositeOperation === 'screen' &&
    isFakeGradient(c.state.fillStyle) &&
    c.state.fillStyle.kind === 'radial' &&
    c.state.fillStyle.stops[0]?.color === 'rgba(255, 244, 214, 1)'
  );
}

function isBassGlowCall(c: RecordedCall): boolean {
  return (
    c.name === 'fillRect' &&
    c.state.globalCompositeOperation === 'screen' &&
    isFakeGradient(c.state.fillStyle) &&
    c.state.fillStyle.kind === 'linear' &&
    c.state.fillStyle.stops[0]?.color === 'rgba(168, 36, 24, 1)'
  );
}

function isHatSparkCall(c: RecordedCall): boolean {
  return (
    c.name === 'fill' &&
    c.state.globalCompositeOperation === 'screen' &&
    c.state.fillStyle === '#fff6d9'
  );
}

// Pre-change baseline captured from unmodified drawWindow before B5 edits (SHA-256 3eb7b4b1...).
const PRE_B5_BASELINE_COUNT = 421;
const PRE_B5_BASELINE_FNV = 676023361;
const PRE_B5_BASELINE_DJB2 = 1819433231;

describe('band pulse visuals (B5)', () => {
  it('keeps baseline draw calls bit-for-bit identical when bandPulse is undefined or inactive', () => {
    const win = makeBaselineWindow();
    const baseOpts: DrawOptions = {
      width: 500,
      height: 500,
      hits: [{ paneId: 'p0', intensity: 0.8 }],
      rayPos: 0.42,
      selectedPaneId: 'p0',
    };

    const baseline = recordWindow(win, baseOpts);
    const json = JSON.stringify(baseline.normalized);

    expect(baseline.calls).toHaveLength(PRE_B5_BASELINE_COUNT);
    expect(hashString(json)).toBe(PRE_B5_BASELINE_FNV);
    expect(djb2Hash(json)).toBe(PRE_B5_BASELINE_DJB2);

    const zeroPulse = recordWindow(win, { ...baseOpts, bandPulse: { kick: 0, bass: 0, hat: 0 } });
    expect(zeroPulse.normalized).toEqual(baseline.normalized);

    const belowHatThreshold = recordWindow(win, {
      ...baseOpts,
      bandPulse: { kick: 0, bass: 0, hat: PULSE_LIMITS.hatMinThreshold },
    });
    expect(belowHatThreshold.normalized).toEqual(baseline.normalized);
  });

  it('ignores bandPulse completely when reducedMotion is true', () => {
    const win = makeBaselineWindow();
    const baseOpts: DrawOptions = {
      width: 500,
      height: 500,
      hits: [{ paneId: 'p0', intensity: 0.8 }],
      rayPos: 0.42,
      selectedPaneId: 'p0',
      reducedMotion: true,
    };

    const withoutPulse = recordWindow(win, baseOpts);
    const withFullPulse = recordWindow(win, {
      ...baseOpts,
      bandPulse: { kick: 1, bass: 1, hat: 1 },
    });

    expect(withFullPulse.normalized).toEqual(withoutPulse.normalized);
  });

  it('adds draw calls per channel only when that channel is active and never scales geometry on kick', () => {
    const win = makeBaselineWindow();
    const layout = windowLayout(500, 500);
    const baseOpts: DrawOptions = {
      width: 500,
      height: 500,
      hits: [],
      rayPos: 0.42,
    };

    const base = recordWindow(win, baseOpts);
    const kickOnly = recordWindow(win, { ...baseOpts, bandPulse: { kick: 0.7, bass: 0, hat: 0 } });
    const bassOnly = recordWindow(win, { ...baseOpts, bandPulse: { kick: 0, bass: 0.7, hat: 0 } });
    const hatOnly = recordWindow(win, { ...baseOpts, bandPulse: { kick: 0, bass: 0, hat: 0.7 } });

    expect(kickOnly.calls.length).toBeGreaterThan(base.calls.length);
    expect(bassOnly.calls.length).toBeGreaterThan(base.calls.length);
    expect(hatOnly.calls.length).toBeGreaterThan(base.calls.length);

    // Kick never calls scale(), adds 2 rim strokes + 1 radial wash fillRect, no bass/hat
    expect(kickOnly.calls.some((c) => c.name === 'scale')).toBe(false);
    expect(kickOnly.calls.filter(isKickRimCall)).toHaveLength(2);
    expect(kickOnly.calls.filter(isKickWashCall)).toHaveLength(1);
    expect(kickOnly.calls.some(isBassGlowCall)).toBe(false);
    expect(kickOnly.calls.some(isHatSparkCall)).toBe(false);

    // Bass only: 1 vertical linear gradient fillRect covering the bottom 35% of aperture
    const bassGlows = bassOnly.calls.filter(isBassGlowCall);
    expect(bassGlows).toHaveLength(1);
    const [bx, by, bw, bh] = bassGlows[0].args as number[];
    expect(bx).toBeCloseTo(layout.x, 6);
    expect(bw).toBeCloseTo(layout.size, 6);
    expect(bh).toBeCloseTo(layout.size * PULSE_LIMITS.bassGlowHeightFraction, 6);
    expect(by).toBeCloseTo(layout.y + layout.size - bh, 6);
    expect(bassOnly.calls.some(isKickRimCall)).toBe(false);
    expect(bassOnly.calls.some(isKickWashCall)).toBe(false);
    expect(bassOnly.calls.some(isHatSparkCall)).toBe(false);

    // Hat only: round(0.7 * 14) = 10 star fills, no kick or bass calls
    const hatFills = hatOnly.calls.filter(isHatSparkCall);
    expect(hatFills).toHaveLength(Math.round(0.7 * PULSE_LIMITS.hatMaxSparks));
    expect(hatOnly.calls.some(isKickRimCall)).toBe(false);
    expect(hatOnly.calls.some(isKickWashCall)).toBe(false);
    expect(hatOnly.calls.some(isBassGlowCall)).toBe(false);
  });

  it('clamps all pulse alpha values within PULSE_LIMITS', () => {
    const win = makeBaselineWindow();
    expect(PULSE_LIMITS.maxRegionLuminanceDelta).toBe(0.1);

    for (const level of [0.25, 0.5, 1.0, 2.5]) {
      const kickRec = recordWindow(win, {
        width: 500,
        height: 500,
        hits: [],
        rayPos: 0.3,
        bandPulse: { kick: level, bass: 0, hat: 0 },
      });
      for (const c of kickRec.calls) {
        if (isKickRimCall(c)) {
          expect(c.state.globalAlpha).toBeGreaterThanOrEqual(0);
          expect(c.state.globalAlpha).toBeLessThanOrEqual(PULSE_LIMITS.kickRimMaxAlpha + 1e-9);
        }
        if (isKickWashCall(c)) {
          expect(c.state.globalAlpha).toBeGreaterThanOrEqual(0);
          expect(c.state.globalAlpha).toBeLessThanOrEqual(PULSE_LIMITS.kickWashMaxAlpha + 1e-9);
        }
      }

      const bassRec = recordWindow(win, {
        width: 500,
        height: 500,
        hits: [],
        rayPos: 0.3,
        bandPulse: { kick: 0, bass: level, hat: 0 },
      });
      for (const c of bassRec.calls) {
        if (isBassGlowCall(c)) {
          expect(c.state.globalAlpha).toBeGreaterThanOrEqual(0);
          expect(c.state.globalAlpha).toBeLessThanOrEqual(PULSE_LIMITS.bassGlowMaxAlpha + 1e-9);
        }
      }

      const hatRec = recordWindow(win, {
        width: 500,
        height: 500,
        hits: [],
        rayPos: 0.3,
        bandPulse: { kick: 0, bass: 0, hat: level },
      });
      for (const c of hatRec.calls) {
        if (isHatSparkCall(c)) {
          expect(c.state.globalAlpha).toBeGreaterThanOrEqual(0);
          expect(c.state.globalAlpha).toBeLessThanOrEqual(PULSE_LIMITS.hatSparkMaxAlpha + 1e-9);
        }
      }
    }
  });

  it('produces deterministic hat sparks that flicker across rayPos steps and stay inside the aperture', () => {
    const win = makeBaselineWindow();
    const layout = windowLayout(640, 640);
    const seenFingerprints = new Set<string>();

    for (let k = 0; k <= PULSE_LIMITS.hatRaySteps; k++) {
      const rayPos = k / PULSE_LIMITS.hatRaySteps;
      const s1 = computeHatSparks(1, rayPos);
      const s2 = computeHatSparks(1, rayPos);
      expect(s1).toEqual(s2);
      expect(s1).toHaveLength(PULSE_LIMITS.hatMaxSparks);

      for (const spark of s1) {
        expect(spark.sizeFraction).toBeGreaterThanOrEqual(PULSE_LIMITS.hatSparkMinSizeFraction);
        expect(spark.sizeFraction).toBeLessThanOrEqual(PULSE_LIMITS.hatSparkMaxSizeFraction);
        expect(spark.alpha).toBeLessThanOrEqual(PULSE_LIMITS.hatSparkMaxAlpha + 1e-9);
        expect(spark.x).toBeGreaterThan(0);
        expect(spark.x).toBeLessThan(1);
        expect(spark.y).toBeGreaterThan(0);
        expect(spark.y).toBeLessThan(1);
      }

      seenFingerprints.add(s1.map((s) => `${s.x.toFixed(4)},${s.y.toFixed(4)}`).join('|'));

      const rec = recordWindow(win, {
        width: 640,
        height: 640,
        hits: [],
        rayPos,
        bandPulse: { kick: 0, bass: 0, hat: 1 },
      });

      // Every vertex of every drawn star lies strictly inside the aperture rect
      const firstHatIdx = rec.calls.findIndex(
        (c) =>
          c.name === 'fillStyle' ||
          (c.name === 'beginPath' &&
            rec.calls.some((n) => n.name === 'fill' && n.state.fillStyle === '#fff6d9')),
      );
      expect(firstHatIdx).toBeGreaterThan(-1);

      for (let i = 0; i < rec.calls.length; i++) {
        const c = rec.calls[i];
        if (
          c.name === 'fill' &&
          c.state.globalCompositeOperation === 'screen' &&
          c.state.fillStyle === '#fff6d9'
        ) {
          // Inspect the 8 star vertices immediately preceding this fill()
          for (let v = i - 9; v <= i - 2; v++) {
            const vc = rec.calls[v];
            expect(vc.name === 'moveTo' || vc.name === 'lineTo').toBe(true);
            const [vx, vy] = vc.args as number[];
            expect(vx).toBeGreaterThan(layout.x);
            expect(vx).toBeLessThan(layout.x + layout.size);
            expect(vy).toBeGreaterThan(layout.y);
            expect(vy).toBeLessThan(layout.y + layout.size);
          }
        }
      }
    }

    // Positions change across rayPos steps
    expect(seenFingerprints.size).toBeGreaterThan(90);
  });

  it('caches kick and bass gradients across frames at constant dimensions', () => {
    const win = makeBaselineWindow();
    const { ctx, gradients } = createFakeCanvasContext();

    drawWindow(ctx, win, {
      width: 640,
      height: 640,
      hits: [],
      rayPos: 0.1,
      bandPulse: { kick: 0.9, bass: 0.8, hat: 0.7 },
    });
    const afterFrame1 = gradients.length;

    drawWindow(ctx, win, {
      width: 640,
      height: 640,
      hits: [],
      rayPos: 0.55,
      bandPulse: { kick: 0.3, bass: 0.4, hat: 0.9 },
    });
    expect(gradients.length).toBe(afterFrame1);
  });

  it('clamps out-of-range inputs and produces zero NaN or non-finite values', () => {
    const win = makeBaselineWindow();
    const edgePulses: BandPulse[] = [
      { kick: -1, bass: -5, hat: -0.2 },
      { kick: 2.5, bass: 100, hat: 3.14 },
      { kick: Number.NaN, bass: Number.POSITIVE_INFINITY, hat: Number.NEGATIVE_INFINITY },
      { kick: Number.POSITIVE_INFINITY, bass: Number.NaN, hat: 10 },
    ];

    for (const bandPulse of edgePulses) {
      for (const rayPos of [Number.NaN, -2, 0.5, 4]) {
        const rec = recordWindow(win, {
          width: 500,
          height: 500,
          hits: [],
          rayPos,
          bandPulse,
        });
        for (const c of rec.calls) {
          for (const arg of c.args) {
            if (typeof arg === 'number') {
              expect(Number.isFinite(arg)).toBe(true);
            }
          }
          expect(Number.isFinite(c.state.globalAlpha)).toBe(true);
          expect(c.state.globalAlpha).toBeGreaterThanOrEqual(0);
          expect(c.state.globalAlpha).toBeLessThanOrEqual(1);
          expect(Number.isFinite(c.state.lineWidth)).toBe(true);
          expect(Number.isFinite(c.state.shadowBlur)).toBe(true);
        }
      }
    }
  });

  it('composes wash layers before panes and hat sparks above panes under selection handles', () => {
    const win = makeBaselineWindow();
    const c0Hex = PALETTE.find((c) => c.id === 'c0')!.hex;
    const rec = recordWindow(win, {
      width: 500,
      height: 500,
      hits: [{ paneId: 'p0', intensity: 0.8 }],
      rayPos: 0.42,
      selectedPaneId: 'p0',
      bandPulse: { kick: 0.9, bass: 0.8, hat: 0.9 },
    });

    const kickWashIdx = rec.calls.findIndex(isKickWashCall);
    const bassGlowIdx = rec.calls.findIndex(isBassGlowCall);
    const firstPaneFillIdx = rec.calls.findIndex(
      (c) =>
        c.name === 'fill' &&
        c.state.globalCompositeOperation === 'source-over' &&
        Math.abs(c.state.globalAlpha - 0.3) < 1e-6 &&
        c.state.fillStyle === c0Hex,
    );
    const lastLeadIdx = rec.calls.reduce(
      (last, c, idx) =>
        c.name === 'stroke' &&
        c.state.globalCompositeOperation === 'source-over' &&
        c.state.strokeStyle === '#141219'
          ? idx
          : last,
      -1,
    );
    const firstHatIdx = rec.calls.findIndex(isHatSparkCall);
    const lastHatIdx = rec.calls.reduce(
      (last, c, idx) => (isHatSparkCall(c) ? idx : last),
      -1,
    );
    const selectionIdx = rec.calls.findIndex(
      (c) =>
        c.name === 'stroke' &&
        c.state.globalCompositeOperation === 'source-over' &&
        c.state.strokeStyle === '#e6b966',
    );

    expect(kickWashIdx).toBeGreaterThan(-1);
    expect(bassGlowIdx).toBeGreaterThan(kickWashIdx);
    expect(firstPaneFillIdx).toBeGreaterThan(bassGlowIdx);
    expect(firstHatIdx).toBeGreaterThan(lastLeadIdx);
    expect(selectionIdx).toBeGreaterThan(lastHatIdx);
  });
});
