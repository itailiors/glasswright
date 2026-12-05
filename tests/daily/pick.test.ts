import { describe, expect, it } from 'vitest';
import { LIMITS, THEMES } from '../../src/content';
import { EPOCH_DATE, addDays, commissionFor } from '../../src/daily';
import { PALETTE } from '../../src/palette';
import type { ScaleId } from '../../src/types';

const VALID_SCALES = new Set<ScaleId>([
  'major',
  'minor',
  'dorian',
  'lydian',
  'mixolydian',
  'phrygian',
]);
const VALID_COLOR_IDS = new Set(PALETTE.map((c) => c.id));
const ERA_SIZE = THEMES.length * LIMITS.length; // 60 * 14 = 840

describe('commissionFor', () => {
  it('is deterministic and returns defensive copies of arrays', () => {
    const a = commissionFor('2027-05-19');
    const b = commissionFor('2027-05-19');
    expect(a).toEqual(b);

    a.allowedColorIds.push('c99');
    a.suggestedColors.push('c99');
    const c = commissionFor('2027-05-19');
    expect(c.allowedColorIds).not.toContain('c99');
    expect(c.suggestedColors).not.toContain('c99');
  });

  it('has no consecutive-day theme repeats, keeps 14-day window clean, and validates all fields across 3000 days', () => {
    const recentThemes: string[] = [];
    const eraPairs = new Map<number, Set<string>>();

    let dateStr = EPOCH_DATE;
    for (let day = 1; day <= 3000; day++) {
      const c = commissionFor(dateStr);
      expect(c.number).toBe(day);
      expect(c.date).toBe(dateStr);

      // No consecutive-day theme repeat (including across era boundaries)
      if (recentThemes.length > 0) {
        expect(c.themeId, `Consecutive theme repeat on day ${day} (${dateStr})`).not.toBe(
          recentThemes[recentThemes.length - 1],
        );
      }

      // No theme repeated within any 14-day window
      expect(recentThemes, `14-day theme repeat on day ${day} (${dateStr})`).not.toContain(
        c.themeId,
      );
      recentThemes.push(c.themeId);
      if (recentThemes.length > 13) {
        recentThemes.shift();
      }

      // Every (theme, limit) pair unique within its era
      const era = Math.floor((day - 1) / ERA_SIZE);
      let seen = eraPairs.get(era);
      if (!seen) {
        seen = new Set<string>();
        eraPairs.set(era, seen);
      }
      const pairKey = `${c.themeId}::${c.limitId}`;
      expect(seen.has(pairKey), `Duplicate pair ${pairKey} in era ${era}`).toBe(false);
      seen.add(pairKey);

      // Field validity checks
      expect(c.title.trim().length, `Empty title on day ${day}`).toBeGreaterThan(0);
      expect(c.blurb.trim().length, `Empty blurb on day ${day}`).toBeGreaterThan(0);
      expect(c.hint.trim().length, `Empty hint on day ${day}`).toBeGreaterThan(0);
      expect(Number.isInteger(c.maxPanes), `Non-int maxPanes on day ${day}`).toBe(true);
      expect(c.maxPanes, `maxPanes out of range on day ${day}`).toBeGreaterThanOrEqual(2);
      expect(c.maxPanes, `maxPanes out of range on day ${day}`).toBeLessThanOrEqual(12);

      expect(c.allowedColorIds.length, `Empty allowedColorIds on day ${day}`).toBeGreaterThan(0);
      for (const cid of c.allowedColorIds) {
        expect(VALID_COLOR_IDS.has(cid), `Invalid color ${cid} on day ${day}`).toBe(true);
      }
      for (const cid of c.suggestedColors) {
        expect(VALID_COLOR_IDS.has(cid), `Invalid suggestedColor ${cid} on day ${day}`).toBe(true);
      }

      expect(VALID_SCALES.has(c.scale), `Invalid scale ${c.scale} on day ${day}`).toBe(true);
      expect(Number.isInteger(c.root), `Non-int root on day ${day}`).toBe(true);
      expect(c.root, `root out of range on day ${day}`).toBeGreaterThanOrEqual(55);
      expect(c.root, `root out of range on day ${day}`).toBeLessThanOrEqual(67);
      expect(c.shareCaption.length, `shareCaption > 140 on day ${day}`).toBeLessThanOrEqual(140);

      dateStr = addDays(dateStr, 1);
    }
  });

  it('uses all 840 (theme, limit) pairs exactly once in each of the first two eras', () => {
    const era0Pairs = new Set<string>();
    const era1Pairs = new Set<string>();

    let dateStr = EPOCH_DATE;
    for (let day = 1; day <= ERA_SIZE * 2; day++) {
      const c = commissionFor(dateStr);
      const pairKey = `${c.themeId}::${c.limitId}`;
      if (day <= ERA_SIZE) {
        era0Pairs.add(pairKey);
      } else {
        era1Pairs.add(pairKey);
      }
      dateStr = addDays(dateStr, 1);
    }

    expect(era0Pairs.size).toBe(ERA_SIZE);
    expect(era1Pairs.size).toBe(ERA_SIZE);

    for (const theme of THEMES) {
      for (const limit of LIMITS) {
        const key = `${theme.id}::${limit.id}`;
        expect(era0Pairs.has(key), `Missing ${key} in era 0`).toBe(true);
        expect(era1Pairs.has(key), `Missing ${key} in era 1`).toBe(true);
      }
    }
  });
});
