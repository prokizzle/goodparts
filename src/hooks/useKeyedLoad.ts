import { useCallback, useEffect, useState } from 'react';

/** What a screen renders for one keyed load. */
export type KeyedLoadView<T> =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; value: T };

/** A settled load, stamped with the key and attempt it answered. */
export type KeyedLoadResult<T> =
  | { key: string; attempt: number; status: 'ready'; value: T }
  | { key: string; attempt: number; status: 'error' };

const LOADING = { status: 'loading' } as const;

/**
 * Derives the view from the last settled result. A result for another key or an
 * earlier attempt is stale and reads as loading — so navigating to a new id, or
 * pressing Retry, never shows the previous answer and needs no clearing effect.
 */
export function viewKeyedLoad<T>(
  result: KeyedLoadResult<T> | null,
  key: string | undefined,
  attempt: number,
): KeyedLoadView<T> {
  if (!key || !result || result.key !== key || result.attempt !== attempt) return LOADING;
  return result.status === 'ready' ? { status: 'ready', value: result.value } : { status: 'error' };
}

/**
 * Loads `load(key)` whenever `key` changes (and `enabled` is true), keeping a
 * failure distinct from an empty answer. `retry` re-runs the load for the same
 * key; it is also the account-change reset, since the reload answers for the
 * new account instead of leaving the screen empty.
 */
export function useKeyedLoad<T>(
  key: string | undefined,
  load: (key: string) => Promise<T>,
  enabled = true,
): { view: KeyedLoadView<T>; retry: () => void } {
  const [result, setResult] = useState<KeyedLoadResult<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  // A result answers one enabled period. Toggling `enabled` (false -> true for the same key,
  // e.g. an entry re-enriching) must not re-show the previous answer while the new load runs,
  // so the result is dropped on every change — during render, not in an effect, so no frame
  // commits with the stale value.
  const [lastEnabled, setLastEnabled] = useState(enabled);
  if (lastEnabled !== enabled) {
    setLastEnabled(enabled);
    setResult(null);
  }

  useEffect(() => {
    if (!key || !enabled) return;
    let alive = true;
    load(key).then(
      (value) => {
        if (alive) setResult({ key, attempt, status: 'ready', value });
      },
      () => {
        if (alive) setResult({ key, attempt, status: 'error' });
      },
    );
    return () => {
      alive = false;
    };
  }, [key, enabled, attempt, load]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { view: viewKeyedLoad(result, key, attempt), retry };
}
