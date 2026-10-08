import AsyncStorage from '@react-native-async-storage/async-storage';
import type { User } from '@sentry/core';
import { bindSentryUser, sentryUserIdFor, type BindSentryUserOptions } from './sentryUser';

/**
 * The root layout's Sentry user wiring (GOO-1016): follow the journal store's uid and set Sentry's
 * user to this install's app-scoped id for it, kept in AsyncStorage. sentryUser.ts says why the
 * uid itself is never set. Returns the unsubscribe.
 */
export function bindAppSentryUser(
  store: BindSentryUserOptions['store'],
  setUser: (user: User | null) => void,
): () => void {
  return bindSentryUser({ store, setUser, resolveId: (uid) => sentryUserIdFor(uid, AsyncStorage) });
}
