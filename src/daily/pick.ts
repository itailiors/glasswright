import { LIMITS, THEMES, shareCaption } from '../content';
import { PALETTE } from '../palette';
import type { Commission } from '../types';
import { EPOCH_DATE, dayNumber, isValidDateString } from './date';

export type DailyCommission = Commission & {
  themeId: string;
  limitId: string;
  hint: string;
  suggestedColors: string[];
  number: number;
};

const N_THEMES = THEMES.length;
const N_LIMITS = LIMITS.length;
const ERA_SIZE = N_THEMES * N_LIMITS;
const WINDOW_LOOKBACK = 13; // Enforces a 14-day window (13 preceding days) without theme repeats.

/** Local deterministic Mulberry32 PRNG returning values in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function themeOf(pairIdx: number): number {
  return Math.floor(pairIdx / N_LIMITS);
}

function themeAt(pairs: Int32Array, prevTail: readonly number[], idx: number): number {
  if (idx >= 0) return themeOf(pairs[idx]);
  const tailIdx = prevTail.length + idx;
  return tailIdx >= 0 ? prevTail[tailIdx] : -1;
}

function hasWindowConflictAt(
  pairs: Int32Array,
  prevTail: readonly number[],
  idx: number,
  candidateTheme: number,
): boolean {
  for (let d = 1; d <= WINDOW_LOOKBACK; d++) {
    if (themeAt(pairs, prevTail, idx - d) === candidateTheme) {
      return true;
    }
  }
  return false;
}

function swapPairs(pairs: Int32Array, a: number, b: number): void {
  const tmp = pairs[a];
  pairs[a] = pairs[b];
  pairs[b] = tmp;
}

function noWindowConflictAround(
  pairs: Int32Array,
  prevTail: readonly number[],
  pos: number,
  maxIdx: number,
): boolean {
  const t = themeOf(pairs[pos]);
  for (let d = 1; d <= WINDOW_LOOKBACK; d++) {
    if (themeAt(pairs, prevTail, pos - d) === t) return false;
    if (pos + d <= maxIdx && themeOf(pairs[pos + d]) === t) return false;
  }
  return true;
}

function noConsecutiveConflictAt(
  pairs: Int32Array,
  prevTail: readonly number[],
  pos: number,
  maxIdx: number,
): boolean {
  const t = themeOf(pairs[pos]);
  if (themeAt(pairs, prevTail, pos - 1) === t) return false;
  if (pos + 1 <= maxIdx && themeOf(pairs[pos + 1]) === t) return false;
  return true;
}

/**
 * Deterministic era schedule builder (60 themes x 14 limits = 840 unique pairs per era).
 *
 * Swap-fixup rule (preserves exact 1-to-1 permutation of all 840 pairs):
 * 1. Shuffle 0..839 with `mulberry32(era)`.
 * 2. Walk `i = 0..839`, checking the preceding 13 days (including across the era boundary from
 *    era `e - 1`'s tail):
 *    - Pass 1 (forward 14-day window swap): find the earliest `j > i` whose theme has not appeared
 *      in `[i - 13 .. i - 1]` and swap `pairs[i]` with `pairs[j]`.
 *    - Pass 2 (backward 14-day window repair swap): if Pass 1 finds no candidate (near era end),
 *      find the earliest `k < i` where swapping `pairs[i]` and `pairs[k]` introduces no 14-day
 *      conflict at either `k` or `i`.
 *    - Pass 3 (mandatory consecutive-day fallback): if 14-day uniqueness is impossible, find the
 *      earliest `j > i` with a different theme from day `i - 1` (or `k < i` with no consecutive
 *      conflict at `k` or `i`) and swap.
 */
function buildEraSchedule(era: number, prevSchedule: Int32Array | null): Int32Array {
  const pairs = new Int32Array(ERA_SIZE);
  for (let i = 0; i < ERA_SIZE; i++) {
    pairs[i] = i;
  }

  const rng = mulberry32(era);
  for (let i = ERA_SIZE - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    swapPairs(pairs, i, j);
  }

  const prevTail: number[] = [];
  if (prevSchedule) {
    const start = Math.max(0, prevSchedule.length - WINDOW_LOOKBACK);
    for (let idx = start; idx < prevSchedule.length; idx++) {
      prevTail.push(themeOf(prevSchedule[idx]));
    }
  }

  for (let i = 0; i < ERA_SIZE; i++) {
    const currentTheme = themeOf(pairs[i]);
    if (!hasWindowConflictAt(pairs, prevTail, i, currentTheme)) {
      continue;
    }

    // Pass 1: forward 14-day window swap
    let swapped = false;
    for (let j = i + 1; j < ERA_SIZE; j++) {
      if (!hasWindowConflictAt(pairs, prevTail, i, themeOf(pairs[j]))) {
        swapPairs(pairs, i, j);
        swapped = true;
        break;
      }
    }
    if (swapped) continue;

    // Pass 2: backward 14-day window repair swap
    for (let k = 0; k < i; k++) {
      swapPairs(pairs, i, k);
      if (
        noWindowConflictAround(pairs, prevTail, k, i) &&
        noWindowConflictAround(pairs, prevTail, i, i)
      ) {
        swapped = true;
        break;
      }
      swapPairs(pairs, i, k);
    }
    if (swapped) continue;

    // Pass 3a: forward mandatory consecutive-day swap
    const prevTheme = themeAt(pairs, prevTail, i - 1);
    for (let j = i + 1; j < ERA_SIZE; j++) {
      if (themeOf(pairs[j]) !== prevTheme) {
        swapPairs(pairs, i, j);
        swapped = true;
        break;
      }
    }
    if (swapped) continue;

    // Pass 3b: backward consecutive-day repair swap
    for (let k = 0; k < i; k++) {
      swapPairs(pairs, i, k);
      if (
        noConsecutiveConflictAt(pairs, prevTail, k, i) &&
        noConsecutiveConflictAt(pairs, prevTail, i, i)
      ) {
        break;
      }
      swapPairs(pairs, i, k);
    }
  }

  return pairs;
}

const eraCache = new Map<number, Int32Array>();

function scheduleForEra(era: number): Int32Array {
  const existing = eraCache.get(era);
  if (existing) return existing;

  for (let e = 0; e <= era; e++) {
    if (!eraCache.has(e)) {
      const prev = e > 0 ? (eraCache.get(e - 1) ?? null) : null;
      eraCache.set(e, buildEraSchedule(e, prev));
    }
  }
  return eraCache.get(era)!;
}

/** Deterministically selects the daily commission for a local `YYYY-MM-DD` date string. */
export function commissionFor(dateStr: string): DailyCommission {
  const safeDate = isValidDateString(dateStr) ? dateStr : EPOCH_DATE;
  const num = dayNumber(safeDate);
  const idx = num - 1;
  const era = Math.floor(idx / ERA_SIZE);
  const slot = idx % ERA_SIZE;

  const pairIdx = scheduleForEra(era)[slot];
  const theme = THEMES[themeOf(pairIdx)];
  const limit = LIMITS[pairIdx % N_LIMITS];

  const allowedColorIds =
    limit.allowedColorIds.length > 0
      ? [...limit.allowedColorIds]
      : PALETTE.map((color) => color.id);
  const suggestedColors = [...theme.suggestedColors];

  return {
    date: safeDate,
    title: theme.title,
    blurb: theme.blurb,
    scale: theme.scale,
    root: theme.root,
    maxPanes: limit.maxPanes,
    allowedColorIds,
    shareCaption: shareCaption(theme, idx, limit.maxPanes, safeDate),
    themeId: theme.id,
    limitId: limit.id,
    hint: theme.progressionHint,
    suggestedColors,
    number: num,
  };
}
