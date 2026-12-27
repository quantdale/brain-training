import { useCallback, useEffect, useRef, useState } from 'react';

import type { AppDatabase } from '@/db';
import { getDb } from '@/db';

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
}

export type DbDataStatus = 'loading' | 'success' | 'empty' | 'error';

export interface DbDataResult<T> {
  data: T;
  loaded: boolean;
  error: unknown;
  status: DbDataStatus;
  failed: boolean;
  retry: () => void;
  hasData: boolean;
}

export interface UseDbDataOptions<T> {
  keepPreviousData?: boolean;
  isEmpty?: (value: T) => boolean;
  label?: string;
}

export function useDbData<T>(
  load: (db: AppDatabase) => Promise<T>,
  deps: readonly unknown[],
  fallback: T,
  options: UseDbDataOptions<T> = {},
): DbDataResult<T> {
  const { isEmpty, label = 'db-data', keepPreviousData = false } = options;
  const [data, setData] = useState<T>(fallback);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hasData, setHasData] = useState(false);
  const retainData = keepPreviousData && hasData;
  const [attempt, setAttempt] = useState(0);
  const [trackedDeps, setTrackedDeps] = useState<readonly unknown[]>(deps);
  const seqRef = useRef(0);

  const isEmptyRef = useRef(isEmpty);
  const [empty, setEmpty] = useState(false);

  if (!sameDeps(trackedDeps, deps)) {
    setTrackedDeps(deps);
    if (!retainData) setData(fallback);
    setLoaded(false);
    setError(null);
    setEmpty(false);
  }

  useEffect(() => {
    isEmptyRef.current = isEmpty;
    const seq = (seqRef.current += 1);
    let cancelled = false;
    (async () => {
      try {
        const db = getDb();
        const result = await load(db);
        if (!cancelled && seq === seqRef.current) {
          setData(result);
          setHasData(true);
          setError(null);
          setEmpty(isEmptyRef.current?.(result) === true);
        }
      } catch (e) {
        if (!cancelled && seq === seqRef.current) {
          setError(e);
           
          console.error(
            `[useDbData] ${label} load failed`,
            e instanceof Error ? e.message : e,
          );
        }
      } finally {
        if (!cancelled && seq === seqRef.current) {
          setLoaded(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller-declared deps trigger refresh; inline isEmpty callback is intentionally excluded
  }, [...deps, attempt]);

  const retry = useCallback(() => {
    setError(null);
    setLoaded(false);
    setEmpty(false);
    if (!retainData) setData(fallback);
    setAttempt((n) => n + 1);
  }, [fallback, retainData]);

  const status: DbDataStatus = error ? 'error' : !loaded ? 'loading' : empty ? 'empty' : 'success';

  return { data, loaded, error, status, failed: status === 'error', retry, hasData };
}
