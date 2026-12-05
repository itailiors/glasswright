const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export const EPOCH_DATE = '2026-12-01';

/** Returns true if `dateStr` is a valid calendar date in `YYYY-MM-DD` format. */
export function isValidDateString(dateStr: string): boolean {
  if (typeof dateStr !== 'string') return false;
  const match = DATE_RE.exec(dateStr);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const dt = new Date(0);
  dt.setUTCFullYear(year, month - 1, day);
  dt.setUTCHours(0, 0, 0, 0);

  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/** Formats `d` (default now) as `YYYY-MM-DD` in the player's local calendar. */
export function localDateString(d: Date = new Date()): string {
  const year = String(d.getFullYear()).padStart(4, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Converts a valid `YYYY-MM-DD` string to an integer UTC day index. */
export function utcDayIndex(dateStr: string): number {
  const match = DATE_RE.exec(dateStr);
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(0);
  dt.setUTCFullYear(year, month - 1, day);
  dt.setUTCHours(0, 0, 0, 0);
  return Math.round(dt.getTime() / MS_PER_DAY);
}

const EPOCH_DAY_INDEX = utcDayIndex(EPOCH_DATE);

/**
 * Returns 1-based commission day number since `EPOCH_DATE` ('2026-12-01' = 1).
 * Dates before epoch (or invalid strings) clamp to 1. Uses UTC math so DST never shifts it.
 */
export function dayNumber(dateStr: string): number {
  if (!isValidDateString(dateStr)) return 1;
  return Math.max(1, utcDayIndex(dateStr) - EPOCH_DAY_INDEX + 1);
}

/** Adds `deltaDays` (truncated integer) to a `YYYY-MM-DD` string using UTC calendar math. */
export function addDays(dateStr: string, deltaDays: number): string {
  const base = isValidDateString(dateStr) ? dateStr : EPOCH_DATE;
  const targetMs = (utcDayIndex(base) + Math.trunc(deltaDays)) * MS_PER_DAY;
  const dt = new Date(targetMs);
  const year = String(dt.getUTCFullYear()).padStart(4, '0');
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Extracts and validates `?date=YYYY-MM-DD` from a URL query string for dev testing. */
export function dateFromUrl(search: string): string | null {
  if (typeof search !== 'string' || search.length === 0) return null;
  const raw = new URLSearchParams(search).get('date');
  if (raw === null || !isValidDateString(raw)) return null;
  return raw;
}
