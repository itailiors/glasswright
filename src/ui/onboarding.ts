import { windowIsValid } from '../engine';
import { normalizeWindow, periodFor } from '../groove';
import { PALETTE } from '../palette';
import type { Commission, GlassWindow } from '../types';
import { createStarterWindow } from './state';

export const ONBOARDED_STORAGE_KEY = 'glasswright.onboarded';
export const DRAFT_STORAGE_KEY = 'glasswright.draft.v1';
export const DRAFT_DEBOUNCE_MS = 400;

export const ONBOARDING_HINTS = {
  unlock: 'Tap to hear the track',
  draw: 'Draw a shape — each colour is a chord',
  reharm: 'Press Reharm',
  band: 'Try Variation and Drop',
} as const;

export type OnboardingStep = 'unlock' | 'draw' | 'reharm' | 'band' | 'done';

export type OnboardingState = {
  step: OnboardingStep;
  audioUnlocked: boolean;
  onboarded: boolean;
  pulseCommission: boolean;
};

export type OnboardingEvent =
  | { type: 'AUDIO_UNLOCKED' }
  | { type: 'PANE_ADDED' }
  | { type: 'REHARM_USED' }
  | { type: 'REHARM_HINT_TIMEOUT' }
  | { type: 'BAND_USED' }
  | { type: 'BAND_HINT_TIMEOUT' }
  | { type: 'ANGLE_CHANGED' }
  | { type: 'ANGLE_HINT_TIMEOUT' }
  | { type: 'COMMISSION_PULSE_DONE' }
  | { type: 'SKIP' };

export type OnboardingHint = {
  text: string;
  showSkip: boolean;
  showGhostTriangle: boolean;
  pulseReharm: boolean;
  pulseBand: boolean;
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

export function createInitialOnboardingState(alreadyOnboarded: boolean): OnboardingState {
  return {
    step: 'unlock',
    audioUnlocked: false,
    onboarded: alreadyOnboarded,
    pulseCommission: false,
  };
}

export function onboardingReducer(
  state: OnboardingState,
  event: OnboardingEvent,
): OnboardingState {
  switch (event.type) {
    case 'AUDIO_UNLOCKED': {
      if (state.audioUnlocked) return state;
      const nextStep: OnboardingStep = state.onboarded ? 'done' : 'draw';
      return {
        ...state,
        audioUnlocked: true,
        step: state.step === 'unlock' ? nextStep : state.step,
      };
    }

    case 'PANE_ADDED': {
      if (state.step !== 'draw') return state;
      return {
        ...state,
        step: 'reharm',
      };
    }

    case 'REHARM_USED':
    case 'REHARM_HINT_TIMEOUT': {
      if (state.step !== 'reharm') return state;
      return {
        ...state,
        step: 'band',
      };
    }

    case 'BAND_USED':
    case 'BAND_HINT_TIMEOUT':
    case 'ANGLE_CHANGED':
    case 'ANGLE_HINT_TIMEOUT': {
      if (state.step !== 'band') return state;
      return {
        ...state,
        step: 'done',
        onboarded: true,
        pulseCommission: true,
      };
    }

    case 'COMMISSION_PULSE_DONE': {
      return state.pulseCommission ? { ...state, pulseCommission: false } : state;
    }

    case 'SKIP': {
      return {
        ...state,
        step: 'done',
        onboarded: true,
        pulseCommission: false,
      };
    }
  }
}

export function getOnboardingHint(state: OnboardingState): OnboardingHint | null {
  if (!state.audioUnlocked) {
    return {
      text: ONBOARDING_HINTS.unlock,
      showSkip: !state.onboarded,
      showGhostTriangle: false,
      pulseReharm: false,
      pulseBand: false,
    };
  }
  if (state.step === 'draw') {
    return {
      text: ONBOARDING_HINTS.draw,
      showSkip: true,
      showGhostTriangle: true,
      pulseReharm: false,
      pulseBand: false,
    };
  }
  if (state.step === 'reharm') {
    return {
      text: ONBOARDING_HINTS.reharm,
      showSkip: true,
      showGhostTriangle: false,
      pulseReharm: true,
      pulseBand: false,
    };
  }
  if (state.step === 'band') {
    return {
      text: ONBOARDING_HINTS.band,
      showSkip: true,
      showGhostTriangle: false,
      pulseReharm: false,
      pulseBand: true,
    };
  }
  return null;
}

export function isOnboarded(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(ONBOARDED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboarded(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(ONBOARDED_STORAGE_KEY, '1');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/** Loads a previously saved GlassWindow draft if valid (normalizing groove first); discards invalid drafts safely. */
export function loadDraft(storage: StorageLike | null = defaultStorage()): GlassWindow | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const normalized = normalizeWindow(parsed);
    if (!normalized || !windowIsValid(normalized)) {
      try {
        storage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // Ignore storage removal errors
      }
      return null;
    }
    return normalized;
  } catch {
    try {
      storage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore storage removal errors
    }
    return null;
  }
}

/** Restores a valid saved draft or falls back to a fresh starter window. */
export function restoreDraftOrDefault(
  storage: StorageLike | null = defaultStorage(),
  commission: Commission | null = null,
): GlassWindow {
  return loadDraft(storage) ?? createStarterWindow(commission);
}

/** Saves only the current GlassWindow to `glasswright.draft.v1` (never undo history). */
export function saveDraft(
  win: GlassWindow,
  storage: StorageLike | null = defaultStorage(),
): boolean {
  if (!storage || !windowIsValid(win)) return false;
  try {
    const clean: GlassWindow = {
      version: 1,
      panes: win.panes,
      scale: win.scale,
      root: win.root,
      richness: win.richness,
      groove: {
        ...win.groove,
        layers: { ...win.groove.layers },
      },
      ray: {
        angle: win.ray.angle,
        periodSec: periodFor(win.groove),
      },
    };
    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

/** Picks an unused bright allowed colour for the onboarding draw step. */
export function pickOnboardingColorId(
  win: GlassWindow,
  commission: Commission | null,
): string {
  const used = new Set(win.panes.map((p) => p.colorId));
  const allowed = commission?.allowedColorIds?.length
    ? commission.allowedColorIds
    : PALETTE.map((c) => c.id);
  const brightOrder = ['c6', 'c7', 'c4', 'c5', 'c3', 'c1', 'c2', 'c0'];

  for (let i = 0; i < brightOrder.length; i++) {
    const id = brightOrder[i];
    if (allowed.includes(id) && !used.has(id)) {
      return id;
    }
  }
  for (let i = 0; i < allowed.length; i++) {
    if (!used.has(allowed[i])) return allowed[i];
  }
  return allowed[0] ?? 'c6';
}
