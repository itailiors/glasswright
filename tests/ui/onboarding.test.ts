import { describe, expect, it } from 'vitest';
import { windowIsValid } from '../../src/engine';
import { defaultGroove, periodFor } from '../../src/groove';
import type { Commission } from '../../src/types';
import {
  DRAFT_STORAGE_KEY,
  ONBOARDED_STORAGE_KEY,
  ONBOARDING_HINTS,
  type StorageLike,
  createInitialOnboardingState,
  getOnboardingHint,
  isOnboarded,
  loadDraft,
  markOnboarded,
  onboardingReducer,
  pickOnboardingColorId,
  restoreDraftOrDefault,
  saveDraft,
} from '../../src/ui/onboarding';
import { createStarterWindow } from '../../src/ui/state';

function createMockStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

describe('onboarding hint state machine', () => {
  it('transitions unlock -> draw -> reharm -> band -> done on real user events', () => {
    let s = createInitialOnboardingState(false);
    expect(s.step).toBe('unlock');
    expect(getOnboardingHint(s)?.text).toBe(ONBOARDING_HINTS.unlock);
    expect(getOnboardingHint(s)?.text).toBe('Tap to hear the track');

    // First tap unlocks audio and moves to draw with ghost triangle
    s = onboardingReducer(s, { type: 'AUDIO_UNLOCKED' });
    expect(s.step).toBe('draw');
    expect(s.audioUnlocked).toBe(true);
    const drawHint = getOnboardingHint(s);
    expect(drawHint?.text).toBe(ONBOARDING_HINTS.draw);
    expect(drawHint?.showGhostTriangle).toBe(true);

    // Adding first pane moves to reharm hint with pulsing Reharm button
    s = onboardingReducer(s, { type: 'PANE_ADDED' });
    expect(s.step).toBe('reharm');
    const reharmHintState = getOnboardingHint(s);
    expect(reharmHintState?.text).toBe('Press Reharm');
    expect(reharmHintState?.pulseReharm).toBe(true);
    expect(reharmHintState?.pulseBand).toBe(false);

    // Using Reharm moves to band hint ("Try Variation and Drop")
    s = onboardingReducer(s, { type: 'REHARM_USED' });
    expect(s.step).toBe('band');
    const bandHintState = getOnboardingHint(s);
    expect(bandHintState?.text).toBe('Try Variation and Drop');
    expect(bandHintState?.pulseReharm).toBe(false);
    expect(bandHintState?.pulseBand).toBe(true);

    // Using Variation or Drop finishes onboarding & triggers commission pulse
    s = onboardingReducer(s, { type: 'BAND_USED' });
    expect(s.step).toBe('done');
    expect(s.onboarded).toBe(true);
    expect(s.pulseCommission).toBe(true);
    expect(getOnboardingHint(s)).toBeNull();

    s = onboardingReducer(s, { type: 'COMMISSION_PULSE_DONE' });
    expect(s.pulseCommission).toBe(false);
  });

  it('supports timeouts from reharm and band steps, skip from any step, and already-onboarded users', () => {
    let s = createInitialOnboardingState(false);
    s = onboardingReducer(s, { type: 'AUDIO_UNLOCKED' });
    s = onboardingReducer(s, { type: 'PANE_ADDED' });
    s = onboardingReducer(s, { type: 'REHARM_HINT_TIMEOUT' });
    expect(s.step).toBe('band');
    s = onboardingReducer(s, { type: 'BAND_HINT_TIMEOUT' });
    expect(s.step).toBe('done');
    expect(s.onboarded).toBe(true);

    // Skip immediately from unlock
    let skipped = createInitialOnboardingState(false);
    skipped = onboardingReducer(skipped, { type: 'SKIP' });
    expect(skipped.step).toBe('done');
    expect(skipped.onboarded).toBe(true);

    // Already onboarded user still sees audio unlock pill until first tap, then jumps to done
    let returning = createInitialOnboardingState(true);
    expect(getOnboardingHint(returning)?.text).toBe('Tap to hear the track');
    expect(getOnboardingHint(returning)?.showSkip).toBe(false);
    returning = onboardingReducer(returning, { type: 'AUDIO_UNLOCKED' });
    expect(returning.step).toBe('done');
    expect(getOnboardingHint(returning)).toBeNull();
  });
});

describe('draft and onboarded storage persistence', () => {
  it('saves and loads valid GlassWindow drafts with groove and without undo history', () => {
    const storage = createMockStorage();
    expect(isOnboarded(storage)).toBe(false);
    markOnboarded(storage);
    expect(isOnboarded(storage)).toBe(true);
    expect(storage.getItem(ONBOARDED_STORAGE_KEY)).toBe('1');

    const win = { ...createStarterWindow(), richness: 'seventh' as const };
    expect(saveDraft(win, storage)).toBe(true);
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsedRaw = JSON.parse(raw!);
    expect(parsedRaw).not.toHaveProperty('past');
    expect(parsedRaw).toHaveProperty('richness', 'seventh');
    expect(parsedRaw).toHaveProperty('groove');
    expect(parsedRaw.groove).toEqual(defaultGroove('lofi'));
    expect(loadDraft(storage)).toEqual(win);

    // Corrupt or invalid data safely returns null
    storage.setItem(DRAFT_STORAGE_KEY, '{bad json');
    expect(loadDraft(storage)).toBeNull();
    storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({ version: 99 }));
    expect(loadDraft(storage)).toBeNull();
  });

  it('migrates old drafts missing groove into Lo-fi defaults with derived periodSec', () => {
    const storage = createMockStorage();
    const lofi = defaultGroove('lofi');

    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        scale: 'dorian',
        root: 62,
        richness: 'seventh',
        ray: { periodSec: 4, angle: 0.75 },
        panes: [
          {
            id: 'old-1',
            colorId: 'c0',
            points: [
              { x: 0.1, y: 0.1 },
              { x: 0.4, y: 0.1 },
              { x: 0.25, y: 0.5 },
            ],
          },
        ],
      }),
    );

    const migrated = loadDraft(storage);
    expect(migrated).not.toBeNull();
    expect(windowIsValid(migrated!)).toBe(true);
    expect(migrated!.groove).toEqual(lofi);
    expect(migrated!.ray.periodSec).toBeCloseTo(periodFor(lofi), 9);
    expect(migrated!.ray.angle).toBe(0.75);
    expect(migrated!.scale).toBe('dorian');
  });

  it('safely discards legacy pentatonic or richness-missing drafts and restores default starter', () => {
    const storage = createMockStorage();

    // Legacy v1 draft with 'pentatonic' scale and missing richness
    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        scale: 'pentatonic',
        root: 60,
        ray: { periodSec: 4, angle: 0 },
        panes: [],
      }),
    );
    expect(loadDraft(storage)).toBeNull();
    expect(storage.getItem(DRAFT_STORAGE_KEY)).toBeNull();

    // Legacy draft with 'pentatonic' scale even if richness is present
    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        scale: 'pentatonic',
        root: 60,
        richness: 'seventh',
        ray: { periodSec: 4, angle: 0 },
        panes: [],
      }),
    );
    const restoredFromPent = restoreDraftOrDefault(storage);
    expect(windowIsValid(restoredFromPent)).toBe(true);
    expect(restoredFromPent.scale).toBe('major');
    expect(restoredFromPent.richness).toBe('ninth');
    expect(restoredFromPent.groove).toEqual(defaultGroove('lofi'));
    expect(storage.getItem(DRAFT_STORAGE_KEY)).toBeNull();

    // Draft with valid mode 'dorian' but missing richness is also discarded safely
    storage.setItem(
      DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        scale: 'dorian',
        root: 62,
        ray: { periodSec: 4, angle: 0 },
        panes: [],
      }),
    );
    expect(loadDraft(storage)).toBeNull();
    expect(storage.getItem(DRAFT_STORAGE_KEY)).toBeNull();
    const restoredFromMissingRichness = restoreDraftOrDefault(storage);
    expect(windowIsValid(restoredFromMissingRichness)).toBe(true);
    expect(restoredFromMissingRichness.richness).toBe('ninth');
    expect(restoredFromMissingRichness.groove).toEqual(defaultGroove('lofi'));
  });

  it('picks an unused bright allowed colour for onboarding draw step', () => {
    const win = createStarterWindow(); // uses c1, c4, c0, c5
    expect(pickOnboardingColorId(win, null)).toBe('c6');

    const comm: Commission = {
      date: '2026-12-05',
      title: 'Test',
      blurb: 'Test',
      scale: 'major',
      root: 60,
      maxPanes: 5,
      allowedColorIds: ['c1', 'c4', 'c0', 'c5', 'c7'],
      shareCaption: 'Test',
    };
    expect(pickOnboardingColorId(win, comm)).toBe('c7');
  });
});
