import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { AppState } from 'react-native';

import { isNativeSignInActive } from './auth';
import { supabase } from './config';
import { bindMintedSession, oweBoundSessionRefresh, startOwedBoundSessionRefresh } from './sessionBind';
import { addAppBreadcrumb } from '../services/sentry';
import { createLaunchBinder } from '../services/sessionBindLaunch';

/**
 * The launch bind's production wiring (rules in services/sessionBindLaunch.ts). Called
 * fire-and-forget from the store's bootstrap once auth is ready, never from an auth listener.
 * The marker is not a secret, so it lives in AsyncStorage.
 */
export const ensureBoundOnLaunch = createLaunchBinder({
  getSession: async () => (await supabase.auth.getSession()).data.session,
  isSignInActive: isNativeSignInActive,
  readMarker: async (key) => {
    try {
      return (await AsyncStorage.getItem(key)) !== null;
    } catch {
      return false;
    }
  },
  writeMarker: async (key) => {
    try {
      await AsyncStorage.setItem(key, '1');
    } catch {
      addAppBreadcrumb('auth', 'bind marker not saved', undefined, 'warning');
    }
  },
  bind: async (session, retry) => {
    const site = retry === 0 ? 'launch' : 'launch-retry';
    const outcome = await bindMintedSession(session, null, site);
    // Owed, not started: a stalled refresh holds auth-js's session lock, which the bootstrap that
    // called this still needs for its claim redemption and load. That bootstrap starts it once they
    // have settled, and neither this result nor the bound marker waits on it.
    if (outcome === 'done') oweBoundSessionRefresh(session, site);
    return outcome;
  },
  // A retry that no bootstrap joined: under the same sign-in rule the bootstrap applies.
  startOwedRefresh: () => startOwedBoundSessionRefresh(isNativeSignInActive),
  breadcrumb: (message, data) => addAppBreadcrumb('auth', message, data, 'warning'),
  isForeground: () => AppState.currentState === 'active',
  setTimer: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  // For the life of the process, like the binder itself.
  onForeground: (listener) => {
    AppState.addEventListener('change', (state) => {
      if (state === 'active') listener();
    });
  },
  gaveUp: ({ attempts, after }) => {
    Sentry.captureMessage('launch bind gave up', {
      level: 'warning',
      tags: { flow: 'bindSession', site: 'launch-retry', attempts: String(attempts), after },
    });
  },
});
