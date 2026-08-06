import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';

import { secureSessionStorage } from './secureStorage';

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
