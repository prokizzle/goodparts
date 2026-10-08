import AsyncStorage from '@react-native-async-storage/async-storage';

import { isNativeSignInActive } from './auth';
import { supabase } from './config';
import { bindMintedSession, oweBoundSessionRefresh } from './sessionBind';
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
  bind: async (session) => {
    const outcome = await bindMintedSession(session, null, 'launch');
    // Owed, not started: a stalled refresh holds auth-js's session lock, which the bootstrap that
    // called this still needs for its claim redemption and load. That bootstrap starts it once they
    // have settled, and neither this result nor the bound marker waits on it.
    if (outcome === 'done') oweBoundSessionRefresh(session, 'launch');
    return outcome;
  },
  breadcrumb: (message) => addAppBreadcrumb('auth', message, undefined, 'warning'),
});
