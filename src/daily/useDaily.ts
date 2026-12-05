import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GlassWindow } from '../types';
import { checkWindowAgainst, type CheckResult } from './check';
import { dateFromUrl, localDateString } from './date';
import { commissionFor, type DailyCommission } from './pick';
import { currentStreak, isDone, markDone } from './progress';

export type UseDailyResult = {
  today: string;
  commission: DailyCommission;
  done: boolean;
  streak: number;
  complete: (win: GlassWindow) => CheckResult;
};

function resolveToday(): string {
  if (typeof window !== 'undefined' && window.location) {
    const fromUrl = dateFromUrl(window.location.search);
    if (fromUrl) return fromUrl;
  }
  return localDateString();
}

/**
 * React hook providing today's daily commission, completion state, streak, and submission check.
 * Supports `?date=YYYY-MM-DD` for dev testing and updates automatically when the local date rolls over.
 */
export function useDaily(): UseDailyResult {
  const [today, setToday] = useState<string>(() => resolveToday());
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const syncDate = (): void => {
      const next = resolveToday();
      setToday((prev) => (prev === next ? prev : next));
    };

    const timerId = setInterval(syncDate, 60_000);
    const onVisibilityChange = (): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncDate();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      clearInterval(timerId);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, []);

  const commission = useMemo(() => commissionFor(today), [today]);

  const done = useMemo(() => {
    void revision;
    return isDone(today);
  }, [today, revision]);

  const streak = useMemo(() => {
    void revision;
    return currentStreak(today);
  }, [today, revision]);

  const complete = useCallback(
    (win: GlassWindow): CheckResult => {
      const result = checkWindowAgainst(win, commission);
      if (result.ok) {
        markDone(today);
        setRevision((r) => r + 1);
      }
      return result;
    },
    [commission, today],
  );

  return {
    today,
    commission,
    done,
    streak,
    complete,
  };
}
