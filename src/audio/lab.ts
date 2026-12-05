import { computeAll } from '../band';
import { chordFor } from '../engine';
import {
  BPM_MAX,
  BPM_MIN,
  CHORD_STYLE_IDS,
  STYLES,
  STYLE_IDS,
  defaultGroove,
  periodFor,
  withGroove,
} from '../groove';
import type { ChordStyleId, GlassWindow, Groove, Pane, Richness, StyleId } from '../types';
import { createAudioEngineWithLabControls } from './engine';
import { clamp } from './math';
import { runAudioSelfTest } from './offline';
import { MAX_VOICES } from './scheduler';

export type ReferenceWindow = {
  id: string;
  title: string;
  listenCue: string;
  window: GlassWindow;
};

function rectPane(id: string, colorId: string, x: number, y: number, w: number, h: number): Pane {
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

function concavePane(
  id: string,
  colorId: string,
  x: number,
  y: number,
  w: number,
  h: number,
): Pane {
  // Simple C-shaped concave polygon opening left with staggered prongs so angle=0 sweeps two branches.
  return {
    id,
    colorId,
    points: [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x: x + 0.25 * w, y: y + h },
      { x: x + 0.25 * w, y: y + 0.7 * h },
      { x: x + 0.62 * w, y: y + 0.7 * h },
      { x: x + 0.62 * w, y: y + 0.3 * h },
      { x, y: y + 0.3 * h },
    ],
  };
}

function makeWindowWithGroove(
  base: Omit<GlassWindow, 'groove' | 'ray'>,
  style: StyleId,
  angle = 0,
  overrides?: Partial<Groove>,
): GlassWindow {
  const groove: Groove = { ...defaultGroove(style), ...overrides };
  return {
    ...base,
    groove,
    ray: { periodSec: periodFor(groove), angle },
  };
}

export const REFERENCE_WINDOWS: readonly ReferenceWindow[] = [
  {
    id: 'lofi-ii-v-i-vi',
    title: '1. Lo-fi ii–V–I–vi (C Major)',
    listenCue:
      'Lo-fi 82 BPM groove with chords, Rhodes arp, sub + harmonic bass, and swung drums. Check kick punch, audible bass on laptop/phone speakers, and bar-quantized layer toggles + Drop.',
    window: makeWindowWithGroove(
      {
        version: 1,
        scale: 'major',
        root: 60,
        richness: 'ninth',
        panes: [
          rectPane('p1-ii', 'c1', 0.04, 0.25, 0.21, 0.5),
          rectPane('p1-v', 'c4', 0.27, 0.25, 0.21, 0.5),
          rectPane('p1-i', 'c0', 0.5, 0.25, 0.21, 0.5),
          rectPane('p1-vi', 'c5', 0.73, 0.25, 0.21, 0.5),
        ],
      },
      'lofi',
    ),
  },
  {
    id: 'house-ii-v-i-contrast',
    title: '2. House 4-on-the-Floor (C Major)',
    listenCue:
      'House 122 BPM groove: four-on-the-floor kick, clap on 2 & 4, open hat offbeats, offbeat bass, and subtle chord ducking. Test Drop and Bass check A/B.',
    window: makeWindowWithGroove(
      {
        version: 1,
        scale: 'major',
        root: 60,
        richness: 'seventh',
        panes: [
          rectPane('p2-low-ii', 'c1', 0.04, 0.66, 0.13, 0.28),
          rectPane('p2-low-v', 'c4', 0.19, 0.66, 0.13, 0.28),
          rectPane('p2-low-i', 'c0', 0.34, 0.66, 0.13, 0.28),
          rectPane('p2-hi-ii', 'c1', 0.52, 0.06, 0.13, 0.24),
          rectPane('p2-hi-v', 'c4', 0.67, 0.06, 0.13, 0.24),
          rectPane('p2-hi-i', 'c0', 0.82, 0.06, 0.13, 0.24),
        ],
      },
      'house',
    ),
  },
  {
    id: 'minor-modal-flavour',
    title: '3. i–v–bIII–bVII (A Minor · Lo-fi)',
    listenCue:
      'A minor progression laid left to right using c0, c4, c2, c6. Check Rhodes FM tine, pad lowpass, and sub-bass tracking across chord changes.',
    window: makeWindowWithGroove(
      {
        version: 1,
        scale: 'minor',
        root: 57,
        richness: 'seventh',
        panes: [
          rectPane('p3-1', 'c0', 0.04, 0.24, 0.21, 0.52),
          rectPane('p3-2', 'c4', 0.27, 0.24, 0.21, 0.52),
          rectPane('p3-3', 'c2', 0.5, 0.24, 0.21, 0.52),
          rectPane('p3-4', 'c6', 0.73, 0.24, 0.21, 0.52),
        ],
      },
      'lofi',
      0,
      { feel: 1 },
    ),
  },
  {
    id: 'dorian-vamp',
    title: '4. Dorian Vamp (D Dorian · 2-Bar House)',
    listenCue:
      '2-bar loop in D Dorian (c0–c3). Switch between 2 and 4 bars or drag BPM 60..160 while playing to verify zero-jump re-anchoring.',
    window: makeWindowWithGroove(
      {
        version: 1,
        scale: 'dorian',
        root: 62,
        richness: 'seventh',
        panes: [
          rectPane('p4-1', 'c0', 0.04, 0.34, 0.2, 0.44),
          rectPane('p4-2', 'c3', 0.27, 0.28, 0.2, 0.44),
          rectPane('p4-3', 'c0', 0.5, 0.2, 0.2, 0.44),
          rectPane('p4-4', 'c3', 0.73, 0.14, 0.2, 0.44),
        ],
      },
      'house',
      0,
      { bars: 2 },
    ),
  },
  {
    id: 'dense-12-concave',
    title: '5. Dense 12-Pane Cathedral (C Lydian, 2 Concave)',
    listenCue:
      'Stress-tests the 40-voice cap (24 chords+arp / 2 mono bass / 14 drums), kick/bass never-steal protection, and 15 ms drum vs 60 ms chord retrigger guards.',
    window: makeWindowWithGroove(
      {
        version: 1,
        scale: 'lydian',
        root: 60,
        richness: 'seventh',
        panes: [
          rectPane('p5-01', 'c0', 0.03, 0.14, 0.12, 0.36),
          rectPane('p5-02', 'c1', 0.08, 0.56, 0.11, 0.32),
          concavePane('p5-03', 'c2', 0.16, 0.12, 0.16, 0.38),
          rectPane('p5-04', 'c3', 0.24, 0.58, 0.12, 0.3),
          rectPane('p5-05', 'c4', 0.34, 0.16, 0.12, 0.32),
          rectPane('p5-06', 'c5', 0.43, 0.52, 0.12, 0.34),
          concavePane('p5-07', 'c6', 0.52, 0.14, 0.16, 0.38),
          rectPane('p5-08', 'c7', 0.61, 0.58, 0.12, 0.28),
          rectPane('p5-09', 'c0', 0.7, 0.18, 0.12, 0.34),
          rectPane('p5-10', 'c4', 0.76, 0.56, 0.11, 0.3),
          rectPane('p5-11', 'c3', 0.83, 0.14, 0.12, 0.34),
          rectPane('p5-12', 'c7', 0.88, 0.54, 0.1, 0.32),
        ],
      },
      'lofi',
    ),
  },
];

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing lab element #${id}`);
  return el as T;
}

const CHORD_STYLE_LABELS: Readonly<Record<ChordStyleId, string>> = {
  block: 'Block',
  arpUp: 'Arp up',
  upDown: 'Up-down',
  outsideIn: 'Outside-in',
  broken: 'Broken',
};

function initLab(): void {
  const windowSelect = byId<HTMLSelectElement>('window-select');
  const richnessSelect = byId<HTMLSelectElement>('richness-select');
  const playBtn = byId<HTMLButtonElement>('play-btn');
  const muteBtn = byId<HTMLButtonElement>('mute-btn');
  const bassCheckBtn = byId<HTMLButtonElement>('bass-check-btn');

  const previewPadBtn = byId<HTMLButtonElement>('preview-pad');
  const previewPluckBtn = byId<HTMLButtonElement>('preview-pluck');
  const previewBellBtn = byId<HTMLButtonElement>('preview-bell');
  const previewRhodesBtn = byId<HTMLButtonElement>('preview-rhodes');
  const previewKickBtn = byId<HTMLButtonElement>('preview-kick');
  const previewSnareBtn = byId<HTMLButtonElement>('preview-snare');
  const previewClapBtn = byId<HTMLButtonElement>('preview-clap');
  const previewHatBtn = byId<HTMLButtonElement>('preview-hat');
  const previewSubBtn = byId<HTMLButtonElement>('preview-sub');

  const styleSelect = byId<HTMLSelectElement>('style-select');
  const chordStyleSelect = byId<HTMLSelectElement>('chord-style-select');
  const bars2Btn = byId<HTMLButtonElement>('bars-2');
  const bars4Btn = byId<HTMLButtonElement>('bars-4');
  const feelPrevBtn = byId<HTMLButtonElement>('feel-prev');
  const feelNextBtn = byId<HTMLButtonElement>('feel-next');
  const feelNameEl = byId<HTMLElement>('feel-name');
  const dropBtn = byId<HTMLButtonElement>('drop-btn');
  const bpmSlider = byId<HTMLInputElement>('bpm-slider');
  const bpmVal = byId<HTMLElement>('bpm-val');

  const layerChordsBtn = byId<HTMLButtonElement>('layer-chords');
  const layerArpBtn = byId<HTMLButtonElement>('layer-arp');
  const layerBassBtn = byId<HTMLButtonElement>('layer-bass');
  const layerDrumsBtn = byId<HTMLButtonElement>('layer-drums');

  const padSlider = byId<HTMLInputElement>('gain-pad');
  const pluckSlider = byId<HTMLInputElement>('gain-pluck');
  const bellSlider = byId<HTMLInputElement>('gain-bell');
  const rhodesSlider = byId<HTMLInputElement>('gain-rhodes');
  const subSlider = byId<HTMLInputElement>('gain-sub');
  const kickSlider = byId<HTMLInputElement>('gain-kick');
  const wetSlider = byId<HTMLInputElement>('reverb-wet');

  const padVal = byId<HTMLElement>('gain-pad-val');
  const pluckVal = byId<HTMLElement>('gain-pluck-val');
  const bellVal = byId<HTMLElement>('gain-bell-val');
  const rhodesVal = byId<HTMLElement>('gain-rhodes-val');
  const subVal = byId<HTMLElement>('gain-sub-val');
  const kickVal = byId<HTMLElement>('gain-kick-val');
  const wetVal = byId<HTMLElement>('reverb-wet-val');

  const masterMeter = byId<HTMLElement>('master-meter');
  const masterDb = byId<HTMLElement>('master-db');
  const phaseMeter = byId<HTMLElement>('phase-meter');
  const phaseVal = byId<HTMLElement>('phase-val');
  const windowMeta = byId<HTMLElement>('window-meta');
  const pulseMeta = byId<HTMLElement>('pulse-meta');
  const voiceCount = byId<HTMLElement>('voice-count');
  const listenNotes = byId<HTMLElement>('listen-notes');
  const selfTestBtn = byId<HTMLButtonElement>('selftest-btn');
  const selfTestStatus = byId<HTMLElement>('selftest-status');
  const selfTestBody = byId<HTMLElement>('selftest-body');

  for (let i = 0; i < REFERENCE_WINDOWS.length; i++) {
    const opt = document.createElement('option');
    opt.value = REFERENCE_WINDOWS[i].id;
    opt.textContent = REFERENCE_WINDOWS[i].title;
    windowSelect.appendChild(opt);
  }

  for (let i = 0; i < STYLE_IDS.length; i++) {
    const id = STYLE_IDS[i];
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = STYLES[id].name;
    styleSelect.appendChild(opt);
  }

  for (let i = 0; i < CHORD_STYLE_IDS.length; i++) {
    const id = CHORD_STYLE_IDS[i];
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = CHORD_STYLE_LABELS[id];
    chordStyleSelect.appendChild(opt);
  }

  const engine = createAudioEngineWithLabControls({
    computeNotes: computeAll,
  });

  let selected = REFERENCE_WINDOWS[0];
  let currentRichness: Richness = (richnessSelect.value as Richness) || 'seventh';
  let currentWindow: GlassWindow = {
    ...selected.window,
    richness: currentRichness,
    groove: { ...selected.window.groove, layers: { ...selected.window.groove.layers } },
    ray: { ...selected.window.ray },
  };
  let isPlaying = false;
  let isMuted = false;
  let bassCheckBypass = false;

  const syncGrooveControls = () => {
    const g = currentWindow.groove;
    styleSelect.value = g.style;
    chordStyleSelect.value = g.chordStyle;
    bpmSlider.min = String(BPM_MIN);
    bpmSlider.max = String(BPM_MAX);
    bpmSlider.value = String(g.bpm);
    bpmVal.textContent = `${g.bpm} BPM`;
    bars2Btn.classList.toggle('active', g.bars === 2);
    bars4Btn.classList.toggle('active', g.bars === 4);
    feelNameEl.textContent = STYLES[g.style].feels[g.feel];
    layerChordsBtn.classList.toggle('active', g.layers.chords);
    layerArpBtn.classList.toggle('active', g.layers.arp);
    layerBassBtn.classList.toggle('active', g.layers.bass);
    layerDrumsBtn.classList.toggle('active', g.layers.drums);
  };

  const syncWindowDetails = () => {
    const notes = computeAll(currentWindow);
    const progressionPreview = currentWindow.panes
      .slice(0, 6)
      .map((p) => chordFor(currentWindow, p.colorId).symbol)
      .join(' – ');
    const suffix = currentWindow.panes.length > 6 ? ' …' : '';
    windowMeta.textContent = `${currentWindow.scale.toUpperCase()} (${currentWindow.richness}) · ${currentWindow.panes.length} panes · ${notes.length} events · ${progressionPreview}${suffix}`;
    listenNotes.innerHTML = `<strong>What to listen for:</strong> ${selected.listenCue}`;
    syncGrooveControls();
  };

  const applyGrooveUpdate = (nextGroove: Groove) => {
    currentWindow = withGroove(currentWindow, nextGroove);
    syncWindowDetails();
    if (isPlaying) {
      engine.update(currentWindow);
    }
  };

  syncWindowDetails();

  windowSelect.addEventListener('change', () => {
    const found = REFERENCE_WINDOWS.find((w) => w.id === windowSelect.value);
    if (!found) return;
    selected = found;
    currentWindow = withGroove(
      {
        ...found.window,
        richness: currentRichness,
      },
      found.window.groove,
    );
    syncWindowDetails();
    if (isPlaying) {
      engine.update(currentWindow);
    }
  });

  richnessSelect.addEventListener('change', () => {
    currentRichness = richnessSelect.value as Richness;
    currentWindow = {
      ...currentWindow,
      richness: currentRichness,
    };
    syncWindowDetails();
    if (isPlaying) {
      engine.update(currentWindow);
    }
  });

  styleSelect.addEventListener('change', () => {
    const style = styleSelect.value as StyleId;
    const meta = STYLES[style];
    applyGrooveUpdate({
      ...currentWindow.groove,
      style,
      bpm: meta.bpm,
      chordStyle: meta.chordStyle,
      feel: 0,
    });
  });

  chordStyleSelect.addEventListener('change', () => {
    applyGrooveUpdate({
      ...currentWindow.groove,
      chordStyle: chordStyleSelect.value as ChordStyleId,
    });
  });

  bpmSlider.addEventListener('input', () => {
    const bpm = Number(bpmSlider.value);
    applyGrooveUpdate({ ...currentWindow.groove, bpm });
  });

  bars2Btn.addEventListener('click', () => {
    applyGrooveUpdate({ ...currentWindow.groove, bars: 2 });
  });

  bars4Btn.addEventListener('click', () => {
    applyGrooveUpdate({ ...currentWindow.groove, bars: 4 });
  });

  feelPrevBtn.addEventListener('click', () => {
    const feel = ((currentWindow.groove.feel + 3) % 4) as 0 | 1 | 2 | 3;
    applyGrooveUpdate({ ...currentWindow.groove, feel });
  });

  feelNextBtn.addEventListener('click', () => {
    const feel = ((currentWindow.groove.feel + 1) % 4) as 0 | 1 | 2 | 3;
    applyGrooveUpdate({ ...currentWindow.groove, feel });
  });

  const wireLayerBtn = (btn: HTMLButtonElement, key: keyof Groove['layers']) => {
    btn.addEventListener('click', () => {
      const nextLayers = {
        ...currentWindow.groove.layers,
        [key]: !currentWindow.groove.layers[key],
      };
      applyGrooveUpdate({ ...currentWindow.groove, layers: nextLayers });
    });
  };
  wireLayerBtn(layerChordsBtn, 'chords');
  wireLayerBtn(layerArpBtn, 'arp');
  wireLayerBtn(layerBassBtn, 'bass');
  wireLayerBtn(layerDrumsBtn, 'drums');

  dropBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.drop();
  });

  playBtn.addEventListener('click', async () => {
    await engine.unlock();
    if (isPlaying) {
      engine.stop();
      isPlaying = false;
      playBtn.textContent = 'Play';
      playBtn.classList.remove('active');
    } else {
      engine.start(currentWindow);
      isPlaying = true;
      playBtn.textContent = 'Stop';
      playBtn.classList.add('active');
    }
  });

  muteBtn.addEventListener('click', async () => {
    await engine.unlock();
    isMuted = !isMuted;
    engine.setMuted(isMuted);
    muteBtn.textContent = isMuted ? 'Mute: On' : 'Mute: Off';
    muteBtn.classList.toggle('active', isMuted);
  });

  bassCheckBtn.addEventListener('click', async () => {
    await engine.unlock();
    bassCheckBypass = !bassCheckBypass;
    engine.setBassFilterBypass(bassCheckBypass);
    bassCheckBtn.textContent = bassCheckBypass
      ? 'Bass check (EQ bypass): On'
      : 'Bass check (EQ bypass): Off';
    bassCheckBtn.classList.toggle('active', bassCheckBypass);
  });

  previewPadBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(55, 'pad', 0.8);
  });
  previewPluckBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(60, 'pluck', 0.8);
  });
  previewBellBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(72, 'bell', 0.8);
  });
  previewRhodesBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(64, 'rhodes', 0.8);
  });
  previewKickBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(36, 'kick', 0.9);
  });
  previewSnareBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(38, 'snare', 0.85);
  });
  previewClapBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(39, 'clap', 0.85);
  });
  previewHatBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(42, 'hat', 0.75);
  });
  previewSubBtn.addEventListener('click', async () => {
    await engine.unlock();
    engine.preview(36, 'sub', 0.85);
  });

  const wireGainSlider = (
    slider: HTMLInputElement,
    valEl: HTMLElement,
    voice: 'pad' | 'pluck' | 'bell' | 'rhodes' | 'sub' | 'kick',
  ) => {
    slider.addEventListener('input', () => {
      const val = Number(slider.value);
      valEl.textContent = `${Math.round(val * 100)}%`;
      engine.setVoiceGain(voice, val);
    });
  };
  wireGainSlider(padSlider, padVal, 'pad');
  wireGainSlider(pluckSlider, pluckVal, 'pluck');
  wireGainSlider(bellSlider, bellVal, 'bell');
  wireGainSlider(rhodesSlider, rhodesVal, 'rhodes');
  wireGainSlider(subSlider, subVal, 'sub');
  wireGainSlider(kickSlider, kickVal, 'kick');

  wetSlider.addEventListener('input', () => {
    const val = Number(wetSlider.value);
    wetVal.textContent = `${val.toFixed(2)}×`;
    engine.setReverbWet(val);
  });

  selfTestBtn.addEventListener('click', async () => {
    selfTestBtn.disabled = true;
    selfTestStatus.textContent = 'Rendering Lo-fi, House & Dense 12-Pane windows with OfflineAudioContext...';
    selfTestBody.innerHTML = '';

    try {
      const targetWindows = [
        REFERENCE_WINDOWS[0],
        REFERENCE_WINDOWS[1],
        REFERENCE_WINDOWS[4],
      ].map((w) => ({
        title: w.title,
        window: { ...w.window, richness: currentRichness },
      }));

      const report = await runAudioSelfTest(targetWindows, computeAll, 8, 44100);
      selfTestStatus.textContent = `${report.pass ? 'ALL PASSED' : 'FAILURES DETECTED'} in ${report.elapsedMs} ms`;

      for (let i = 0; i < report.results.length; i++) {
        const res = report.results[i];
        for (let j = 0; j < res.checks.length; j++) {
          const chk = res.checks[j];
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td>${j === 0 ? res.title : ''}</td>
            <td>${chk.name}</td>
            <td><span class="badge ${chk.pass ? 'pass' : 'fail'}">${chk.pass ? 'PASS' : 'FAIL'}</span></td>
            <td class="mono" style="text-align:left">${chk.detail}</td>
          `;
          selfTestBody.appendChild(tr);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      selfTestStatus.textContent = `Error running self-test: ${msg}`;
    } finally {
      selfTestBtn.disabled = false;
    }
  });

  const refreshMeters = () => {
    const peak = engine.getMasterPeak();
    const pct = clamp(peak * 100, 0, 100);
    masterMeter.style.width = `${pct.toFixed(1)}%`;
    masterDb.textContent = peak > 1e-5 ? `${(20 * Math.log10(peak)).toFixed(1)} dB` : '-inf dB';

    const p = isPlaying ? engine.phase() : 0;
    const period = Math.max(0.1, periodFor(currentWindow.groove));
    const frac = clamp((p / period) * 100, 0, 100);
    phaseMeter.style.width = `${frac.toFixed(1)}%`;
    phaseVal.textContent = `${p.toFixed(2)} / ${period.toFixed(1)}s`;
    voiceCount.textContent = `Voices: ${engine.getActiveVoiceCount()} / ${MAX_VOICES}`;

    const pulse = engine.bandPulse();
    pulseMeta.textContent = `Pulse K:${pulse.kick.toFixed(2)} B:${pulse.bass.toFixed(2)} H:${pulse.hat.toFixed(2)}`;

    requestAnimationFrame(refreshMeters);
  };
  requestAnimationFrame(refreshMeters);
}

if (typeof document !== 'undefined' && document.getElementById('window-select')) {
  initLab();
}
