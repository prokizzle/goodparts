/**
 * Routes tapped entry pushes (GOO-866): the wiring between the notification listener and
 * the router, kept out of `app/_layout.tsx` so it can be tested.
 *
 * A push that names its entry (legacy) opens it at once. An outcome-only push is resolved
 * against the loaded journal (`entryPushTapRoute.ts`), so a cold start waits for the first
 * applied load. That wait is bounded: a load that lands minutes later (offline at launch,
 * a failed load retried on resume) must not pull the user off whatever they opened since.
 * A second tap replaces a pending first one.
 */
import {
  entryPushTapRoute,
  waitForJournalLoad,
  type EntryPushTap,
  type EntryPushTapCandidate,
} from './entryPushTapRoute';

/** How long a cold-start tap waits for the first journal load before it is dropped. */
export const ENTRY_PUSH_TAP_WAIT_MS = 10_000;

interface EntryPushJournalStore {
  getState: () => { loadsApplied: number; entries: readonly EntryPushTapCandidate[] };
  subscribe: (listener: (state: { loadsApplied: number }) => void) => () => void;
}

export interface EntryPushTapRouter {
  route: (tap: EntryPushTap) => void;
  dispose: () => void;
}

const noop = () => {};

export function createEntryPushTapRouter(
  store: EntryPushJournalStore,
  navigate: (route: string) => void,
): EntryPushTapRouter {
  let cancelPending = noop;

  const route = (tap: EntryPushTap) => {
    cancelPending();
    cancelPending = noop;
    if (tap.kind === 'entry') {
      navigate(entryPushTapRoute(tap, []));
      return;
    }
    const timer = setTimeout(() => cancelPending(), ENTRY_PUSH_TAP_WAIT_MS);
    const cancelWait = waitForJournalLoad(store, () => {
      clearTimeout(timer);
      navigate(entryPushTapRoute(tap, store.getState().entries));
    });
    cancelPending = () => {
      clearTimeout(timer);
      cancelWait();
    };
  };

  return { route, dispose: () => cancelPending() };
}
