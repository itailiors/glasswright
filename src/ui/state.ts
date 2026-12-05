import { reharmDone, richnessLabels } from '../content';
import {
  MAX_PANE_POINTS,
  MAX_WINDOW_PANES,
  MIN_PANE_AREA,
  MIN_PANE_POINTS,
  chordFor,
  hasSelfIntersection,
  isRichness,
  isScaleId,
  polygonArea,
  reharm,
  substitutions,
  validatePane,
  windowIsValid,
} from '../engine';
import {
  defaultGroove,
  normalizeWindow,
  periodFor,
  withGroove,
} from '../groove';
import { PALETTE, colorById } from '../palette';
import type {
  Commission,
  GlassWindow,
  Groove,
  Pane,
  Point,
  Richness,
  ScaleId,
} from '../types';
import { describeGrooveChange } from './band';
import {
  DEFAULT_RICHNESS,
  DEFAULT_ROOT,
  DEFAULT_SCALE,
  SCALE_OPTIONS,
  formatMidiNote,
} from './constants';
import { clampPoint, normalizeAngle, translatePolygonClamped } from './geometry';

export { MAX_PERIOD_SEC } from '../groove';
export const MAX_HISTORY = 40;
export const MAX_PANES_GLOBAL = MAX_WINDOW_PANES;

export type ToolId = 'draw' | 'edit' | 'tint';
export type ReorderDirection = 'forward' | 'back' | 'front' | 'bottom';

export type EditorState = {
  present: GlassWindow;
  past: GlassWindow[];
  future: GlassWindow[];
  dragOrigin: GlassWindow | null;
  selectedPaneId: string | null;
  activeTool: ToolId;
  activeColorId: string;
  commission: Commission | null;
  commissionActive: boolean;
  lastError: string | null;
  errorSeq: number;
  lastAnnouncement: string | null;
  announcementSeq: number;
  nextPaneSeq: number;
};

export type EditorAction =
  | { type: 'ADD_PANE'; points: Point[]; colorId?: string; id?: string; select?: boolean }
  | { type: 'MOVE_PANE'; paneId: string; dx: number; dy: number; coalesce?: boolean }
  | {
      type: 'MOVE_VERTEX';
      paneId: string;
      vertexIndex: number;
      point: Point;
      coalesce?: boolean;
    }
  | { type: 'COMMIT_DRAG' }
  | { type: 'CANCEL_DRAG' }
  | { type: 'RECOLOUR_PANE'; paneId: string; colorId: string }
  | { type: 'DELETE_PANE'; paneId: string }
  | { type: 'REORDER_PANE'; paneId: string; direction: ReorderDirection }
  | { type: 'SET_SCALE'; scale: ScaleId }
  | { type: 'SET_ROOT'; root: number }
  | { type: 'SET_RICHNESS'; richness: Richness }
  | { type: 'REHARM'; seed: number }
  | { type: 'SET_RAY'; angle: number; coalesce?: boolean }
  | { type: 'SET_GROOVE'; groove: Groove; announcement?: string; coalesce?: boolean }
  | { type: 'REPLACE_WINDOW'; window: GlassWindow; clearHistory?: boolean }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'SELECT_PANE'; paneId: string | null }
  | { type: 'CYCLE_SELECTION'; direction: 1 | -1 }
  | { type: 'SET_TOOL'; tool: ToolId }
  | { type: 'SET_COLOR'; colorId: string }
  | { type: 'SET_COMMISSION'; commission: Commission | null }
  | { type: 'TOGGLE_COMMISSION_ACTIVE'; active?: boolean }
  | { type: 'CLEAR_ERROR' }
  | { type: 'ANNOUNCE'; message: string };

/** Pre-built 4-pane lo-fi ii9–V13–Imaj9–vi9 starter progression in C major with varied pane heights, leaving bottom-right open for onboarding. */
export function createStarterWindow(commission?: Commission | null): GlassWindow {
  const allowed = commission?.allowedColorIds?.length
    ? commission.allowedColorIds
    : PALETTE.map((c) => c.id);
  const pickColor = (preferred: string, fallbackIndex: number): string => {
    if (allowed.includes(preferred)) return preferred;
    return allowed[fallbackIndex % allowed.length] ?? 'c0';
  };

  const basePanes: Pane[] = [
    {
      id: 'starter-1',
      colorId: pickColor('c1', 0),
      points: [
        { x: 0.06, y: 0.64 },
        { x: 0.24, y: 0.60 },
        { x: 0.25, y: 0.90 },
        { x: 0.07, y: 0.92 },
      ],
    },
    {
      id: 'starter-2',
      colorId: pickColor('c4', 1),
      points: [
        { x: 0.28, y: 0.22 },
        { x: 0.48, y: 0.18 },
        { x: 0.46, y: 0.52 },
        { x: 0.27, y: 0.48 },
      ],
    },
    {
      id: 'starter-3',
      colorId: pickColor('c0', 2),
      points: [
        { x: 0.52, y: 0.40 },
        { x: 0.71, y: 0.36 },
        { x: 0.69, y: 0.70 },
        { x: 0.50, y: 0.72 },
      ],
    },
    {
      id: 'starter-4',
      colorId: pickColor('c5', 3),
      points: [
        { x: 0.74, y: 0.10 },
        { x: 0.94, y: 0.08 },
        { x: 0.92, y: 0.38 },
        { x: 0.73, y: 0.36 },
      ],
    },
  ];

  const maxPanes = commission ? Math.max(0, Math.min(4, commission.maxPanes)) : 4;
  const scale: ScaleId =
    commission && isScaleId(commission.scale) ? commission.scale : DEFAULT_SCALE;
  const root =
    commission && Number.isFinite(commission.root) ? Math.round(commission.root) : DEFAULT_ROOT;
  const groove = defaultGroove('lofi');

  return {
    version: 1,
    panes: basePanes.slice(0, maxPanes),
    scale,
    root,
    richness: DEFAULT_RICHNESS,
    groove,
    ray: { periodSec: periodFor(groove), angle: 0 },
  };
}

export function getEffectiveCommission(state: EditorState): Commission | null {
  return state.commission && state.commissionActive ? state.commission : null;
}

export function getPaneCap(state: EditorState): number {
  const effective = getEffectiveCommission(state);
  if (!effective) return MAX_PANES_GLOBAL;
  return Math.max(0, Math.min(MAX_PANES_GLOBAL, effective.maxPanes));
}

export function isColorAllowed(state: EditorState, colorId: string): boolean {
  if (!colorById(colorId)) return false;
  const effective = getEffectiveCommission(state);
  if (!effective) return true;
  return effective.allowedColorIds.includes(colorId);
}

function firstAllowedColorId(commission: Commission | null, preferred = 'c0'): string {
  if (!commission || commission.allowedColorIds.length === 0) return preferred;
  if (commission.allowedColorIds.includes(preferred)) return preferred;
  const valid = commission.allowedColorIds.find((id) => Boolean(colorById(id)));
  return valid ?? PALETTE[0].id;
}

function pushHistory(past: readonly GlassWindow[], snapshot: GlassWindow): GlassWindow[] {
  const next = past.concat(snapshot);
  if (next.length > MAX_HISTORY) {
    return next.slice(next.length - MAX_HISTORY);
  }
  return next;
}

function reject(state: EditorState, reason: string): EditorState {
  return {
    ...state,
    lastError: reason,
    errorSeq: state.errorSeq + 1,
    lastAnnouncement: reason,
    announcementSeq: state.announcementSeq + 1,
  };
}

function paneCountLabel(count: number): string {
  return count === 1 ? '1 pane' : `${count} panes`;
}

function announce(state: EditorState, message: string): EditorState {
  return {
    ...state,
    lastAnnouncement: message,
    announcementSeq: state.announcementSeq + 1,
  };
}

function selectedChordSuffix(win: GlassWindow, selectedPaneId: string | null): string {
  if (!selectedPaneId) return '';
  const pane = win.panes.find((p) => p.id === selectedPaneId);
  if (!pane) return '';
  const chord = chordFor(win, pane.colorId);
  return ` — ${chord.name} (${chord.symbol})`;
}

function commitChange(
  state: EditorState,
  nextWindow: GlassWindow,
  announcement?: string,
  extra?: Partial<EditorState>,
): EditorState {
  const nextState: EditorState = {
    ...state,
    ...extra,
    present: nextWindow,
    past: pushHistory(state.past, state.present),
    future: [],
    dragOrigin: null,
    lastError: null,
  };
  return announcement ? announce(nextState, announcement) : nextState;
}

function applyCoalescedChange(state: EditorState, nextWindow: GlassWindow): EditorState {
  return {
    ...state,
    present: nextWindow,
    dragOrigin: state.dragOrigin ?? state.present,
    lastError: null,
  };
}

function groovesEqual(a: Groove, b: Groove): boolean {
  return (
    a.style === b.style &&
    a.bpm === b.bpm &&
    a.bars === b.bars &&
    a.chordStyle === b.chordStyle &&
    a.feel === b.feel &&
    a.humanize === b.humanize &&
    a.layers.chords === b.layers.chords &&
    a.layers.arp === b.layers.arp &&
    a.layers.bass === b.layers.bass &&
    a.layers.drums === b.layers.drums
  );
}

function pointsEqual(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i].x - b[i].x) > 1e-9 || Math.abs(a[i].y - b[i].y) > 1e-9) {
      return false;
    }
  }
  return true;
}

function validateNewPointsReason(points: readonly Point[]): string | null {
  if (!Array.isArray(points) || points.length < MIN_PANE_POINTS) {
    return 'Need at least 3 corners';
  }
  if (points.length > MAX_PANE_POINTS) {
    return 'Too many corners';
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return 'Invalid corner';
    }
  }
  if (hasSelfIntersection(points)) {
    return 'Edges cannot cross';
  }
  if (polygonArea(points) < MIN_PANE_AREA) {
    return 'Pane too small';
  }
  if (!validatePane(points)) {
    return 'Invalid pane';
  }
  return null;
}

export function createEditorState(
  initial?: GlassWindow,
  commission: Commission | null = null,
): EditorState {
  const migrated = initial ? normalizeWindow(initial) : null;
  const startWindow =
    migrated && windowIsValid(migrated) ? migrated : createStarterWindow(commission);
  return {
    present: startWindow,
    past: [],
    future: [],
    dragOrigin: null,
    selectedPaneId: null,
    activeTool: 'draw',
    activeColorId: firstAllowedColorId(commission, 'c4'),
    commission,
    commissionActive: Boolean(commission),
    lastError: null,
    errorSeq: 0,
    lastAnnouncement: null,
    announcementSeq: 0,
    nextPaneSeq: startWindow.panes.length + 1,
  };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case 'ADD_PANE': {
      const cap = getPaneCap(state);
      if (state.present.panes.length >= cap) {
        return reject(state, `Limit ${cap} panes`);
      }

      const colorId = action.colorId ?? state.activeColorId;
      if (!colorById(colorId)) {
        return reject(state, 'Unknown colour');
      }
      if (!isColorAllowed(state, colorId)) {
        return reject(state, 'Colour locked by commission');
      }

      const clampedPoints = action.points.map(clampPoint);
      const invalidReason = validateNewPointsReason(clampedPoints);
      if (invalidReason) {
        return reject(state, invalidReason);
      }

      let id = action.id ?? `pane-${state.nextPaneSeq}`;
      let seq = state.nextPaneSeq;
      while (state.present.panes.some((p) => p.id === id)) {
        seq += 1;
        id = `pane-${seq}`;
      }

      const newPane: Pane = { id, points: clampedPoints, colorId };
      const nextWindow: GlassWindow = {
        ...state.present,
        panes: state.present.panes.concat(newPane),
      };

      const capText = getEffectiveCommission(state)
        ? `${nextWindow.panes.length} of ${cap} panes`
        : paneCountLabel(nextWindow.panes.length);

      return commitChange(state, nextWindow, `Added pane, ${capText}`, {
        selectedPaneId: action.select === false ? state.selectedPaneId : id,
        nextPaneSeq: seq + 1,
      });
    }

    case 'MOVE_PANE': {
      const idx = state.present.panes.findIndex((p) => p.id === action.paneId);
      if (idx < 0) return state;
      const pane = state.present.panes[idx];
      const movedPoints = translatePolygonClamped(pane.points, action.dx, action.dy);
      if (pointsEqual(pane.points, movedPoints)) {
        return state;
      }

      const nextPanes = state.present.panes.slice();
      nextPanes[idx] = { ...pane, points: movedPoints };
      const nextWindow: GlassWindow = { ...state.present, panes: nextPanes };

      if (action.coalesce) {
        return applyCoalescedChange(state, nextWindow);
      }
      return commitChange(state, nextWindow);
    }

    case 'MOVE_VERTEX': {
      const idx = state.present.panes.findIndex((p) => p.id === action.paneId);
      if (idx < 0) return state;
      const pane = state.present.panes[idx];
      if (action.vertexIndex < 0 || action.vertexIndex >= pane.points.length) {
        return state;
      }

      const candidatePoint = clampPoint(action.point);
      const nextPoints = pane.points.slice();
      nextPoints[action.vertexIndex] = candidatePoint;

      if (pointsEqual(pane.points, nextPoints)) {
        return state;
      }
      if (hasSelfIntersection(nextPoints)) {
        return reject(state, 'Edges cannot cross');
      }
      if (polygonArea(nextPoints) < MIN_PANE_AREA || !validatePane(nextPoints)) {
        return reject(state, 'Pane too small');
      }

      const nextPanes = state.present.panes.slice();
      nextPanes[idx] = { ...pane, points: nextPoints };
      const nextWindow: GlassWindow = { ...state.present, panes: nextPanes };

      if (action.coalesce) {
        return applyCoalescedChange(state, nextWindow);
      }
      return commitChange(state, nextWindow);
    }

    case 'COMMIT_DRAG': {
      if (!state.dragOrigin) return state;
      if (state.dragOrigin === state.present) {
        return { ...state, dragOrigin: null };
      }
      return {
        ...state,
        past: pushHistory(state.past, state.dragOrigin),
        future: [],
        dragOrigin: null,
        lastError: null,
      };
    }

    case 'CANCEL_DRAG': {
      if (!state.dragOrigin) return state;
      return {
        ...state,
        present: state.dragOrigin,
        dragOrigin: null,
        lastError: null,
      };
    }

    case 'RECOLOUR_PANE': {
      if (!colorById(action.colorId)) {
        return reject(state, 'Unknown colour');
      }
      if (!isColorAllowed(state, action.colorId)) {
        return reject(state, 'Colour locked by commission');
      }
      const idx = state.present.panes.findIndex((p) => p.id === action.paneId);
      if (idx < 0) return state;
      const pane = state.present.panes[idx];
      if (pane.colorId === action.colorId) return state;

      const nextPanes = state.present.panes.slice();
      nextPanes[idx] = { ...pane, colorId: action.colorId };
      const nextWin: GlassWindow = { ...state.present, panes: nextPanes };
      const colorName = colorById(action.colorId)?.name ?? action.colorId;
      const chord = chordFor(nextWin, action.colorId);
      return commitChange(state, nextWin, `Recoloured ${colorName}: ${chord.name} (${chord.symbol})`);
    }

    case 'DELETE_PANE': {
      const idx = state.present.panes.findIndex((p) => p.id === action.paneId);
      if (idx < 0) return state;
      const nextPanes = state.present.panes.filter((p) => p.id !== action.paneId);
      const nextSelected =
        state.selectedPaneId === action.paneId ? null : state.selectedPaneId;
      const nextWindow: GlassWindow = { ...state.present, panes: nextPanes };
      return commitChange(
        state,
        nextWindow,
        `Deleted pane, ${paneCountLabel(nextPanes.length)}`,
        { selectedPaneId: nextSelected },
      );
    }

    case 'REORDER_PANE': {
      const idx = state.present.panes.findIndex((p) => p.id === action.paneId);
      if (idx < 0 || state.present.panes.length < 2) return state;

      let targetIdx = idx;
      const last = state.present.panes.length - 1;
      if (action.direction === 'forward') targetIdx = Math.min(last, idx + 1);
      else if (action.direction === 'back') targetIdx = Math.max(0, idx - 1);
      else if (action.direction === 'front') targetIdx = last;
      else if (action.direction === 'bottom') targetIdx = 0;

      if (targetIdx === idx) return state;

      const nextPanes = state.present.panes.slice();
      const [moved] = nextPanes.splice(idx, 1);
      nextPanes.splice(targetIdx, 0, moved);

      return commitChange(
        state,
        { ...state.present, panes: nextPanes },
        `Layer ${targetIdx + 1} of ${nextPanes.length}`,
      );
    }

    case 'SET_SCALE': {
      if (!isScaleId(action.scale) || state.present.scale === action.scale) {
        return state;
      }
      const nextWin: GlassWindow = { ...state.present, scale: action.scale };
      const label = SCALE_OPTIONS.find((s) => s.id === action.scale)?.label ?? action.scale;
      return commitChange(
        state,
        nextWin,
        `Mode ${label}${selectedChordSuffix(nextWin, state.selectedPaneId)}`,
      );
    }

    case 'SET_ROOT': {
      if (!Number.isFinite(action.root)) return state;
      const root = Math.round(action.root);
      if (state.present.root === root) return state;
      const nextWin: GlassWindow = { ...state.present, root };
      return commitChange(
        state,
        nextWin,
        `Key ${formatMidiNote(root)}${selectedChordSuffix(nextWin, state.selectedPaneId)}`,
      );
    }

    case 'SET_RICHNESS': {
      if (!isRichness(action.richness) || state.present.richness === action.richness) {
        return state;
      }
      const nextWin: GlassWindow = { ...state.present, richness: action.richness };
      return commitChange(
        state,
        nextWin,
        `Richness ${richnessLabels[action.richness]}${selectedChordSuffix(nextWin, state.selectedPaneId)}`,
      );
    }

    case 'REHARM': {
      if (state.present.panes.length === 0) return state;
      let nextWin = reharm(state.present, action.seed);
      const effective = getEffectiveCommission(state);
      if (effective) {
        const nextPanes = nextWin.panes.map((pane, idx) => {
          if (isColorAllowed(state, pane.colorId)) return pane;
          const origPane = state.present.panes[idx];
          const allowedSub = substitutions(state.present, origPane.colorId).find((id) =>
            isColorAllowed(state, id),
          );
          return { ...pane, colorId: allowedSub ?? origPane.colorId };
        });
        nextWin = { ...nextWin, panes: nextPanes };
      }
      if (!windowIsValid(nextWin)) {
        return reject(state, 'Invalid window');
      }
      return commitChange(state, nextWin, reharmDone);
    }

    case 'SET_RAY': {
      const nextPeriod = periodFor(state.present.groove);
      const nextAngle = normalizeAngle(action.angle);

      if (
        nextPeriod === state.present.ray.periodSec &&
        Math.abs(nextAngle - state.present.ray.angle) <= 1e-9
      ) {
        return state;
      }

      const nextWindow: GlassWindow = {
        ...state.present,
        ray: { periodSec: nextPeriod, angle: nextAngle },
      };
      if (action.coalesce) {
        return applyCoalescedChange(state, nextWindow);
      }
      return commitChange(state, nextWindow);
    }

    case 'SET_GROOVE': {
      const nextWindow = withGroove(state.present, action.groove);
      if (
        groovesEqual(state.present.groove, nextWindow.groove) &&
        state.present.ray.periodSec === nextWindow.ray.periodSec
      ) {
        return state;
      }
      if (action.coalesce) {
        return applyCoalescedChange(state, nextWindow);
      }
      const message =
        action.announcement ?? describeGrooveChange(state.present.groove, nextWindow.groove);
      return commitChange(state, nextWindow, message);
    }

    case 'REPLACE_WINDOW': {
      const migratedWindow = normalizeWindow(action.window);
      if (!migratedWindow || !windowIsValid(migratedWindow)) {
        return reject(state, 'Invalid window');
      }
      const cleanWindow = withGroove(migratedWindow, migratedWindow.groove);
      const nextSelected = cleanWindow.panes.some((p) => p.id === state.selectedPaneId)
        ? state.selectedPaneId
        : null;
      if (action.clearHistory) {
        return announce(
          {
            ...state,
            present: cleanWindow,
            past: [],
            future: [],
            dragOrigin: null,
            selectedPaneId: nextSelected,
            lastError: null,
          },
          `Loaded ${paneCountLabel(cleanWindow.panes.length)}`,
        );
      }
      return commitChange(
        state,
        cleanWindow,
        `Loaded ${paneCountLabel(cleanWindow.panes.length)}`,
        { selectedPaneId: nextSelected },
      );
    }

    case 'UNDO': {
      if (state.dragOrigin) {
        const nextSelected = state.dragOrigin.panes.some((p) => p.id === state.selectedPaneId)
          ? state.selectedPaneId
          : null;
        return announce(
          {
            ...state,
            present: state.dragOrigin,
            future: [state.present, ...state.future].slice(0, MAX_HISTORY),
            dragOrigin: null,
            selectedPaneId: nextSelected,
            lastError: null,
          },
          'Undone',
        );
      }
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const nextFuture = [state.present, ...state.future].slice(0, MAX_HISTORY);
      const nextSelected = previous.panes.some((p) => p.id === state.selectedPaneId)
        ? state.selectedPaneId
        : null;
      return announce(
        {
          ...state,
          present: previous,
          past: nextPast,
          future: nextFuture,
          dragOrigin: null,
          selectedPaneId: nextSelected,
          lastError: null,
        },
        `Undone, ${paneCountLabel(previous.panes.length)}`,
      );
    }

    case 'REDO': {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const nextPast = pushHistory(state.past, state.present);
      const nextSelected = next.panes.some((p) => p.id === state.selectedPaneId)
        ? state.selectedPaneId
        : null;
      return announce(
        {
          ...state,
          present: next,
          past: nextPast,
          future: nextFuture,
          dragOrigin: null,
          selectedPaneId: nextSelected,
          lastError: null,
        },
        `Redone, ${paneCountLabel(next.panes.length)}`,
      );
    }

    case 'SELECT_PANE': {
      if (action.paneId === null) {
        return state.selectedPaneId === null ? state : { ...state, selectedPaneId: null };
      }
      const target = state.present.panes.find((p) => p.id === action.paneId);
      if (!target) {
        return state;
      }
      const chord = chordFor(state.present, target.colorId);
      return announce(
        { ...state, selectedPaneId: action.paneId },
        `${chord.name} · ${chord.symbol}`,
      );
    }

    case 'CYCLE_SELECTION': {
      const panes = state.present.panes;
      if (panes.length === 0) {
        return { ...state, selectedPaneId: null };
      }
      const curIdx = state.selectedPaneId
        ? panes.findIndex((p) => p.id === state.selectedPaneId)
        : -1;
      let nextIdx: number;
      if (curIdx < 0) {
        nextIdx = action.direction > 0 ? 0 : panes.length - 1;
      } else {
        nextIdx = (curIdx + action.direction + panes.length) % panes.length;
      }
      const nextPane = panes[nextIdx];
      const chord = chordFor(state.present, nextPane.colorId);
      return announce(
        { ...state, selectedPaneId: nextPane.id },
        `Selected pane ${nextIdx + 1} of ${panes.length}: ${chord.name} · ${chord.symbol}`,
      );
    }

    case 'SET_TOOL': {
      return state.activeTool === action.tool ? state : { ...state, activeTool: action.tool };
    }

    case 'SET_COLOR': {
      if (!colorById(action.colorId)) return state;
      if (!isColorAllowed(state, action.colorId)) {
        return reject(state, 'Colour locked by commission');
      }
      return { ...state, activeColorId: action.colorId, lastError: null };
    }

    case 'SET_COMMISSION': {
      const nextCommission = action.commission;
      const nextActive = Boolean(nextCommission);
      let nextColor = state.activeColorId;
      if (nextCommission && !nextCommission.allowedColorIds.includes(nextColor)) {
        nextColor = firstAllowedColorId(nextCommission, nextColor);
      }
      return {
        ...state,
        commission: nextCommission,
        commissionActive: nextActive,
        activeColorId: nextColor,
        lastError: null,
      };
    }

    case 'TOGGLE_COMMISSION_ACTIVE': {
      if (!state.commission) return state;
      const nextActive =
        action.active !== undefined ? action.active : !state.commissionActive;
      let nextColor = state.activeColorId;
      if (nextActive && !state.commission.allowedColorIds.includes(nextColor)) {
        nextColor = firstAllowedColorId(state.commission, nextColor);
      }
      return announce(
        {
          ...state,
          commissionActive: nextActive,
          activeColorId: nextColor,
          lastError: null,
        },
        nextActive ? `Commission active: ${state.commission.title}` : 'Free Play active',
      );
    }

    case 'CLEAR_ERROR': {
      return state.lastError === null ? state : { ...state, lastError: null };
    }

    case 'ANNOUNCE': {
      return announce(state, action.message);
    }
  }
}
