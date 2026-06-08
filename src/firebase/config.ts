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

const firebaseConfig = {
  apiKey: 'AIzaSyCE2T_97YDyLUhrpgGND_b9898EGy8EzHc',
  authDomain: 'goodparts-prod.firebaseapp.com',
  projectId: 'goodparts-prod',
  storageBucket: 'goodparts-prod.firebasestorage.app',
  messagingSenderId: '775330661162',
  appId: '1:775330661162:ios:baa91b382d6f90c9211453',
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

function isAuthAlreadyInitialized(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'auth/already-initialized'
  );
}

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
      'Firebase Auth: RN persistence unavailable — falling back to in-memory auth.',
      error
    );
    return getAuth(app);
  }
}

export const auth = createAuth();
export const db = getFirestore(app);

export async function ensureAuthenticated(): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (settled) return;
      if (user) { settled = true; unsubscribe(); resolve(user.uid); }
      else {
        signInAnonymously(auth).then((cred) => {
          if (!settled) { settled = true; unsubscribe(); resolve(cred.user.uid); }
        }).catch((e) => { if (!settled) { settled = true; unsubscribe(); reject(e); } });
      }
    });
  });
}
