/**
 * What the root layout's foreground retry asks and runs (foregroundReload.ts), kept out of
 * app/_layout.tsx so it is tested.
 *
 * A failed load is retried with `loadAll` when there is a session to load for. After a bootstrap
 * that sent requests and heard nothing back (GOO-1160), it is retried with `initialize()` instead,
 * whose deadline returns the screen to its error and tap: `loadAll` has none, and on a connection
 * that answers nothing it would hold "Gathering your journal…" for good. That bootstrap may have
 * stalled before it had a session at all (a sign-up or a launch token refresh that never
 * answered), and `initialize()` is what establishes one, so it needs no uid to run.
 */
import type { ForegroundReloadDeps } from './foregroundReload';

export interface JournalRetryState {
  error: string | null;
  uid: string | null;
  isLoading: boolean;
}

export interface JournalForegroundRetryDeps {
  /** The store's state, read at call time: it changes while the app is backgrounded. */
  getState: () => JournalRetryState;
  /** Whether the latest bootstrap reached its deadline with requests sent and nothing back. */
  lastBootstrapUnreachable: () => boolean;
  initialize: () => Promise<void>;
  loadAll: () => Promise<void>;
}

export function journalForegroundRetry(deps: JournalForegroundRetryDeps): ForegroundReloadDeps {
  return {
    // `!isLoading` matters as much as the error: loadAll leaves the previous `error` in place while
    // it sets isLoading, so during ANOTHER caller's refresh this would still read true and start a
    // second concurrent load. The single-flight in foregroundReload only serialises its own calls.
    shouldReload: () => {
      const s = deps.getState();
      if (s.error === null || s.isLoading) return false;
      return s.uid !== null || deps.lastBootstrapUnreachable();
    },
    reload: async () => {
      if (deps.lastBootstrapUnreachable()) await deps.initialize();
      else await deps.loadAll();
      return deps.getState().error === null;
    },
  };
}
