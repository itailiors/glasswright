import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { createAudioEngine } from '../audio';
import { computeAll } from '../band';
import { reharmButton, reharmHint, richnessLabels } from '../content';
import {
  RICHNESS_LEVELS,
  chordFor,
  computeNotes,
  polygonCentroid,
  substitutions,
  voiceChord,
} from '../engine';
import { periodFor } from '../groove';
import { PALETTE, colorById } from '../palette';
import { drawWindow } from '../render';
import type { AudioEngine, Commission, GlassWindow, Groove, Point, Richness, ScaleId } from '../types';
import { BandRow } from './BandRow';
import {
  DROP_ANNOUNCEMENT,
  type PlaybackEvent,
  createInitialPlaybackState,
  transitionPlayback,
} from './band';
import {
  GHOST_TRIANGLE_POINTS,
  ROOT_OPTIONS,
  SCALE_OPTIONS,
  formatMidiNote,
  swatchLabel,
} from './constants';
import {
  CLOSE_VERTEX_RADIUS_PX,
  FREEHAND_EPSILON,
  FREEHAND_TRAVEL_THRESHOLD_PX,
  MIN_TAP_VERTEX_SPACING,
  TOUCH_VERTEX_OFFSET_PX,
  VERTEX_HIT_RADIUS_PX,
  type ShapePreset,
  angleFromStageCenter,
  angleHandlePosition,
  createHitsCache,
  createPresetShape,
  cycleOverlappingPaneId,
  findPanesAtPoint,
  findVertexHandleAt,
  keyboardMoveDelta,
  simplifyFreehandStroke,
  snapPoint,
  stagePixelToUnit,
  stageUnitToPixel,
} from './geometry';
import {
  DRAFT_DEBOUNCE_MS,
  createInitialOnboardingState,
  getOnboardingHint,
  isOnboarded,
  markOnboarded,
  onboardingReducer,
  pickOnboardingColorId,
  restoreDraftOrDefault,
  saveDraft,
} from './onboarding';
import {
  type ToolId,
  createEditorState,
  editorReducer,
  getEffectiveCommission,
  getPaneCap,
  isColorAllowed,
} from './state';

export type EditorProps = {
  initial?: GlassWindow;
  commission?: Commission | null;
  hint?: string;
  onChange?: (w: GlassWindow) => void;
  onRequestGallery?: () => void;
  onRequestExport?: (w: GlassWindow) => void;
};

type SnapFlash = {
  point: Point;
  expiresAt: number;
};

type DragSession =
  | {
      kind: 'draw';
      pointerId: number;
      startPx: Point;
      lastPx: Point;
      travelPx: number;
      isFreehand: boolean;
      rawStroke: Point[];
      longPressTimer: number | null;
      cancelledByLongPress: boolean;
    }
  | {
      kind: 'move-pane';
      pointerId: number;
      paneId: string;
      startPx: Point;
      lastUnit: Point;
      moved: boolean;
      wasAlreadySelected: boolean;
      overlapCount: number;
      tapUnit: Point;
    }
  | {
      kind: 'move-vertex';
      pointerId: number;
      paneId: string;
      vertexIndex: number;
      isTouch: boolean;
    }
  | {
      kind: 'angle';
      pointerId: number;
    };

function prefersReducedMotionQuery(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function Editor(props: EditorProps) {
  const { initial, commission = null, hint: commissionHint, onChange, onRequestGallery, onRequestExport } = props;

  const [state, dispatch] = useReducer(editorReducer, undefined, () => {
    const restored = initial ?? restoreDraftOrDefault(undefined, commission);
    return createEditorState(restored, commission);
  });

  const [onboarding, dispatchOnboarding] = useReducer(onboardingReducer, undefined, () =>
    createInitialOnboardingState(isOnboarded()),
  );

  const [playback, setPlayback] = useState(createInitialPlaybackState);
  const [isMuted, setIsMuted] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(prefersReducedMotionQuery);
  const [commissionExpanded, setCommissionExpanded] = useState(false);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);

  const [draftPoints, setDraftPoints] = useState<Point[]>([]);
  const [draftCursor, setDraftCursor] = useState<Point | null>(null);
  const [freehandPreview, setFreehandPreview] = useState<Point[] | null>(null);
  const [snapFlash, setSnapFlash] = useState<SnapFlash | null>(null);
  const [invalidFlash, setInvalidFlash] = useState(false);
  const [litPaneCount, setLitPaneCount] = useState(0);
  const [stageSide, setStageSide] = useState(366);
  const [touchDragOffset, setTouchDragOffset] = useState<{
    paneId: string;
    vertexIndex: number;
    px: Point;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const shapeMenuRef = useRef<HTMLDivElement | null>(null);
  const shapeMenuWasOpenRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<AudioEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = createAudioEngine({ computeNotes: computeAll });
  }
  const hitsCacheRef = useRef(createHitsCache(computeNotes));

  const dragRef = useRef<DragSession | null>(null);
  const lastTapRef = useRef<{ time: number; px: Point } | null>(null);
  const lastRayPosRef = useRef(0.22);
  const lastFrameTimeRef = useRef<number | null>(null);

  const latestWinRef = useRef(state.present);
  latestWinRef.current = state.present;

  const playbackRef = useRef(playback);
  playbackRef.current = playback;

  const liveFlagsRef = useRef({
    audioUnlocked: playback.audioUnlocked,
    isPlaying: playback.isPlaying,
    reducedMotion,
    selectedPaneId: state.selectedPaneId,
    stageSide,
  });
  liveFlagsRef.current = {
    audioUnlocked: playback.audioUnlocked,
    isPlaying: playback.isPlaying,
    reducedMotion,
    selectedPaneId: state.selectedPaneId,
    stageSide,
  };

  const snapTimerRef = useRef<number | null>(null);
  const invalidTimerRef = useRef<number | null>(null);
  const previewTimersRef = useRef<number[]>([]);
  const reharmSeedRef = useRef(1);
  const unlockPromiseRef = useRef<Promise<void> | null>(null);
  const disposeTimerRef = useRef<number | null>(null);
  const prevErrorSeqRef = useRef(state.errorSeq);
  const prevOnboardedRef = useRef(onboarding.onboarded);

  // Sync incoming commission prop changes
  const prevCommissionRef = useRef<Commission | null>(commission);
  useEffect(() => {
    if (prevCommissionRef.current !== commission) {
      prevCommissionRef.current = commission;
      dispatch({ type: 'SET_COMMISSION', commission });
    }
  }, [commission]);

  // A new `initial` window (opened from the Gallery) swaps in place: the music keeps playing, undo stays available.
  const prevInitialRef = useRef(initial);
  useEffect(() => {
    if (initial && prevInitialRef.current !== initial) {
      dispatch({ type: 'REPLACE_WINDOW', window: initial });
    }
    prevInitialRef.current = initial;
  }, [initial]);

  // Listen to OS prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChangeMedia = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChangeMedia);
    return () => mq.removeEventListener('change', onChangeMedia);
  }, []);

  // Persist onboarded flag once completed or skipped
  useEffect(() => {
    if (onboarding.onboarded && !prevOnboardedRef.current) {
      prevOnboardedRef.current = true;
      markOnboarded();
    }
  }, [onboarding.onboarded]);

  // Auto-complete reharm and band onboarding hints after 6s, and clear commission pulse after 1.6s
  useEffect(() => {
    if (onboarding.step !== 'reharm') return;
    const id = window.setTimeout(() => {
      dispatchOnboarding({ type: 'REHARM_HINT_TIMEOUT' });
    }, 6000);
    return () => window.clearTimeout(id);
  }, [onboarding.step]);

  useEffect(() => {
    if (onboarding.step !== 'band') return;
    const id = window.setTimeout(() => {
      dispatchOnboarding({ type: 'BAND_HINT_TIMEOUT' });
    }, 6000);
    return () => window.clearTimeout(id);
  }, [onboarding.step]);

  useEffect(() => {
    if (!onboarding.pulseCommission) return;
    const id = window.setTimeout(() => {
      dispatchOnboarding({ type: 'COMMISSION_PULSE_DONE' });
    }, 1600);
    return () => window.clearTimeout(id);
  }, [onboarding.pulseCommission]);

  // Trigger 180ms cinnabar flash whenever a reducer rejection occurs
  useEffect(() => {
    if (state.errorSeq !== prevErrorSeqRef.current) {
      prevErrorSeqRef.current = state.errorSeq;
      setInvalidFlash(true);
      if (invalidTimerRef.current !== null) {
        window.clearTimeout(invalidTimerRef.current);
      }
      invalidTimerRef.current = window.setTimeout(() => {
        setInvalidFlash(false);
        invalidTimerRef.current = null;
      }, 180);
    }
  }, [state.errorSeq]);

  // Notify parent and audio engine on window edits; debounce autosave to localStorage
  useEffect(() => {
    onChange?.(state.present);
    if (playback.audioUnlocked) {
      audioRef.current?.update(state.present);
    }
    const timer = window.setTimeout(() => {
      saveDraft(state.present);
    }, DRAFT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [state.present, playback.audioUnlocked, onChange]);

  // Cleanup audio & timers on unmount
  useEffect(() => {
    const audio = audioRef.current;
    // StrictMode re-runs effects with the same refs: cancel a pending dispose when we are set up again.
    if (disposeTimerRef.current !== null) {
      window.clearTimeout(disposeTimerRef.current);
      disposeTimerRef.current = null;
    }
    return () => {
      audio?.stop();
      disposeTimerRef.current = window.setTimeout(() => {
        disposeTimerRef.current = null;
        audio?.dispose();
      }, 0);
      const session = dragRef.current;
      if (session && 'longPressTimer' in session && session.longPressTimer !== null) {
        window.clearTimeout(session.longPressTimer);
      }
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
      if (invalidTimerRef.current !== null) window.clearTimeout(invalidTimerRef.current);
      for (const timerId of previewTimersRef.current) {
        window.clearTimeout(timerId);
      }
      previewTimersRef.current = [];
    };
  }, []);

  // Measure square stage via ResizeObserver
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      const next = Math.max(120, Math.round(Math.min(rect.width, rect.height)));
      if (next > 0) setStageSide(next);
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Canvas 2D requestAnimationFrame loop
  useEffect(() => {
    let rafId = 0;
    let lastLitReport = -1;

    const frame = (now: number) => {
      const canvas = canvasRef.current;
      const flags = liveFlagsRef.current;
      const win = latestWinRef.current;
      const side = flags.stageSide;

      if (canvas && side > 0) {
        const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
        const targetW = Math.round(side * dpr);
        const targetH = Math.round(side * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          const periodSec = Math.max(0.1, periodFor(win.groove));
          let rayPos = lastRayPosRef.current;
          let hits = [] as ReturnType<typeof hitsCacheRef.current.litAt>;

          if (flags.reducedMotion) {
            lastFrameTimeRef.current = now;
            hits = [];
          } else if (flags.audioUnlocked && flags.isPlaying && audioRef.current) {
            const phaseSec = audioRef.current.phase();
            rayPos = phaseSec / periodSec;
            lastRayPosRef.current = rayPos;
            hits = hitsCacheRef.current.litAt(win, phaseSec);
          } else if (!flags.audioUnlocked) {
            const prev = lastFrameTimeRef.current ?? now;
            const dtSec = Math.max(0, Math.min(0.1, (now - prev) / 1000));
            lastFrameTimeRef.current = now;
            rayPos = (rayPos + dtSec / periodSec) % 1;
            lastRayPosRef.current = rayPos;
            hits = hitsCacheRef.current.litAt(win, rayPos * periodSec);
          } else {
            lastFrameTimeRef.current = now;
            hits = [];
          }

          if (hits.length !== lastLitReport) {
            lastLitReport = hits.length;
            setLitPaneCount(hits.length);
          }

          drawWindow(ctx, win, {
            width: side,
            height: side,
            hits,
            rayPos,
            selectedPaneId: flags.selectedPaneId,
            reducedMotion: flags.reducedMotion,
            ...(flags.reducedMotion ? {} : { bandPulse: audioRef.current?.bandPulse() }),
          });
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const applyPlaybackEvent = useCallback(
    (event: PlaybackEvent): { unlockPromise: Promise<void>; consumeStageTap: boolean } => {
      const prev = playbackRef.current;
      const transition = transitionPlayback(prev, event);
      const engine = audioRef.current;

      if (transition.state !== prev) {
        playbackRef.current = transition.state;
        liveFlagsRef.current = {
          ...liveFlagsRef.current,
          audioUnlocked: transition.state.audioUnlocked,
          isPlaying: transition.state.isPlaying,
        };
        setPlayback(transition.state);
      }

      if (transition.shouldUnlock) {
        dispatchOnboarding({ type: 'AUDIO_UNLOCKED' });
        if (!onboarding.onboarded) {
          const brightId = pickOnboardingColorId(latestWinRef.current, state.commission);
          dispatch({ type: 'SET_COLOR', colorId: brightId });
          dispatch({ type: 'SET_TOOL', tool: 'draw' });
        }

        if (engine) {
          const p = engine
            .unlock()
            .then(() => {
              if (playbackRef.current.isPlaying) {
                engine.start(latestWinRef.current);
              }
            })
            .catch(() => {
              // Keep visual state alive even if Web Audio is unavailable
            });
          unlockPromiseRef.current = p;
          return { unlockPromise: p, consumeStageTap: transition.consumeStageTap };
        }
        const resolved = Promise.resolve();
        unlockPromiseRef.current = resolved;
        return { unlockPromise: resolved, consumeStageTap: transition.consumeStageTap };
      }

      if (engine) {
        if (transition.shouldStart) {
          engine.start(latestWinRef.current);
        } else if (transition.shouldStop) {
          engine.stop();
        }
      }

      return {
        unlockPromise: unlockPromiseRef.current ?? Promise.resolve(),
        consumeStageTap: transition.consumeStageTap,
      };
    },
    [onboarding.onboarded, state.commission],
  );

  const unlockAudioFromGesture = useCallback((): Promise<void> => {
    return applyPlaybackEvent('CONTROL_GESTURE').unlockPromise;
  }, [applyPlaybackEvent]);

  const triggerSnapFlash = useCallback((point: Point) => {
    setSnapFlash({ point, expiresAt: Date.now() + 260 });
    if (snapTimerRef.current !== null) {
      window.clearTimeout(snapTimerRef.current);
    }
    snapTimerRef.current = window.setTimeout(() => {
      setSnapFlash(null);
      snapTimerRef.current = null;
    }, 260);
  }, []);

  const clearPreviewTimers = useCallback(() => {
    for (const timerId of previewTimersRef.current) {
      window.clearTimeout(timerId);
    }
    previewTimersRef.current = [];
  }, []);

  const strumChord = useCallback(
    (colorId: string, centroidY = 0.5, winOverride?: GlassWindow) => {
      const engine = audioRef.current;
      const color = colorById(colorId);
      if (!engine || !color) return;
      const win = winOverride ?? latestWinRef.current;
      const chord = chordFor(win, colorId);
      const midis = voiceChord(chord.pitchClasses, win.richness, centroidY);
      if (midis.length === 0) return;

      clearPreviewTimers();
      const richnessScale = 1 / Math.sqrt(Math.max(1, midis.length) / 3);
      for (let i = 0; i < midis.length; i++) {
        const midi = midis[i];
        const toneWeight = i === 0 ? 1.0 : 0.85;
        const velocity = Math.min(0.85, 0.62 * toneWeight * richnessScale);
        if (i === 0) {
          engine.preview(midi, color.voice, velocity);
        } else {
          const id = window.setTimeout(() => {
            engine.preview(midi, color.voice, velocity);
          }, i * 22);
          previewTimersRef.current.push(id);
        }
      }
    },
    [clearPreviewTimers],
  );

  const previewColor = useCallback(
    (colorId: string, centroidY = 0.5, winOverride?: GlassWindow) => {
      if (playbackRef.current.audioUnlocked) {
        strumChord(colorId, centroidY, winOverride);
        return;
      }
      void unlockAudioFromGesture().then(() => {
        strumChord(colorId, centroidY, winOverride);
      });
    },
    [strumChord, unlockAudioFromGesture],
  );

  const commitDrawnPoints = useCallback(
    (points: Point[]) => {
      const prevLen = latestWinRef.current.panes.length;
      dispatch({ type: 'ADD_PANE', points });
      setDraftPoints([]);
      setDraftCursor(null);
      setFreehandPreview(null);
      if (points.length >= 3 && prevLen < getPaneCap(state)) {
        dispatchOnboarding({ type: 'PANE_ADDED' });
      }
    },
    [state],
  );

  const handleCloseDraft = useCallback(() => {
    if (draftPoints.length < 3) return;
    commitDrawnPoints(draftPoints);
  }, [commitDrawnPoints, draftPoints]);

  const handleCancelDraft = useCallback(() => {
    setDraftPoints([]);
    setDraftCursor(null);
    setFreehandPreview(null);
  }, []);

  const switchTool = useCallback((tool: ToolId) => {
    setDraftPoints([]);
    setDraftCursor(null);
    setFreehandPreview(null);
    setShapeMenuOpen(false);
    dispatch({ type: 'SET_TOOL', tool });
  }, []);

  const handleTogglePlay = useCallback(() => {
    applyPlaybackEvent('TOGGLE_PLAY');
  }, [applyPlaybackEvent]);

  const handleToggleMute = useCallback(() => {
    void unlockAudioFromGesture();
    setIsMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, [unlockAudioFromGesture]);

  const handleChangeGroove = useCallback(
    (nextGroove: Groove, coalesce = false) => {
      void unlockAudioFromGesture();
      if (nextGroove.feel !== latestWinRef.current.groove.feel) {
        dispatchOnboarding({ type: 'BAND_USED' });
      }
      dispatch({ type: 'SET_GROOVE', groove: nextGroove, coalesce });
    },
    [unlockAudioFromGesture],
  );

  const handleDrop = useCallback(() => {
    const wasUnlocked = playbackRef.current.audioUnlocked;
    const { unlockPromise } = applyPlaybackEvent('CONTROL_GESTURE');
    if (wasUnlocked) {
      audioRef.current?.drop();
    } else {
      void unlockPromise.then(() => {
        if (playbackRef.current.isPlaying) {
          audioRef.current?.drop();
        }
      });
    }
    dispatch({ type: 'ANNOUNCE', message: DROP_ANNOUNCEMENT });
    dispatchOnboarding({ type: 'BAND_USED' });
  }, [applyPlaybackEvent]);

  const handleSelectSwatch = useCallback(
    (colorId: string) => {
      void unlockAudioFromGesture();
      if (!isColorAllowed(state, colorId)) {
        dispatch({ type: 'SET_COLOR', colorId });
        return;
      }
      dispatch({ type: 'SET_COLOR', colorId });
      const activePane = state.selectedPaneId
        ? state.present.panes.find((p) => p.id === state.selectedPaneId) ?? null
        : null;
      if (activePane) {
        dispatch({ type: 'RECOLOUR_PANE', paneId: activePane.id, colorId });
        previewColor(colorId, polygonCentroid(activePane.points).y);
      } else {
        previewColor(colorId, 0.5);
      }
    },
    [previewColor, state, unlockAudioFromGesture],
  );

  const handleSwapChord = useCallback(
    (colorId: string) => {
      void unlockAudioFromGesture();
      if (!state.selectedPaneId) return;
      const activePane = state.present.panes.find((p) => p.id === state.selectedPaneId) ?? null;
      if (!activePane) return;
      if (!isColorAllowed(state, colorId)) {
        dispatch({ type: 'SET_COLOR', colorId });
        return;
      }
      dispatch({ type: 'SET_COLOR', colorId });
      dispatch({ type: 'RECOLOUR_PANE', paneId: activePane.id, colorId });
      previewColor(colorId, polygonCentroid(activePane.points).y);
    },
    [previewColor, state, unlockAudioFromGesture],
  );

  const handleReharm = useCallback(() => {
    void unlockAudioFromGesture();
    const seed = reharmSeedRef.current++;
    dispatch({ type: 'REHARM', seed });
    dispatchOnboarding({ type: 'REHARM_USED' });
  }, [unlockAudioFromGesture]);

  const handleAddPresetShape = useCallback(
    (preset: ShapePreset) => {
      unlockAudioFromGesture();
      const pts = createPresetShape(preset);
      dispatch({ type: 'ADD_PANE', points: pts });
      dispatchOnboarding({ type: 'PANE_ADDED' });
      setShapeMenuOpen(false);
    },
    [unlockAudioFromGesture],
  );

  const getLocalPx = useCallback((e: ReactPointerEvent<HTMLElement>): Point => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }, []);

  const handleStagePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      // First user tap unlocks audio + starts the band and must NOT add a vertex or mutate the window
      if (!playbackRef.current.audioUnlocked) {
        e.preventDefault();
        applyPlaybackEvent('STAGE_TAP');
        return;
      }

      // A second finger must not clobber a drag already in progress.
      if (dragRef.current && dragRef.current.pointerId !== e.pointerId) return;

      const px = getLocalPx(e);
      const rawUnit = stagePixelToUnit(px.x, px.y, stageSide);

      if (shapeMenuOpen) {
        setShapeMenuOpen(false);
      }

      e.currentTarget.setPointerCapture(e.pointerId);

      if (state.activeTool === 'tint') {
        const hits = findPanesAtPoint(rawUnit, state.present.panes);
        if (hits.length > 0) {
          const target = hits[0];
          dispatch({ type: 'SELECT_PANE', paneId: target.id });
          dispatch({ type: 'RECOLOUR_PANE', paneId: target.id, colorId: state.activeColorId });
          if (isColorAllowed(state, state.activeColorId)) {
            previewColor(state.activeColorId, polygonCentroid(target.points).y);
          }
        }
        return;
      }

      if (state.activeTool === 'edit') {
        const selectedPane = state.selectedPaneId
          ? state.present.panes.find((p) => p.id === state.selectedPaneId) ?? null
          : null;

        if (selectedPane) {
          const vIdx = findVertexHandleAt(px.x, px.y, selectedPane, stageSide, VERTEX_HIT_RADIUS_PX);
          if (vIdx >= 0) {
            const isTouch = e.pointerType === 'touch';
            dragRef.current = {
              kind: 'move-vertex',
              pointerId: e.pointerId,
              paneId: selectedPane.id,
              vertexIndex: vIdx,
              isTouch,
            };
            if (isTouch) {
              setTouchDragOffset({
                paneId: selectedPane.id,
                vertexIndex: vIdx,
                px: { x: px.x, y: px.y - TOUCH_VERTEX_OFFSET_PX },
              });
            }
            return;
          }
        }

        const hits = findPanesAtPoint(rawUnit, state.present.panes);
        if (hits.length === 0) {
          dispatch({ type: 'SELECT_PANE', paneId: null });
          return;
        }

        const wasAlreadySelected = Boolean(
          state.selectedPaneId && hits.some((p) => p.id === state.selectedPaneId),
        );
        const activePaneId = wasAlreadySelected ? state.selectedPaneId! : hits[0].id;
        if (!wasAlreadySelected) {
          dispatch({ type: 'SELECT_PANE', paneId: activePaneId });
        }

        dragRef.current = {
          kind: 'move-pane',
          pointerId: e.pointerId,
          paneId: activePaneId,
          startPx: px,
          lastUnit: rawUnit,
          moved: false,
          wasAlreadySelected,
          overlapCount: hits.length,
          tapUnit: rawUnit,
        };
        return;
      }

      // Draw tool (unified tap-points + freehand drag-snap + 300ms long-press select)
      let longPressTimer: number | null = null;
      if (draftPoints.length === 0) {
        const hitAtStart = findPanesAtPoint(rawUnit, state.present.panes)[0];
        if (hitAtStart) {
          longPressTimer = window.setTimeout(() => {
            const currentDrag = dragRef.current;
            if (
              currentDrag &&
              currentDrag.kind === 'draw' &&
              currentDrag.travelPx < 10 &&
              !currentDrag.isFreehand
            ) {
              currentDrag.cancelledByLongPress = true;
              currentDrag.longPressTimer = null;
              dispatch({ type: 'SELECT_PANE', paneId: hitAtStart.id });
              dispatch({ type: 'SET_TOOL', tool: 'edit' });
            }
          }, 300);
        }
      }

      dragRef.current = {
        kind: 'draw',
        pointerId: e.pointerId,
        startPx: px,
        lastPx: px,
        travelPx: 0,
        isFreehand: false,
        rawStroke: [rawUnit],
        longPressTimer,
        cancelledByLongPress: false,
      };
    },
    [
      applyPlaybackEvent,
      draftPoints.length,
      getLocalPx,
      previewColor,
      shapeMenuOpen,
      stageSide,
      state,
    ],
  );

  const handleStagePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const px = getLocalPx(e);
      const rawUnit = stagePixelToUnit(px.x, px.y, stageSide);
      const session = dragRef.current;

      if (!session) {
        if (state.activeTool === 'draw' && draftPoints.length > 0) {
          const snapped = snapPoint(rawUnit, state.present.panes, stageSide, {
            extraVertices: draftPoints.slice(0, 1),
          });
          setDraftCursor(snapped.point);
        }
        return;
      }

      if (session.pointerId !== e.pointerId) return;

      if (session.kind === 'angle') {
        const nextAngle = angleFromStageCenter(px.x, px.y, stageSide);
        dispatch({ type: 'SET_RAY', angle: nextAngle, coalesce: true });
        dispatchOnboarding({ type: 'ANGLE_CHANGED' });
        return;
      }

      if (session.kind === 'move-vertex') {
        const effectivePx = session.isTouch
          ? { x: px.x, y: px.y - TOUCH_VERTEX_OFFSET_PX }
          : px;
        const targetUnit = stagePixelToUnit(effectivePx.x, effectivePx.y, stageSide);
        const snapped = snapPoint(targetUnit, state.present.panes, stageSide, {
          paneId: session.paneId,
          vertexIndex: session.vertexIndex,
        });
        if (snapped.snapped) {
          triggerSnapFlash(snapped.point);
        }
        if (session.isTouch) {
          setTouchDragOffset({
            paneId: session.paneId,
            vertexIndex: session.vertexIndex,
            px: stageUnitToPixel(snapped.point, stageSide),
          });
        }
        dispatch({
          type: 'MOVE_VERTEX',
          paneId: session.paneId,
          vertexIndex: session.vertexIndex,
          point: snapped.point,
          coalesce: true,
        });
        return;
      }

      if (session.kind === 'move-pane') {
        const travel = Math.hypot(px.x - session.startPx.x, px.y - session.startPx.y);
        if (!session.moved && travel >= 5) {
          session.moved = true;
        }
        if (session.moved) {
          const dx = rawUnit.x - session.lastUnit.x;
          const dy = rawUnit.y - session.lastUnit.y;
          session.lastUnit = rawUnit;
          dispatch({ type: 'MOVE_PANE', paneId: session.paneId, dx, dy, coalesce: true });
        }
        return;
      }

      if (session.kind === 'draw') {
        if (session.cancelledByLongPress) return;
        const step = Math.hypot(px.x - session.lastPx.x, px.y - session.lastPx.y);
        session.travelPx += step;
        session.lastPx = px;

        if (session.travelPx > 10 && session.longPressTimer !== null) {
          window.clearTimeout(session.longPressTimer);
          session.longPressTimer = null;
        }

        if (!session.isFreehand && session.travelPx > FREEHAND_TRAVEL_THRESHOLD_PX) {
          session.isFreehand = true;
          setDraftPoints([]);
          setDraftCursor(null);
        }

        if (session.isFreehand) {
          session.rawStroke.push(rawUnit);
          setFreehandPreview(session.rawStroke.slice());
        }
      }
    },
    [draftPoints, getLocalPx, stageSide, state.activeTool, state.present.panes, triggerSnapFlash],
  );

  const handleStagePointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const session = dragRef.current;
      if (!session || session.pointerId !== e.pointerId) return;
      dragRef.current = null;
      setTouchDragOffset(null);

      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const px = getLocalPx(e);
      const rawUnit = stagePixelToUnit(px.x, px.y, stageSide);

      if (session.kind === 'angle') {
        dispatch({ type: 'COMMIT_DRAG' });
        return;
      }

      if (session.kind === 'move-vertex') {
        dispatch({ type: 'COMMIT_DRAG' });
        return;
      }

      if (session.kind === 'move-pane') {
        const outsideBy24 =
          px.x < -24 || px.y < -24 || px.x > stageSide + 24 || px.y > stageSide + 24;
        if (session.moved && outsideBy24) {
          dispatch({ type: 'CANCEL_DRAG' });
          dispatch({ type: 'DELETE_PANE', paneId: session.paneId });
          return;
        }
        dispatch({ type: 'COMMIT_DRAG' });

        if (!session.moved && session.wasAlreadySelected && session.overlapCount > 1) {
          const nextId = cycleOverlappingPaneId(
            session.tapUnit,
            state.present.panes,
            state.selectedPaneId,
          );
          if (nextId) {
            dispatch({ type: 'SELECT_PANE', paneId: nextId });
          }
        }
        return;
      }

      if (session.kind === 'draw') {
        if (session.longPressTimer !== null) {
          window.clearTimeout(session.longPressTimer);
          session.longPressTimer = null;
        }
        if (session.cancelledByLongPress) {
          return;
        }

        if (session.isFreehand) {
          const simplified = simplifyFreehandStroke(session.rawStroke, FREEHAND_EPSILON);
          setFreehandPreview(null);
          if (simplified.length < 3) {
            dispatch({ type: 'ANNOUNCE', message: 'Pane too small' });
            return;
          }
          commitDrawnPoints(simplified);
          return;
        }

        // Tap-points mode
        const now = Date.now();
        const prevTap = lastTapRef.current;
        const isDoubleTap =
          Boolean(prevTap) &&
          now - prevTap!.time < 320 &&
          Math.hypot(px.x - prevTap!.px.x, px.y - prevTap!.px.y) <= CLOSE_VERTEX_RADIUS_PX;
        lastTapRef.current = { time: now, px };

        if (draftPoints.length >= 3) {
          const firstPx = stageUnitToPixel(draftPoints[0], stageSide);
          const nearFirst = Math.hypot(px.x - firstPx.x, px.y - firstPx.y) <= CLOSE_VERTEX_RADIUS_PX;
          if (nearFirst || isDoubleTap) {
            commitDrawnPoints(draftPoints);
            return;
          }
        }

        const snapped = snapPoint(rawUnit, state.present.panes, stageSide, {
          extraVertices: draftPoints.length >= 3 ? [draftPoints[0]] : undefined,
        });
        if (snapped.snapped) {
          triggerSnapFlash(snapped.point);
        }

        const lastPt = draftPoints[draftPoints.length - 1];
        if (lastPt) {
          const dist = Math.hypot(snapped.point.x - lastPt.x, snapped.point.y - lastPt.y);
          if (dist < MIN_TAP_VERTEX_SPACING) {
            return;
          }
        }

        if (draftPoints.length >= 12) {
          commitDrawnPoints(draftPoints);
          return;
        }

        const nextDraft = draftPoints.concat(snapped.point);
        setDraftPoints(nextDraft);
        setDraftCursor(snapped.point);
      }
    },
    [
      commitDrawnPoints,
      draftPoints,
      getLocalPx,
      stageSide,
      state.present.panes,
      state.selectedPaneId,
      triggerSnapFlash,
    ],
  );

  const handleStagePointerCancel = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setTouchDragOffset(null);
    if (session.kind === 'draw') {
      if (session.longPressTimer !== null) window.clearTimeout(session.longPressTimer);
      setFreehandPreview(null);
    } else if (session.kind === 'move-pane' || session.kind === 'move-vertex' || session.kind === 'angle') {
      dispatch({ type: 'CANCEL_DRAG' });
    }
  }, []);

  const handleAngleHandlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (!playbackRef.current.audioUnlocked) {
        e.preventDefault();
        void unlockAudioFromGesture();
        return;
      }
      if (dragRef.current && dragRef.current.pointerId !== e.pointerId) return;
      stageRef.current?.setPointerCapture(e.pointerId);
      dragRef.current = { kind: 'angle', pointerId: e.pointerId };
    },
    [unlockAudioFromGesture],
  );

  // Shape menu focus: move into the menu when it opens, back to the stage when it closes.
  useEffect(() => {
    if (shapeMenuOpen) {
      shapeMenuWasOpenRef.current = true;
      shapeMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    } else if (shapeMenuWasOpenRef.current) {
      shapeMenuWasOpenRef.current = false;
      const active = document.activeElement;
      if (!active || active === document.body) stageRef.current?.focus();
    }
  }, [shapeMenuOpen]);

  const handleShapeMenuKeyDown = useCallback((e: ReactKeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    );
    if (items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    const cur = items.indexOf(document.activeElement as HTMLElement);
    let next = cur;
    if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (cur + 1) % items.length;
    else next = (cur - 1 + items.length) % items.length;
    items[next].focus();
  }, []);

  const handleStageKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (!playbackRef.current.audioUnlocked) {
        void unlockAudioFromGesture();
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) dispatch({ type: 'REDO' });
        else dispatch({ type: 'UNDO' });
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'REDO' });
        return;
      }

      if (e.key === 'Escape') {
        setShapeMenuOpen(false);
        setCommissionExpanded(false);
        handleCancelDraft();
        return;
      }

      if ((e.key === 'Enter' || e.key === ' ') && e.target === stageRef.current) {
        e.preventDefault();
        setShapeMenuOpen((open) => !open);
        return;
      }

      if (e.key === '[') {
        e.preventDefault();
        dispatch({ type: 'CYCLE_SELECTION', direction: -1 });
        return;
      }
      if (e.key === ']') {
        e.preventDefault();
        dispatch({ type: 'CYCLE_SELECTION', direction: 1 });
        return;
      }

      if (e.key >= '1' && e.key <= '8') {
        const idx = Number(e.key) - 1;
        const color = PALETTE[idx];
        if (color) {
          e.preventDefault();
          handleSelectSwatch(color.id);
        }
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedPaneId) {
        e.preventDefault();
        dispatch({ type: 'DELETE_PANE', paneId: state.selectedPaneId });
        return;
      }

      const delta = keyboardMoveDelta(e.key, e.shiftKey);
      if (delta && state.selectedPaneId) {
        e.preventDefault();
        dispatch({
          type: 'MOVE_PANE',
          paneId: state.selectedPaneId,
          dx: delta.x,
          dy: delta.y,
        });
      }
    },
    [handleCancelDraft, handleSelectSwatch, state.selectedPaneId, unlockAudioFromGesture],
  );

  const selectedPane = useMemo(
    () =>
      state.selectedPaneId
        ? state.present.panes.find((p) => p.id === state.selectedPaneId) ?? null
        : null,
    [state.present.panes, state.selectedPaneId],
  );

  const selectedPaneIndex = useMemo(
    () =>
      state.selectedPaneId
        ? state.present.panes.findIndex((p) => p.id === state.selectedPaneId)
        : -1,
    [state.present.panes, state.selectedPaneId],
  );

  const selectedChord = useMemo(
    () => (selectedPane ? chordFor(state.present, selectedPane.colorId) : null),
    [selectedPane, state.present],
  );

  const selectedSubstitutions = useMemo(() => {
    if (!selectedPane) return [];
    return substitutions(state.present, selectedPane.colorId)
      .filter((id) => isColorAllowed(state, id))
      .slice(0, 3)
      .map((id) => ({
        colorId: id,
        color: colorById(id),
        chord: chordFor(state.present, id),
      }));
  }, [selectedPane, state]);

  const effectiveCommission = getEffectiveCommission(state);
  const paneCap = getPaneCap(state);
  const hint = getOnboardingHint(onboarding);
  const angleDegrees = Math.round((state.present.ray.angle * 180) / Math.PI) % 360;
  const angleHandlePx = angleHandlePosition(state.present.ray.angle, stageSide);
  const scaleMeta = SCALE_OPTIONS.find((s) => s.id === state.present.scale) ?? SCALE_OPTIONS[0];
  const rootLabel = formatMidiNote(state.present.root);

  const nearFirstDraftPoint = useMemo(() => {
    if (draftPoints.length < 3 || !draftCursor) return false;
    const p0 = stageUnitToPixel(draftPoints[0], stageSide);
    const cur = stageUnitToPixel(draftCursor, stageSide);
    return Math.hypot(cur.x - p0.x, cur.y - p0.y) <= CLOSE_VERTEX_RADIUS_PX;
  }, [draftCursor, draftPoints, stageSide]);

  const liveStatusText =
    state.lastAnnouncement ??
    (effectiveCommission
      ? `${state.present.panes.length} of ${paneCap} panes`
      : `${state.present.panes.length} panes`);

  return (
    <div
      className="gw-shell"
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      onKeyDown={handleStageKeyDown}
    >
      {/* Screen-reader live region */}
      <div className="gw-sr-only" aria-live="polite" aria-atomic="true">
        {liveStatusText}
      </div>

      {/* Header */}
      <header className="gw-header">
        <div className="gw-brand">
          <span className="gw-wordmark">GLASSWRIGHT</span>
        </div>

        <div className="gw-header-center">
          {state.commission ? (
            <button
              type="button"
              className={`gw-commission-pill ${onboarding.pulseCommission ? 'is-pulsing' : ''} ${
                state.commissionActive ? 'is-active' : ''
              }`}
              aria-label={
                state.commissionActive
                  ? `Daily commission ${state.commission.title}, ${state.present.panes.length} of ${state.commission.maxPanes} panes`
                  : `Free play mode, ${state.present.panes.length} panes`
              }
              aria-expanded={commissionExpanded}
              onClick={() => setCommissionExpanded((prev) => !prev)}
            >
              <span className="gw-pill-glyph" aria-hidden="true">
                ✦
              </span>
              <span className="gw-pill-title">
                {state.commissionActive ? state.commission.title : 'Free Play'}
              </span>
              <span className="gw-pill-count">
                {state.commissionActive
                  ? `${state.present.panes.length}/${state.commission.maxPanes}`
                  : `${state.present.panes.length}`}
              </span>
              <span aria-hidden="true">{commissionExpanded ? '▴' : '▾'}</span>
            </button>
          ) : (
            <div className="gw-status-pill" aria-label={`Free Play, ${state.present.panes.length} panes`}>
              <span className="gw-pill-glyph" aria-hidden="true">
                ✦
              </span>
              <span>Free Play</span>
              <span className="gw-pill-count">{state.present.panes.length} panes</span>
            </div>
          )}
        </div>

        <div className="gw-header-actions">
          <button
            type="button"
            className={`gw-icon-btn ${reducedMotion ? 'is-toggled' : ''}`}
            aria-label={reducedMotion ? 'Disable reduced motion' : 'Enable reduced motion'}
            aria-pressed={reducedMotion}
            title={reducedMotion ? 'Reduced motion on' : 'Reduced motion off'}
            onClick={() => setReducedMotion((v) => !v)}
          >
            <span aria-hidden="true">◐</span>
          </button>
          <button
            type="button"
            className="gw-icon-btn"
            aria-label="Open gallery"
            title="Gallery"
            onClick={() => onRequestGallery?.()}
          >
            <span aria-hidden="true">▦</span>
          </button>
          <button
            type="button"
            className="gw-icon-btn"
            aria-label="Export window"
            title="Export"
            onClick={() => onRequestExport?.(state.present)}
          >
            <span aria-hidden="true">↑</span>
          </button>
          <button
            type="button"
            className={`gw-icon-btn ${isMuted ? 'is-muted' : ''}`}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={isMuted}
            title={isMuted ? 'Unmute' : 'Mute'}
            onClick={handleToggleMute}
          >
            <span aria-hidden="true">{isMuted ? '🔇' : '🔊'}</span>
          </button>
        </div>
      </header>

      {/* Mobile collapsible overlaid Commission Card (never pushes stage) */}
      {state.commission && commissionExpanded && (
        <section className="gw-commission-overlay" aria-label="Commission details">
          <div className="gw-commission-card">
            <div className="gw-commission-head">
              <div>
                <div className="gw-eyebrow">DAILY COMMISSION · {state.commission.date}</div>
                <h2 className="gw-commission-title">{state.commission.title}</h2>
              </div>
              <button
                type="button"
                className="gw-chip-btn"
                aria-label="Close commission details"
                onClick={() => setCommissionExpanded(false)}
              >
                ✕
              </button>
            </div>
            <p className="gw-commission-blurb">{state.commission.blurb}</p>
            {commissionHint && <p className="gw-commission-hint">{commissionHint}</p>}
            <div className="gw-commission-meta">
              <span>
                Key: {formatMidiNote(state.commission.root)}{' '}
                {SCALE_OPTIONS.find((s) => s.id === state.commission!.scale)?.label ??
                  state.commission.scale}
              </span>
              <span>
                {state.present.panes.length}/{state.commission.maxPanes} panes
              </span>
              <button
                type="button"
                className={`gw-chip-btn ${state.commissionActive ? 'is-accent' : ''}`}
                aria-label={state.commissionActive ? 'Switch to Free Play' : 'Switch to Commission mode'}
                onClick={() => dispatch({ type: 'TOGGLE_COMMISSION_ACTIVE' })}
              >
                {state.commissionActive ? 'Free Play' : 'Commission'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Main 3-column Studio (desktop) / single-column stack (mobile) */}
      <main className="gw-studio">
        {/* Left Rail (Desktop): Commission + Palette + Meter */}
        <aside className="gw-rail gw-rail-left" aria-label="Commission and palette">
          <section className="gw-panel gw-desktop-only">
            <div className="gw-eyebrow">
              {state.commission ? `COMMISSION · ${state.commission.date}` : 'FREE PLAY'}
            </div>
            {state.commission ? (
              <>
                <h2 className="gw-commission-title">{state.commission.title}</h2>
                <p className="gw-commission-blurb">{state.commission.blurb}</p>
                {commissionHint && <p className="gw-commission-hint">{commissionHint}</p>}
                <div className="gw-meta-line">
                  <span>
                    Key: {formatMidiNote(state.commission.root)}{' '}
                    {SCALE_OPTIONS.find((s) => s.id === state.commission!.scale)?.label ??
                      state.commission.scale}
                  </span>
                </div>
                <div className="gw-meta-line">
                  <span>
                    Limit: {state.present.panes.length}/{state.commission.maxPanes} panes
                  </span>
                  <button
                    type="button"
                    className={`gw-chip-btn ${state.commissionActive ? 'is-accent' : ''}`}
                    aria-label={
                      state.commissionActive ? 'Switch to Free Play' : 'Resume Commission limits'
                    }
                    onClick={() => dispatch({ type: 'TOGGLE_COMMISSION_ACTIVE' })}
                  >
                    {state.commissionActive ? 'Free Play' : 'Commission'}
                  </button>
                </div>
              </>
            ) : (
              <p className="gw-commission-blurb">
                No daily limit active. Cut up to 40 panes across any scale and colour.
              </p>
            )}
          </section>

          <section className="gw-panel gw-palette-panel" aria-label="Glass palette, key, mode, and chord richness">
            <div className="gw-palette-header">
              <span className="gw-palette-name gw-desktop-only">Cathedral</span>
              <div className="gw-scale-inline">
                <label className="gw-control-label" htmlFor="gw-root-select">
                  Key
                </label>
                <select
                  id="gw-root-select"
                  className="gw-select gw-select-root"
                  aria-label="Key"
                  value={state.present.root}
                  onChange={(e) => dispatch({ type: 'SET_ROOT', root: Number(e.target.value) })}
                >
                  {ROOT_OPTIONS.map((opt) => (
                    <option key={opt.midi} value={opt.midi}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <label className="gw-sr-only" htmlFor="gw-scale-select">
                  Mode
                </label>
                <select
                  id="gw-scale-select"
                  className="gw-select"
                  aria-label="Mode"
                  value={state.present.scale}
                  onChange={(e) => dispatch({ type: 'SET_SCALE', scale: e.target.value as ScaleId })}
                >
                  {SCALE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <div className="gw-richness-group" role="group" aria-label="Chord richness">
                  {RICHNESS_LEVELS.map((level: Richness) => {
                    const active = state.present.richness === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        className={`gw-richness-btn ${active ? 'is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => dispatch({ type: 'SET_RICHNESS', richness: level })}
                      >
                        {richnessLabels[level]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="gw-swatch-grid" role="group" aria-label="Glass chord swatches">
              {PALETTE.map((swatch) => {
                const allowed = isColorAllowed(state, swatch.id);
                const active = state.activeColorId === swatch.id;
                const info = swatchLabel(state.present, swatch, !allowed);
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    className={`gw-swatch ${active ? 'is-selected' : ''} ${
                      !allowed ? 'is-locked' : ''
                    }`}
                    style={{ '--swatch-hex': swatch.hex } as React.CSSProperties}
                    aria-label={info.ariaLabel}
                    aria-pressed={active}
                    aria-disabled={!allowed}
                    title={info.title}
                    onClick={() => handleSelectSwatch(swatch.id)}
                  >
                    <span className="gw-swatch-fill" aria-hidden="true" />
                    <span className="gw-swatch-label">
                      <span className="gw-swatch-top">
                        <span className="gw-swatch-glyph" aria-hidden="true">
                          {info.glyph}
                        </span>
                        <span className="gw-swatch-roman">{info.symbol}</span>
                      </span>
                      <span className="gw-swatch-chord">{info.name}</span>
                    </span>
                    {!allowed && (
                      <span className="gw-swatch-lock" aria-hidden="true">
                        🔒
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="gw-meter-footer gw-desktop-only">
              <span>
                {effectiveCommission
                  ? `${state.present.panes.length}/${paneCap} Panes`
                  : `${state.present.panes.length} Panes`}
              </span>
              <span>
                {rootLabel} {scaleMeta.shortLabel} · {richnessLabels[state.present.richness]} ·{' '}
                {litPaneCount} Lit
              </span>
            </div>
          </section>
        </aside>

        {/* Center Stage */}
        <section className="gw-stage-col" aria-label="Stained glass canvas stage">
          <div
            ref={stageRef}
            className={`gw-stage-frame ${invalidFlash ? 'is-invalid' : ''}`}
            tabIndex={0}
            role="application"
            aria-label={`Stained glass window canvas with ${state.present.panes.length} panes. Press Enter or Space to add a shape, bracket keys to cycle panes, arrow keys to move selected pane.`}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerCancel}
          >
            <canvas ref={canvasRef} className="gw-stage-canvas" />

            {/* Vector overlay for draft outlines, snap diamond, onboarding ghost & vertex hitboxes */}
            <svg
              className="gw-stage-overlay"
              viewBox={`0 0 ${stageSide} ${stageSide}`}
              aria-hidden="true"
            >
              {/* Onboarding 3-dot ghost triangle */}
              {hint?.showGhostTriangle && draftPoints.length === 0 && !freehandPreview && (
                <g className="gw-ghost-triangle">
                  <polygon
                    points={GHOST_TRIANGLE_POINTS.map((pt) => {
                      const px = stageUnitToPixel(pt, stageSide);
                      return `${px.x},${px.y}`;
                    }).join(' ')}
                  />
                  {GHOST_TRIANGLE_POINTS.map((pt, i) => {
                    const px = stageUnitToPixel(pt, stageSide);
                    return <circle key={i} cx={px.x} cy={px.y} r={5} />;
                  })}
                </g>
              )}

              {/* Tap-points draft preview */}
              {draftPoints.length > 0 && (
                <g className="gw-draft-preview">
                  <polyline
                    points={draftPoints
                      .concat(draftCursor ? [draftCursor] : [])
                      .map((pt) => {
                        const px = stageUnitToPixel(pt, stageSide);
                        return `${px.x},${px.y}`;
                      })
                      .join(' ')}
                  />
                  {draftPoints.map((pt, idx) => {
                    const px = stageUnitToPixel(pt, stageSide);
                    const isFirstClose = idx === 0 && draftPoints.length >= 3;
                    return (
                      <g key={idx}>
                        {isFirstClose && (
                          <circle
                            cx={px.x}
                            cy={px.y}
                            r={12}
                            className={`gw-close-halo ${nearFirstDraftPoint ? 'is-hot' : ''}`}
                          />
                        )}
                        <circle cx={px.x} cy={px.y} r={4.5} className="gw-draft-dot" />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Freehand stroke preview */}
              {freehandPreview && freehandPreview.length > 1 && (
                <polyline
                  className="gw-freehand-preview"
                  points={freehandPreview
                    .map((pt) => {
                      const px = stageUnitToPixel(pt, stageSide);
                      return `${px.x},${px.y}`;
                    })
                    .join(' ')}
                />
              )}

              {/* Selected pane interactive vertex hitboxes (44x44px) */}
              {state.activeTool === 'edit' &&
                selectedPane &&
                selectedPane.points.map((pt, idx) => {
                  const isTouchActive =
                    touchDragOffset &&
                    touchDragOffset.paneId === selectedPane.id &&
                    touchDragOffset.vertexIndex === idx;
                  const px = isTouchActive
                    ? touchDragOffset.px
                    : stageUnitToPixel(pt, stageSide);
                  return (
                    <g key={idx}>
                      <circle cx={px.x} cy={px.y} r={6} className="gw-vertex-visual" />
                      <rect
                        x={px.x - 22}
                        y={px.y - 22}
                        width={44}
                        height={44}
                        rx={22}
                        className="gw-vertex-hit"
                      />
                    </g>
                  );
                })}

              {/* 10px Gold diamond snap flash */}
              {snapFlash && (
                <g
                  transform={`translate(${stageUnitToPixel(snapFlash.point, stageSide).x}, ${
                    stageUnitToPixel(snapFlash.point, stageSide).y
                  }) rotate(45)`}
                >
                  <rect x={-5} y={-5} width={10} height={10} className="gw-snap-diamond" />
                </g>
              )}
            </svg>

            {/* Draggable brass sun angle handle on outer bezel */}
            <button
              type="button"
              className="gw-angle-handle"
              style={{ left: `${angleHandlePx.x}px`, top: `${angleHandlePx.y}px` }}
              aria-label={`Ray angle ${angleDegrees} degrees, drag to rotate`}
              onPointerDown={handleAngleHandlePointerDown}
            >
              <span className="gw-angle-pip" aria-hidden="true" />
            </button>

            {/* Selected pane chord badge + up to 3 harmonic substitution swap chips */}
            {selectedPane && selectedChord && draftPoints.length === 0 && (
              <div
                className="gw-chord-bar"
                role="region"
                aria-label="Selected pane chord and substitutions"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
              >
                <div className="gw-chord-current">
                  <span
                    className="gw-chord-dot"
                    style={{
                      backgroundColor: colorById(selectedPane.colorId)?.hex ?? 'var(--gw-brass)',
                    }}
                    aria-hidden="true"
                  />
                  <span>
                    {selectedChord.name} · {selectedChord.symbol}
                  </span>
                </div>
                {selectedSubstitutions.length > 0 && (
                  <div className="gw-swap-list" role="group" aria-label="Chord substitutions">
                    {selectedSubstitutions.map((sub) => (
                      <button
                        key={sub.colorId}
                        type="button"
                        className="gw-swap-chip"
                        aria-label={`Swap chord to ${sub.chord.name} (${sub.chord.symbol})`}
                        title={`${sub.color?.name ?? sub.colorId}: ${sub.chord.name} (${sub.chord.symbol})`}
                        onClick={() => handleSwapChord(sub.colorId)}
                      >
                        <span
                          className="gw-chord-dot"
                          style={{ backgroundColor: sub.color?.hex ?? 'var(--gw-brass)' }}
                          aria-hidden="true"
                        />
                        <span>{sub.chord.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Floating Close / Cancel chips during Draw tap-points */}
            {draftPoints.length > 0 && (
              <div
                className="gw-stage-chips"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
              >
                {draftPoints.length >= 3 && (
                  <button
                    type="button"
                    className="gw-floating-chip is-primary"
                    aria-label="Close pane"
                    onClick={handleCloseDraft}
                  >
                    Close Pane ({draftPoints.length})
                  </button>
                )}
                <button
                  type="button"
                  className="gw-floating-chip"
                  aria-label="Cancel drawing"
                  onClick={handleCancelDraft}
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Contextual Edit chips: Delete + Layer reorder */}
            {selectedPane && draftPoints.length === 0 && (
              <div
                className="gw-stage-chips gw-stage-chips-edit"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  className="gw-floating-chip"
                  aria-label="Send pane backward"
                  disabled={selectedPaneIndex <= 0}
                  onClick={() =>
                    dispatch({ type: 'REORDER_PANE', paneId: selectedPane.id, direction: 'back' })
                  }
                >
                  Send Back
                </button>
                <button
                  type="button"
                  className="gw-floating-chip"
                  aria-label="Bring pane forward"
                  disabled={
                    selectedPaneIndex < 0 || selectedPaneIndex >= state.present.panes.length - 1
                  }
                  onClick={() =>
                    dispatch({
                      type: 'REORDER_PANE',
                      paneId: selectedPane.id,
                      direction: 'forward',
                    })
                  }
                >
                  Bring Fwd
                </button>
                <button
                  type="button"
                  className="gw-floating-chip is-danger"
                  aria-label="Delete selected pane"
                  onClick={() => dispatch({ type: 'DELETE_PANE', paneId: selectedPane.id })}
                >
                  ✕ Delete
                </button>
              </div>
            )}

            {/* Keyboard Add Shape menu */}
            {shapeMenuOpen && (
              <div
                className="gw-shape-menu"
                role="menu"
                aria-label="Add shape at stage centre"
                ref={shapeMenuRef}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={handleShapeMenuKeyDown}
              >
                <span className="gw-shape-menu-title">Add shape</span>
                <button
                  type="button"
                  role="menuitem"
                  className="gw-chip-btn"
                  aria-label="Add triangle at stage centre"
                  onClick={() => handleAddPresetShape('triangle')}
                >
                  ▲ Triangle
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="gw-chip-btn"
                  aria-label="Add square at stage centre"
                  onClick={() => handleAddPresetShape('square')}
                >
                  ■ Square
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="gw-chip-btn"
                  aria-label="Add hexagon at stage centre"
                  onClick={() => handleAddPresetShape('hexagon')}
                >
                  ⬡ Hexagon
                </button>
              </div>
            )}

            {/* Error toast */}
            {state.lastError && (
              <div
                className={`gw-error-pill ${
                  selectedPane && draftPoints.length === 0 ? 'has-chord-bar' : ''
                }`}
                role="status"
              >
                {state.lastError}
              </div>
            )}

            {/* Onboarding hint pill */}
            {hint && (
              <div
                className="gw-hint-pill"
                onPointerDown={(e) => {
                  if (!playbackRef.current.audioUnlocked) {
                    e.stopPropagation();
                    applyPlaybackEvent('STAGE_TAP');
                  }
                }}
              >
                <span>{hint.text}</span>
                {hint.showSkip && (
                  <button
                    type="button"
                    className="gw-hint-skip"
                    aria-label="Skip tutorial hints"
                    onClick={(e) => {
                      e.stopPropagation();
                      void unlockAudioFromGesture();
                      dispatchOnboarding({ type: 'SKIP' });
                    }}
                  >
                    Skip
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right Rail (Desktop) / Stacked Controls (Mobile): Ray Controls + Band Row + Tool Tray */}
        <aside className="gw-rail gw-rail-right" aria-label="Ray controls, band, and tools">
          <section className="gw-panel gw-ray-bar" aria-label="Ray controls">
            <div className="gw-ray-row">
              <button
                type="button"
                className={`gw-play-btn ${playback.isPlaying ? 'is-playing' : ''}`}
                aria-label={playback.isPlaying ? 'Pause band and ray' : 'Play band and ray'}
                aria-pressed={playback.isPlaying}
                onClick={handleTogglePlay}
              >
                <span aria-hidden="true">{playback.isPlaying ? '⏸' : '▶'}</span>
                <span className="gw-desktop-label">{playback.isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <div className="gw-angle-group">
                <label className="gw-control-label" htmlFor="gw-angle-slider">
                  Ray
                </label>
                <input
                  id="gw-angle-slider"
                  type="range"
                  className="gw-range gw-range-angle"
                  min={0}
                  max={359}
                  step={1}
                  value={angleDegrees}
                  aria-label="Ray sweep angle in degrees"
                  onChange={(e) => {
                    const rad = (Number(e.target.value) * Math.PI) / 180;
                    dispatch({ type: 'SET_RAY', angle: rad, coalesce: true });
                    dispatchOnboarding({ type: 'ANGLE_CHANGED' });
                  }}
                  onPointerUp={() => dispatch({ type: 'COMMIT_DRAG' })}
                  onKeyUp={() => dispatch({ type: 'COMMIT_DRAG' })}
                  onBlur={() => dispatch({ type: 'COMMIT_DRAG' })}
                />
                <span className="gw-readout">{angleDegrees}°</span>
              </div>
            </div>
          </section>

          <BandRow
            groove={state.present.groove}
            onChangeGroove={handleChangeGroove}
            onCommitGroove={() => dispatch({ type: 'COMMIT_DRAG' })}
            onDrop={handleDrop}
            pulseVariationAndDrop={Boolean(hint?.pulseBand)}
          />

          <section className="gw-panel gw-tool-tray" aria-label="Editing tools">
            <button
              type="button"
              className={`gw-tool-btn is-reharm ${hint?.pulseReharm ? 'is-pulsing' : ''}`}
              aria-label={`${reharmButton}: ${reharmHint}`}
              title={reharmHint}
              disabled={state.present.panes.length === 0}
              onClick={handleReharm}
            >
              <span aria-hidden="true">✦</span>
              <span>{reharmButton}</span>
              <span className="gw-tool-sub">{reharmHint}</span>
            </button>
            <button
              type="button"
              className={`gw-tool-btn ${state.activeTool === 'draw' ? 'is-active' : ''}`}
              aria-label="Draw tool"
              aria-pressed={state.activeTool === 'draw'}
              onClick={() => switchTool('draw')}
            >
              <span aria-hidden="true">✎</span>
              <span>Draw</span>
            </button>
            <button
              type="button"
              className={`gw-tool-btn ${state.activeTool === 'edit' ? 'is-active' : ''}`}
              aria-label="Edit tool"
              aria-pressed={state.activeTool === 'edit'}
              onClick={() => switchTool('edit')}
            >
              <span aria-hidden="true">⬚</span>
              <span>Edit</span>
            </button>
            <button
              type="button"
              className={`gw-tool-btn ${state.activeTool === 'tint' ? 'is-active' : ''}`}
              aria-label="Tint tool"
              aria-pressed={state.activeTool === 'tint'}
              onClick={() => switchTool('tint')}
            >
              <span aria-hidden="true">◉</span>
              <span>Tint</span>
            </button>
            <button
              type="button"
              className="gw-tool-btn"
              aria-label="Undo"
              disabled={state.past.length === 0 && !state.dragOrigin}
              onClick={() => dispatch({ type: 'UNDO' })}
            >
              <span aria-hidden="true">↶</span>
              <span>Undo</span>
            </button>
            <button
              type="button"
              className="gw-tool-btn"
              aria-label="Redo"
              disabled={state.future.length === 0}
              onClick={() => dispatch({ type: 'REDO' })}
            >
              <span aria-hidden="true">↷</span>
              <span>Redo</span>
            </button>
            <button
              type="button"
              className="gw-tool-btn is-danger"
              aria-label="Delete selected pane"
              disabled={!state.selectedPaneId}
              onClick={() => {
                if (state.selectedPaneId) {
                  dispatch({ type: 'DELETE_PANE', paneId: state.selectedPaneId });
                }
              }}
            >
              <span aria-hidden="true">✕</span>
              <span>Delete</span>
            </button>
          </section>
        </aside>
      </main>
    </div>
  );
}
