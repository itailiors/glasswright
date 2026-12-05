import { chordFor, windowIsValid } from '../engine';
import { defaultGroove, normalizeWindow, periodFor } from '../groove';
import { colorById } from '../palette';
import type { Commission, GlassWindow } from '../types';
import { CHECK_REASONS } from './strings';

export type CheckResult = { ok: boolean; reasons: string[] };

/**
 * Checks whether `win` satisfies commission `c`.
 * Mode/key (`win.scale`, `win.root`) may differ from `c` and are intentionally not checked.
 */
export function checkWindowAgainst(win: GlassWindow, c: Commission): CheckResult {
  const reasons: string[] = [];

  // Old windows without a groove are migrated before validating.
  const migrated = normalizeWindow(win);
  if (migrated) win = migrated;
  const valid = windowIsValid(win);
  if (!valid) {
    reasons.push(CHECK_REASONS.invalidWindow);
    if (!win || !Array.isArray(win.panes)) {
      return { ok: false, reasons };
    }
  }

  // The day's starter panes (ids `starter-N`) alone never complete a commission.
  if (!win.panes.some((pane) => !pane.id.startsWith('starter-'))) {
    reasons.push(CHECK_REASONS.noPlayerPane);
  }

  const minPanes = Math.min(3, Math.max(1, c.maxPanes));
  if (win.panes.length < minPanes) {
    reasons.push(minPanes >= 3 ? CHECK_REASONS.tooFewPanes : CHECK_REASONS.tooFewPanesTwo);
  }
  if (win.panes.length > c.maxPanes) {
    reasons.push(CHECK_REASONS.tooManyPanes);
  }

  const allowed = new Set(c.allowedColorIds);
  if (win.panes.some((pane) => !allowed.has(pane.colorId))) {
    reasons.push(CHECK_REASONS.forbiddenColor);
  }

  const distinctSymbols = new Set<string>();
  for (let i = 0; i < win.panes.length; i++) {
    const cid = win.panes[i].colorId;
    if (!colorById(cid)) continue;
    distinctSymbols.add(chordFor(win, cid).symbol);
  }

  const possibleSymbols = new Set<string>();
  for (let i = 0; i < c.allowedColorIds.length; i++) {
    const cid = c.allowedColorIds[i];
    if (!colorById(cid)) continue;
    possibleSymbols.add(chordFor(win, cid).symbol);
  }

  const desiredDistinct = c.maxPanes >= 4 ? 3 : 2;
  const requiredDistinct = Math.min(desiredDistinct, Math.max(1, possibleSymbols.size));
  if (distinctSymbols.size < requiredDistinct) {
    reasons.push(
      requiredDistinct >= 3 ? CHECK_REASONS.tooFewChordsThree : CHECK_REASONS.tooFewChordsTwo,
    );
  }

  return { ok: reasons.length === 0, reasons };
}

/** Creates an empty starter window seeded with the commission's suggested key/mode. */
export function starterWindowFor(c: Commission): GlassWindow {
  return {
    version: 1,
    panes: [],
    scale: c.scale,
    root: c.root,
    richness: 'seventh',
    ray: { periodSec: periodFor(defaultGroove()), angle: 0 },
    groove: defaultGroove(),
  };
}
