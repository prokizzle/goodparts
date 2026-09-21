import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  onAuthStateChanged,
  signInAnonymously,
} from 'firebase/auth';
// @ts-expect-error Firebase's RN export condition exposes this at runtime, but the wrapper package ships web types.
import { getReactNativePersistence } from 'firebase/auth';
import type { Auth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import ReactNativeAsyncStorage from '@react-native-async-storage/async-storage';
import { isAuthAlreadyInitialized } from './authHelpers';
import { createAttemptFence, SupersededAttemptError } from '../services/attemptFence';

const firebaseConfig = {
  apiKey: 'AIzaSyCE2T_97YDyLUhrpgGND_b9898EGy8EzHc',
  authDomain: 'goodparts-prod.firebaseapp.com',
  projectId: 'goodparts-prod',
  storageBucket: 'goodparts-prod.firebasestorage.app',
  messagingSenderId: '775330661162',
  appId: '1:775330661162:ios:baa91b382d6f90c9211453',
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

function createAuth(): Auth {
  try {
    return initializeAuth(app, {
      persistence: getReactNativePersistence(ReactNativeAsyncStorage),
    });
  } catch (error) {
    if (isAuthAlreadyInitialized(error)) {
      return getAuth(app);
    }
    console.warn(
      'Firebase Auth: RN persistence unavailable, falling back to in-memory auth.',
      error
    );
    return getAuth(app);
  }
}

export const auth = createAuth();
export const db = getFirestore(app);

/**
 * One attempt at a time, and only the newest may sign in (GOO-529).
 *
 * This had no single-flight at all: every call installed another `onAuthStateChanged` listener
 * — torn down only on the settled path — and could call `signInAnonymously` of its own. The
 * bootstrap deadline made that reachable in an ordinary flow rather than only under a race:
 * hang, Retry, Retry leaks a listener each time and can mint more than one anonymous account,
 * leaving Firebase on a different uid than the bootstrap adopted.
 *
 * The mirror image of the Supabase path, which has a single-flight that is too durable to
 * release when it hangs. Both now answer to the same rule: one attempt in flight, superseded
 * attempts tear down and refuse to mint.
 */
const firebaseAuthFence = createAttemptFence();
let authInFlight: Promise<string> | null = null;

export function ensureAuthenticated(): Promise<string> {
  if (!authInFlight) {
    const attempt = firebaseAuthFence.begin();
    authInFlight = runFirebaseAuth(attempt).finally(() => {
      if (firebaseAuthFence.isCurrent(attempt)) authInFlight = null;
    });
  }
  return authInFlight;
}

/**
 * Give up on the attempt in flight so the next `ensureAuthenticated()` starts a fresh one, and
 * revoke its permission to sign in. The Firebase fallback's counterpart to
 * `abandonSupabaseBootstrap()`; see there for why the deadline needs it.
 */
export function abandonFirebaseAuth(): void {
  firebaseAuthFence.abandon();
  authInFlight = null;
}

function runFirebaseAuth(attempt: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    // Every exit tears the listener down, including supersession — the leak was that only the
    // settled paths did.
    const finish = (run: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      run();
    };
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (settled) return;
      if (!firebaseAuthFence.isCurrent(attempt)) { finish(() => reject(new SupersededAttemptError('Firebase auth'))); return; }
      if (user) { finish(() => resolve(user.uid)); return; }
      // Re-checked immediately before the mint, not only on entry: the wait for this callback is
      // where a deadline lands. A superseded attempt that signed in here would hand the app an
      // orphaned anonymous account, or a uid the bootstrap never adopted.
      if (!firebaseAuthFence.isCurrent(attempt)) { finish(() => reject(new SupersededAttemptError('Firebase auth'))); return; }
      signInAnonymously(auth)
        .then((cred) => finish(() => resolve(cred.user.uid)))
        .catch((e) => finish(() => reject(e)));
    });
  });
}
