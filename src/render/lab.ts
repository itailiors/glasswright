import { computeNotes, pointInPolygon, wrapPhase } from '../engine';
import { defaultGroove, periodFor } from '../groove';
import type { BandPulse, GlassWindow, NoteEvent, Pane, RayHit } from '../types';
import { drawWindow, toUnit, windowLayout, type WindowLayout } from './index';

type SampleSpec = {
  id: string;
  title: string;
  subtitle: string;
  window: GlassWindow;
};

type CanvasSlot = {
  size: number;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  layout: WindowLayout;
};

type SampleRuntime = {
  spec: SampleSpec;
  notes: NoteEvent[];
  selectedPaneId: string | null;
  slots: CanvasSlot[];
};

const EPS = 1e-9;

function computeHitsFromNotes(
  notes: readonly NoteEvent[],
  periodSec: number,
  t: number,
): RayHit[] {
  if (notes.length === 0 || periodSec <= 0) return [];
  const tNorm = wrapPhase(t, periodSec);
  const latestByPane = new Map<string, { dt: number; durationSec: number }>();

  for (let i = 0; i < notes.length; i++) {
    const ev = notes[i];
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
  return hits;
}

const SPARSE_WINDOW: GlassWindow = {
  version: 1,
  richness: 'seventh',
  scale: 'major',
  root: 60,
  ray: { periodSec: periodFor(defaultGroove()), angle: 0.28 },
  groove: defaultGroove(),
  panes: [
    {
      id: 'sparse-cobalt',
      colorId: 'c0',
      points: [
        { x: 0.1, y: 0.14 },
        { x: 0.44, y: 0.18 },
        { x: 0.36, y: 0.78 },
        { x: 0.12, y: 0.68 },
      ],
    },
    {
      id: 'sparse-amber',
      colorId: 'c4',
      points: [
        { x: 0.34, y: 0.28 },
        { x: 0.66, y: 0.2 },
        { x: 0.58, y: 0.66 },
        { x: 0.3, y: 0.58 },
      ],
    },
    {
      id: 'sparse-ruby',
      colorId: 'c1',
      points: [
        { x: 0.56, y: 0.42 },
        { x: 0.9, y: 0.32 },
        { x: 0.86, y: 0.84 },
        { x: 0.6, y: 0.82 },
      ],
    },
  ],
};

const MIXED_12_WINDOW: GlassWindow = {
  version: 1,
  richness: 'seventh',
  scale: 'dorian',
  root: 60,
  ray: { periodSec: periodFor(defaultGroove()), angle: 0.42 },
  groove: defaultGroove(),
  panes: [
    {
      id: 'mix-01-cobalt',
      colorId: 'c0',
      points: [
        { x: 0.05, y: 0.08 },
        { x: 0.32, y: 0.06 },
        { x: 0.28, y: 0.46 },
        { x: 0.06, y: 0.4 },
      ],
    },
    {
      id: 'mix-02-emerald',
      colorId: 'c2',
      points: [
        { x: 0.26, y: 0.08 },
        { x: 0.54, y: 0.12 },
        { x: 0.46, y: 0.44 },
        { x: 0.24, y: 0.36 },
      ],
    },
    {
      id: 'mix-03-concave-crescent',
      colorId: 'c4',
      points: [
        { x: 0.38, y: 0.24 },
        { x: 0.64, y: 0.26 },
        { x: 0.52, y: 0.48 },
        { x: 0.66, y: 0.72 },
        { x: 0.36, y: 0.68 },
        { x: 0.44, y: 0.48 },
      ],
    },
    {
      id: 'mix-04-ruby',
      colorId: 'c1',
      points: [
        { x: 0.08, y: 0.45 },
        { x: 0.34, y: 0.48 },
        { x: 0.28, y: 0.86 },
        { x: 0.06, y: 0.8 },
      ],
    },
    {
      id: 'mix-05-amethyst',
      colorId: 'c3',
      points: [
        { x: 0.58, y: 0.08 },
        { x: 0.88, y: 0.1 },
        { x: 0.92, y: 0.36 },
        { x: 0.62, y: 0.32 },
      ],
    },
    {
      id: 'mix-06-sienna',
      colorId: 'c5',
      points: [
        { x: 0.68, y: 0.34 },
        { x: 0.94, y: 0.38 },
        { x: 0.9, y: 0.66 },
        { x: 0.66, y: 0.6 },
      ],
    },
    {
      id: 'mix-07-teal',
      colorId: 'c6',
      points: [
        { x: 0.18, y: 0.2 },
        { x: 0.4, y: 0.16 },
        { x: 0.36, y: 0.34 },
      ],
    },
    {
      id: 'mix-08-champagne',
      colorId: 'c7',
      points: [
        { x: 0.46, y: 0.12 },
        { x: 0.64, y: 0.16 },
        { x: 0.56, y: 0.28 },
      ],
    },
    {
      id: 'mix-09-cobalt-b',
      colorId: 'c0',
      points: [
        { x: 0.56, y: 0.66 },
        { x: 0.9, y: 0.7 },
        { x: 0.86, y: 0.92 },
        { x: 0.58, y: 0.9 },
      ],
    },
    {
      id: 'mix-10-ruby-b',
      colorId: 'c1',
      points: [
        { x: 0.3, y: 0.7 },
        { x: 0.56, y: 0.74 },
        { x: 0.52, y: 0.92 },
        { x: 0.26, y: 0.9 },
      ],
    },
    {
      id: 'mix-11-teal-b',
      colorId: 'c6',
      points: [
        { x: 0.14, y: 0.62 },
        { x: 0.36, y: 0.56 },
        { x: 0.32, y: 0.76 },
      ],
    },
    {
      id: 'mix-12-amber-b',
      colorId: 'c4',
      points: [
        { x: 0.72, y: 0.48 },
        { x: 0.88, y: 0.52 },
        { x: 0.8, y: 0.72 },
      ],
    },
  ],
};

const EMPTY_WINDOW: GlassWindow = {
  version: 1,
  richness: 'seventh',
  scale: 'major',
  root: 60,
  ray: { periodSec: periodFor(defaultGroove()), angle: 0.15 },
  groove: defaultGroove(),
  panes: [],
};

const SAMPLES: readonly SampleSpec[] = [
  {
    id: 'sparse',
    title: '1. Sparse (3 Panes, Screen Overlap)',
    subtitle: 'Cobalt pad + Honey Amber bell + Ruby pluck overlapping in the centre',
    window: SPARSE_WINDOW,
  },
  {
    id: 'mixed',
    title: '2. Mixed (12 Panes incl. Concave Crescent)',
    subtitle: 'All 8 Cathedral hues + concave chevron/crescent firing multiple crossings',
    window: MIXED_12_WINDOW,
  },
  {
    id: 'empty',
    title: '3. Empty Window (0 Panes)',
    subtitle: 'Backlit dusk aperture with diamond clear-quarry lead grid and sweeping beam',
    window: EMPTY_WINDOW,
  },
];

function hitTestPane(panes: readonly Pane[], layout: WindowLayout, px: number, py: number): string | null {
  const pt = toUnit(layout, px, py);
  for (let i = panes.length - 1; i >= 0; i--) {
    if (pointInPolygon(pt, panes[i].points)) {
      return panes[i].id;
    }
  }
  return null;
}

function syntheticBandPulse(timeSec: number): BandPulse {
  const beatSec = 60 / 90;
  const eighthSec = beatSec * 0.5;
  const barSec = beatSec * 4;
  const beatPhase = ((timeSec % beatSec) + beatSec) % beatSec;
  const eighthIndex = Math.floor(timeSec / eighthSec);
  const eighthPhase = ((timeSec % eighthSec) + eighthSec) % eighthSec;
  const barPhase = ((timeSec % barSec) + barSec) % barSec;

  const kick = Math.exp(-beatPhase / 0.14);
  const bass = 0.68 + 0.18 * Math.sin((barPhase / barSec) * Math.PI * 2);
  const hat = (eighthIndex % 2 === 1 ? 1.0 : 0.72) * Math.exp(-eighthPhase / 0.065);
  return { kick, bass, hat };
}

function initRenderLab(): void {
  const container = document.getElementById('samples');
  const togglePlayBtn = document.getElementById('toggle-play') as HTMLButtonElement | null;
  const reducedMotionBox = document.getElementById('reduced-motion') as HTMLInputElement | null;
  const showSelectionBox = document.getElementById('show-selection') as HTMLInputElement | null;
  const bandPulseBox = document.getElementById('band-pulse') as HTMLInputElement | null;
  const perfReadout = document.getElementById('perf-readout');

  if (
    !container ||
    !togglePlayBtn ||
    !reducedMotionBox ||
    !showSelectionBox ||
    !bandPulseBox ||
    !perfReadout
  ) {
    throw new Error('Missing render lab DOM elements');
  }

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const sizes = [390, 640];
  const runtimes: SampleRuntime[] = [];

  for (const spec of SAMPLES) {
    const card = document.createElement('section');
    card.className = 'card';

    const head = document.createElement('div');
    head.className = 'card-head';
    head.innerHTML = `<span class="card-title">${spec.title}</span><span class="card-meta">${spec.subtitle}</span>`;
    card.appendChild(head);

    const pair = document.createElement('div');
    pair.className = 'stage-pair';

    const notes = computeNotes(spec.window);
    const runtime: SampleRuntime = {
      spec,
      notes,
      selectedPaneId: null,
      slots: [],
    };

    for (const size of sizes) {
      const box = document.createElement('div');
      box.className = 'stage-box';

      const label = document.createElement('div');
      label.className = 'stage-label';
      label.textContent = `${size} × ${size} px`;

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const layout = windowLayout(size, size);
      canvas.addEventListener('click', (ev) => {
        const rect = canvas.getBoundingClientRect();
        const px = ev.clientX - rect.left;
        const py = ev.clientY - rect.top;
        const hitId = hitTestPane(spec.window.panes, layout, px, py);
        runtime.selectedPaneId = runtime.selectedPaneId === hitId ? null : hitId;
      });

      box.appendChild(label);
      box.appendChild(canvas);
      pair.appendChild(box);
      runtime.slots.push({ size, canvas, ctx, layout });
    }

    card.appendChild(pair);
    container.appendChild(card);
    runtimes.push(runtime);
  }

  let playing = true;
  let elapsedSec = 0;
  let lastTimestamp = performance.now();
  let avgFrameMs = 0;

  togglePlayBtn.addEventListener('click', () => {
    playing = !playing;
    togglePlayBtn.textContent = playing ? 'Pause Ray' : 'Resume Ray';
    togglePlayBtn.classList.toggle('active', playing);
    lastTimestamp = performance.now();
  });

  showSelectionBox.addEventListener('change', () => {
    for (const rt of runtimes) {
      rt.selectedPaneId =
        showSelectionBox.checked && rt.spec.window.panes.length > 0
          ? rt.spec.window.panes[0].id
          : null;
    }
  });

  const frame = (now: number) => {
    const dt = Math.min(0.1, Math.max(0, (now - lastTimestamp) / 1000));
    lastTimestamp = now;
    if (playing) {
      elapsedSec += dt;
    }

    const reducedMotion = reducedMotionBox.checked;
    const bandPulse = bandPulseBox.checked ? syntheticBandPulse(now / 1000) : undefined;
    const t0 = performance.now();

    for (let r = 0; r < runtimes.length; r++) {
      const rt = runtimes[r];
      const period = periodFor(rt.spec.window.groove);
      const t = wrapPhase(elapsedSec, period);
      const rayPos = t / period;
      const hits = computeHitsFromNotes(rt.notes, period, t);

      for (let s = 0; s < rt.slots.length; s++) {
        const slot = rt.slots[s];
        drawWindow(slot.ctx, rt.spec.window, {
          width: slot.size,
          height: slot.size,
          hits,
          rayPos,
          selectedPaneId: rt.selectedPaneId,
          reducedMotion,
          bandPulse,
        });
      }
    }

    const renderMs = performance.now() - t0;
    avgFrameMs = avgFrameMs === 0 ? renderMs : avgFrameMs * 0.9 + renderMs * 0.1;
    perfReadout.textContent = `${avgFrameMs.toFixed(2)} ms / 6 canvases (${(avgFrameMs / 6).toFixed(2)} ms avg)`;

    requestAnimationFrame(frame);
  };

  requestAnimationFrame(frame);
}

initRenderLab();
