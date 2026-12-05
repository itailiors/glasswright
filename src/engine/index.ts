import { slotSec, snapToStep, snapToStepIndex } from '../band/time';
import { BPM_MAX, BPM_MIN, STYLE_IDS, normalizeGroove, periodFor } from '../groove';
import { colorById } from '../palette';
import type {
  ChordHit,
  ComputeChordHits,
  ComputeNotes,
  GlassWindow,
  Groove,
  LitAt,
  NoteEvent,
  Point,
  RayHit,
  VoiceId,
} from '../types';
import { chordFor } from './chords';
import {
  EPS,
  maxUnitSquareChord,
  polygonArea,
  polygonCentroid,
  sweepSpan,
  validatePane,
  type SweepSpan,
} from './geometry';
import { isRichness, isScaleId, normalizePitchClass } from './modes';
import { ROOT_MIN_MIDI, voiceChord } from './voicing';

export * from './geometry';
export * from './modes';
export * from './chords';
export * from './voicing';
export * from './reharm';

export const MAX_WINDOW_PANES = 40;
export const CLUSTER_WINDOW_SEC = 0.012;
export const STRUM_STEP_SEC = 0.008;

type CrossingSpan = {
  startS: number;
  maxChord: number;
};

type SlabEntry = {
  rightStart: number;
  rightEnd: number;
  crossings: Set<CrossingSpan>;
};

type InternalChordHit = {
  paneId: string;
  timeSec: number;
  stepIndex: number;
  durationSec: number;
  hitVelocity: number;
  voice: VoiceId;
  chordSymbol: string;
  pitchClasses: number[];
  midis: number[];
  rootMidi: number;
  area: number;
  z: number;
};

/** Normalizes `t` into `[0, periodSec)`. */
export function wrapPhase(t: number, periodSec: number): number {
  const r = ((t % periodSec) + periodSec) % periodSec;
  return r >= periodSec ? 0 : r;
}

function grooveIsValid(g: unknown): g is Groove {
  if (typeof g !== 'object' || g === null) return false;
  const raw = g as Record<string, unknown>;
  if (typeof raw.layers !== 'object' || raw.layers === null) return false;
  const l = raw.layers as Record<string, unknown>;
  const norm = normalizeGroove(g);
  return (
    raw.style === norm.style &&
    raw.bpm === norm.bpm &&
    raw.bars === norm.bars &&
    raw.chordStyle === norm.chordStyle &&
    raw.feel === norm.feel &&
    raw.humanize === norm.humanize &&
    l.chords === norm.layers.chords &&
    l.arp === norm.layers.arp &&
    l.bass === norm.layers.bass &&
    l.drums === norm.layers.drums
  );
}

function hasUsableGroove(win: GlassWindow): boolean {
  const g = win?.groove;
  if (!g || typeof g !== 'object') return false;
  return (
    STYLE_IDS.includes(g.style) &&
    typeof g.bpm === 'number' &&
    Number.isFinite(g.bpm) &&
    g.bpm >= BPM_MIN &&
    g.bpm <= BPM_MAX &&
    (g.bars === 2 || g.bars === 4)
  );
}

/** Checks that the window version, groove, ray, scale, richness, root, pane count (<= 40), and all panes are valid. */
export function windowIsValid(win: GlassWindow): boolean {
  if (!win || win.version !== 1) return false;
  if (!Array.isArray(win.panes) || win.panes.length > MAX_WINDOW_PANES) return false;
  if (!isScaleId(win.scale)) return false;
  if (!isRichness(win.richness)) return false;
  if (!Number.isFinite(win.root)) return false;
  if (!grooveIsValid(win.groove)) return false;
  if (!win.ray || !Number.isFinite(win.ray.periodSec) || win.ray.periodSec <= 0) return false;
  if (!Number.isFinite(win.ray.angle)) return false;

  for (let i = 0; i < win.panes.length; i++) {
    const pane = win.panes[i];
    if (!pane || typeof pane.id !== 'string' || !colorById(pane.colorId)) return false;
    if (!validatePane(pane.points)) return false;
  }
  return true;
}

/**
 * Finds each contiguous crossing of a polygon over `[spanInfo.sMin, spanInfo.sMax]`
 * using exact critical-s slab continuity so concave panes yield one event per branch entry.
 */
function findPaneCrossings(points: readonly Point[], spanInfo: SweepSpan): CrossingSpan[] {
  const n = points.length;
  const { sMin, sMax, dir, perp } = spanInfo;

  const sv = new Array<number>(n);
  const uv = new Array<number>(n);
  const criticalS: number[] = [sMin, sMax];

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const sVal = p.x * dir.x + p.y * dir.y;
    sv[i] = sVal;
    uv[i] = p.x * perp.x + p.y * perp.y;
    if (sVal > sMin + EPS && sVal < sMax - EPS) {
      criticalS.push(sVal);
    }
  }

  criticalS.sort((a, b) => a - b);
  const uniqueS: number[] = [criticalS[0]];
  for (let i = 1; i < criticalS.length; i++) {
    if (criticalS[i] - uniqueS[uniqueS.length - 1] > EPS) {
      uniqueS.push(criticalS[i]);
    }
  }

  const allCrossings: CrossingSpan[] = [];
  let activeSlabs: SlabEntry[] = [];

  for (let k = 0; k < uniqueS.length - 1; k++) {
    const sA = uniqueS[k];
    const sB = uniqueS[k + 1];
    if (sB - sA <= EPS) continue;

    const sMid = 0.5 * (sA + sB);
    const edgeCrossings: Array<{ uLeft: number; uMid: number; uRight: number }> = [];

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const si = sv[i];
      const sj = sv[j];
      if ((si <= sMid && sj > sMid) || (sj <= sMid && si > sMid)) {
        const denom = sj - si;
        const uLeft = uv[i] + ((sA - si) / denom) * (uv[j] - uv[i]);
        const uMid = uv[i] + ((sMid - si) / denom) * (uv[j] - uv[i]);
        const uRight = uv[i] + ((sB - si) / denom) * (uv[j] - uv[i]);
        edgeCrossings.push({ uLeft, uMid, uRight });
      }
    }

    edgeCrossings.sort((a, b) => a.uMid - b.uMid);

    const nextSlabs: SlabEntry[] = [];
    const pairCount = Math.floor(edgeCrossings.length / 2);

    for (let pIdx = 0; pIdx < pairCount; pIdx++) {
      const e0 = edgeCrossings[pIdx * 2];
      const e1 = edgeCrossings[pIdx * 2 + 1];

      const jL0 = Math.min(e0.uLeft, e1.uLeft);
      const jL1 = Math.max(e0.uLeft, e1.uLeft);
      const jR0 = Math.min(e0.uRight, e1.uRight);
      const jR1 = Math.max(e0.uRight, e1.uRight);
      const slabMaxChord = Math.max(jL1 - jL0, jR1 - jR0);

      const matchedCrossings = new Set<CrossingSpan>();
      for (let prevIdx = 0; prevIdx < activeSlabs.length; prevIdx++) {
        const prev = activeSlabs[prevIdx];
        if (Math.min(prev.rightEnd, jL1) > Math.max(prev.rightStart, jL0) + EPS) {
          for (const c of prev.crossings) {
            matchedCrossings.add(c);
          }
        }
      }

      if (matchedCrossings.size === 0) {
        const crossing: CrossingSpan = { startS: sA, maxChord: slabMaxChord };
        allCrossings.push(crossing);
        matchedCrossings.add(crossing);
      } else {
        for (const c of matchedCrossings) {
          if (slabMaxChord > c.maxChord) {
            c.maxChord = slabMaxChord;
          }
        }
      }

      nextSlabs.push({
        rightStart: jR0,
        rightEnd: jR1,
        crossings: matchedCrossings,
      });
    }

    activeSlabs = nextSlabs;
  }

  return allCrossings;
}

function cmpPaneId(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function cmpMidiPane(a: NoteEvent, b: NoteEvent): number {
  if (a.midi !== b.midi) return a.midi - b.midi;
  return cmpPaneId(a.paneId, b.paneId);
}

function resolveRootMidi(midis: readonly number[], rootPc: number): number {
  for (let i = 0; i < midis.length; i++) {
    if (normalizePitchClass(midis[i]) === rootPc) {
      return midis[i];
    }
  }
  return ROOT_MIN_MIDI + ((rootPc - (ROOT_MIN_MIDI % 12) + 12) % 12);
}

function collectInternalChordHits(win: GlassWindow): InternalChordHit[] {
  if (
    !win ||
    !hasUsableGroove(win) ||
    !win.ray ||
    !Number.isFinite(win.ray.angle) ||
    !Number.isFinite(win.root) ||
    !isScaleId(win.scale) ||
    !isRichness(win.richness)
  ) {
    return [];
  }

  const periodSec = periodFor(win.groove);
  const spanInfo = sweepSpan(win.ray.angle);
  const maxChordNorm = maxUnitSquareChord(win.ray.angle);
  const maxDuration = Math.min(3.2, 0.9 * periodSec);
  const chordHits: InternalChordHit[] = [];

  for (let z = 0; z < win.panes.length; z++) {
    const pane = win.panes[z];
    const color = colorById(pane.colorId);
    if (!color) continue;
    if (!validatePane(pane.points)) continue;

    const area = polygonArea(pane.points);
    const centroid = polygonCentroid(pane.points);
    const durationSec = Math.min(maxDuration, Math.max(0.4, 0.35 + 2.6 * Math.sqrt(area)));

    const chord = chordFor(win, pane.colorId);
    const midis = voiceChord(chord.pitchClasses, win.richness, centroid.y);
    if (midis.length === 0) continue;

    const rootPc = normalizePitchClass(chord.pitchClasses[0] ?? 0);
    const rootMidi = resolveRootMidi(midis, rootPc);
    const crossings = findPaneCrossings(pane.points, spanInfo);

    for (let c = 0; c < crossings.length; c++) {
      const { startS, maxChord } = crossings[c];
      const rawTimeSec = wrapPhase(((startS - spanInfo.sMin) / spanInfo.span) * periodSec, periodSec);
      const stepIndex = snapToStepIndex(win.groove, rawTimeSec);
      const timeSec = snapToStep(win.groove, rawTimeSec);
      const rawVel = 0.35 + 0.57 * (maxChord / maxChordNorm);
      const hitVelocity = Math.min(0.92, Math.max(0.35, rawVel));

      chordHits.push({
        paneId: pane.id,
        timeSec,
        stepIndex,
        durationSec,
        hitVelocity,
        voice: color.voice,
        chordSymbol: chord.symbol,
        pitchClasses: chord.pitchClasses,
        midis,
        rootMidi,
        area,
        z,
      });
    }
  }

  return chordHits;
}

/**
 * Computes one quantized ChordHit per pane crossing (before strum), deduping same-16th-step hits
 * deterministically by keeping the top z-index pane. Pure & deterministic.
 */
export const computeChordHits: ComputeChordHits = (win) => {
  const hits = collectInternalChordHits(win);
  if (hits.length === 0) return [];

  const byStep = new Map<number, InternalChordHit>();
  for (let i = 0; i < hits.length; i++) {
    const hit = hits[i];
    const prev = byStep.get(hit.stepIndex);
    if (!prev || hit.z > prev.z || (hit.z === prev.z && hit.hitVelocity > prev.hitVelocity)) {
      byStep.set(hit.stepIndex, hit);
    }
  }

  const deduped: ChordHit[] = [];
  for (const hit of byStep.values()) {
    deduped.push({
      paneId: hit.paneId,
      timeSec: hit.timeSec,
      rootMidi: hit.rootMidi,
      pitchClasses: [...hit.pitchClasses],
      midis: [...hit.midis],
      area: hit.area,
      z: hit.z,
      symbol: hit.chordSymbol,
    });
  }

  deduped.sort((a, b) => a.timeSec - b.timeSec || a.z - b.z || cmpPaneId(a.paneId, b.paneId));
  return deduped;
};

/** Computes all chord-tone note events for one ray cycle, sorted by `timeSec`. Pure & deterministic. */
export const computeNotes: ComputeNotes = (win) => {
  const chordHits = collectInternalChordHits(win);
  if (chordHits.length === 0) return [];

  const periodSec = periodFor(win.groove);
  const slot = slotSec(win.groove);

  chordHits.sort(
    (a, b) =>
      a.timeSec - b.timeSec ||
      a.midis[0] - b.midis[0] ||
      cmpPaneId(a.paneId, b.paneId),
  );

  // Group chord hits whose start times fall within 12 ms into cross-pane clusters.
  const clusters: InternalChordHit[][] = [];
  let currentCluster: InternalChordHit[] = [chordHits[0]];
  let anchorTime = chordHits[0].timeSec;

  for (let i = 1; i < chordHits.length; i++) {
    const hit = chordHits[i];
    if (hit.timeSec - anchorTime <= CLUSTER_WINDOW_SEC + EPS) {
      currentCluster.push(hit);
    } else {
      clusters.push(currentCluster);
      currentCluster = [hit];
      anchorTime = hit.timeSec;
    }
  }
  clusters.push(currentCluster);

  // Merge across the cyclic period boundary if the first cluster falls within 12 ms of the last anchor.
  if (clusters.length > 1) {
    const lastCluster = clusters[clusters.length - 1];
    const firstCluster = clusters[0];
    const lastAnchor = lastCluster[0].timeSec;
    if (
      firstCluster.every(
        (hit) => wrapPhase(hit.timeSec - lastAnchor, periodSec) <= CLUSTER_WINDOW_SEC + EPS,
      )
    ) {
      lastCluster.push(...firstCluster);
      clusters.shift();
    }
  }

  const finalEvents: NoteEvent[] = [];
  for (let c = 0; c < clusters.length; c++) {
    const cluster = clusters[c];
    const paneIds = new Set<string>();
    for (let i = 0; i < cluster.length; i++) {
      paneIds.add(cluster[i].paneId);
    }
    const clusterScale = 1 / Math.sqrt(Math.max(1, paneIds.size));

    for (let h = 0; h < cluster.length; h++) {
      const hit = cluster[h];
      const nTones = hit.midis.length;
      const richnessScale = 1 / Math.sqrt(nTones / 3);
      const hitSlotIndex = Math.floor(hit.stepIndex / 8);
      const slotEnd = (hitSlotIndex + 1) * slot;
      const maxStrumSpan = Math.min(0.4 * slot, Math.max(0, slotEnd - hit.timeSec - 1e-6));
      const strumStep = nTones > 1 ? Math.min(STRUM_STEP_SEC, maxStrumSpan / (nTones - 1)) : 0;

      for (let t = 0; t < nTones; t++) {
        const toneWeight = t === 0 ? 1.0 : 0.85;
        const velocity = Math.min(1, Math.max(0, hit.hitVelocity * toneWeight * richnessScale * clusterScale));
        const timeSec = wrapPhase(hit.timeSec + t * strumStep, periodSec);

        finalEvents.push({
          paneId: hit.paneId,
          timeSec,
          durationSec: hit.durationSec,
          midi: hit.midis[t],
          velocity,
          voice: hit.voice,
          chord: hit.chordSymbol,
          layer: 'chords',
        });
      }
    }
  }

  finalEvents.sort((a, b) => a.timeSec - b.timeSec || cmpMidiPane(a, b));
  return finalEvents;
};

/** Returns active pane lighting intensities (> 0.01) at phase `t`, sorted by `paneId`. Pure & deterministic. */
export const litAt: LitAt = (win, t) => {
  if (!win || !hasUsableGroove(win) || !Number.isFinite(t)) {
    return [];
  }

  const periodSec = periodFor(win.groove);
  const tNorm = wrapPhase(t, periodSec);
  const events = computeNotes(win);
  if (events.length === 0) return [];

  const latestByPane = new Map<string, { dt: number; durationSec: number }>();

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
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

  hits.sort((a, b) => cmpPaneId(a.paneId, b.paneId));
  return hits;
};
