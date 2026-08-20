import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';

import {
  clearSessionMarker,
  hasPersistedSessionMarker,
  probePersistedSessionBlob,
  secureSessionStorage,
} from './secureStorage';
import { shouldBlockAnonymousSignInWithBlobProbe } from '../services/secureStoreAccess';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
// Accept either name for the anon (publishable) key.
const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || process.env.EXPO_PUBLIC_SUPABASE_KEY;

/** Flag-gated cutover: the app stays on Firebase until this is "true". */
export const USE_SUPABASE = process.env.EXPO_PUBLIC_USE_SUPABASE === 'true';

if (USE_SUPABASE && (!SUPABASE_URL || !SUPABASE_ANON_KEY)) {
  throw new Error(
    'EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY (or EXPO_PUBLIC_SUPABASE_KEY) are required when EXPO_PUBLIC_USE_SUPABASE=true',
  );
}

export const supabase = createClient(SUPABASE_URL ?? '', SUPABASE_ANON_KEY ?? '', {
  auth: {
    // Keychain/Keystore, not AsyncStorage. This value carries the refresh token —
    // ongoing access to the account — and AsyncStorage is unencrypted app-container
    // storage, readable from an unencrypted backup and outright on a rooted device
    // (GOO-356). The adapter migrates existing installs on first read rather than
    // signing them out, and falls back to AsyncStorage rather than ever throwing.
    storage: secureSessionStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/**
 * supabase-js's default storage key for this client — `sb-<project-ref>-auth-token`.
 * Derived rather than configured: setting an explicit `storageKey` would orphan every
 * existing install's persisted session under the old default. Used only to consult the
 * non-secret presence marker (GOO-490).
 */
const SESSION_STORAGE_KEY = `sb-${(() => {
  try {
    return new URL(SUPABASE_URL ?? '').hostname.split('.')[0];
  } catch {
    return 'unknown';
  }
})()}-auth-token`;

let signInInFlight: Promise<string> | null = null;

/** Reuse the persisted anonymous session, or create one. Returns the user id. */
export async function ensureSupabaseAuth(): Promise<string> {
  if (!USE_SUPABASE) {
    throw new Error('ensureSupabaseAuth called while EXPO_PUBLIC_USE_SUPABASE is not enabled');
  }
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  // Surface a read failure instead of silently creating a second anonymous user.
  if (sessionError) throw sessionError;
  if (session?.user) return session.user.id;

  // "No session" from storage is not always the truth (GOO-490): an Android Keystore
  // hiccup answers "nothing" while the real session sits undecryptable for a moment,
  // and minting a fresh anonymous user here is how a journal gets orphaned (the Play
  // robo crawl's second signup, 73 s after the first, was this path). The adapter
  // maintains a non-secret marker alongside the secure blob; while it says a session
  // exists, fail this call — the next one retries the read — rather than sign up.
  const sessionMarkerPresent = await hasPersistedSessionMarker(SESSION_STORAGE_KEY);
  const blobProbe = sessionMarkerPresent
    ? await probePersistedSessionBlob(SESSION_STORAGE_KEY)
    : 'absent';
  if (shouldBlockAnonymousSignInWithBlobProbe(sessionMarkerPresent, blobProbe)) {
    throw new Error('Your session could not be read from secure storage. Please try again.');
  }
  if (sessionMarkerPresent && blobProbe === 'absent') {
    await clearSessionMarker(SESSION_STORAGE_KEY);
  }

  // De-dupe concurrent callers so two simultaneous calls don't each create an
  // anonymous user (the same race we guard in the RevenueCat identify path).
  signInInFlight ??= (async () => {
    try {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error || !data.user) throw error ?? new Error('Supabase anonymous sign-in failed');
      return data.user.id;
    } finally {
      signInInFlight = null;
    }
  })();
  return signInInFlight;
}
