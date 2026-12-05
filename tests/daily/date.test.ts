import { describe, expect, it } from 'vitest';
import {
  EPOCH_DATE,
  addDays,
  dateFromUrl,
  dayNumber,
  isValidDateString,
  localDateString,
} from '../../src/daily';

describe('isValidDateString', () => {
  it('accepts valid calendar dates including leap days', () => {
    expect(isValidDateString('2026-12-01')).toBe(true);
    expect(isValidDateString('2028-02-29')).toBe(true);
    expect(isValidDateString('2000-02-29')).toBe(true);
    expect(isValidDateString('2027-01-31')).toBe(true);
  });

  it('rejects invalid formats and nonexistent calendar dates', () => {
    expect(isValidDateString('')).toBe(false);
    expect(isValidDateString('2026-2-1')).toBe(false);
    expect(isValidDateString('2026/12/01')).toBe(false);
    expect(isValidDateString('2026-00-10')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('2026-02-29')).toBe(false); // 2026 is not a leap year
    expect(isValidDateString('2026-04-31')).toBe(false);
    expect(isValidDateString('2026-12-01T00:00:00Z')).toBe(false);
  });
});

describe('localDateString', () => {
  it('formats a Date using local calendar fields with zero-padding', () => {
    const d1 = new Date(2026, 0, 5, 23, 59, 59);
    expect(localDateString(d1)).toBe('2026-01-05');

    const d2 = new Date(2026, 11, 31, 0, 0, 1);
    expect(localDateString(d2)).toBe('2026-12-31');
  });
});

describe('dayNumber', () => {
  it('returns 1 on epoch and clamps dates before epoch to 1', () => {
    expect(dayNumber(EPOCH_DATE)).toBe(1);
    expect(dayNumber('2026-11-30')).toBe(1);
    expect(dayNumber('2020-01-01')).toBe(1);
    expect(dayNumber('invalid')).toBe(1);
  });

  it('increments monotonically by 1 across DST transition dates and leap years', () => {
    // US & EU spring-forward and fall-back transition dates
    expect(dayNumber('2027-03-15') - dayNumber('2027-03-14')).toBe(1);
    expect(dayNumber('2027-03-29') - dayNumber('2027-03-28')).toBe(1);
    expect(dayNumber('2027-10-31') - dayNumber('2027-10-30')).toBe(1);
    expect(dayNumber('2027-11-08') - dayNumber('2027-11-07')).toBe(1);

    // Leap year boundary
    expect(dayNumber('2028-02-29') - dayNumber('2028-02-28')).toBe(1);
    expect(dayNumber('2028-03-01') - dayNumber('2028-02-29')).toBe(1);
  });

  it('is strictly monotonic across 3000 consecutive days starting at epoch', () => {
    let cursor = EPOCH_DATE;
    for (let i = 1; i <= 3000; i++) {
      expect(dayNumber(cursor)).toBe(i);
      cursor = addDays(cursor, 1);
    }
  });
});

describe('dateFromUrl', () => {
  it('parses and validates ?date=YYYY-MM-DD', () => {
    expect(dateFromUrl('?date=2027-04-15')).toBe('2027-04-15');
    expect(dateFromUrl('?foo=1&date=2028-02-29&bar=2')).toBe('2028-02-29');
    expect(dateFromUrl('date=2026-12-05')).toBe('2026-12-05');
  });

  it('returns null for missing or invalid date query params', () => {
    expect(dateFromUrl('')).toBeNull();
    expect(dateFromUrl('?foo=bar')).toBeNull();
    expect(dateFromUrl('?date=2026-02-29')).toBeNull();
    expect(dateFromUrl('?date=not-a-date')).toBeNull();
  });
});
