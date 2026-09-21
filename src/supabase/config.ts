import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import { createClient } from '@supabase/supabase-js';

import {
  clearSessionMarker,
  hasPersistedSessionMarker,
  probePersistedSessionBlobDetail,
  secureSessionStorage,
} from './secureStorage';
import { resolveAnonymousSignInGate } from '../services/secureStoreAccess';
import { createAttemptFence, SupersededAttemptError } from '../services/attemptFence';
import {
  SESSION_UNREADABLE_COUNT_KEY,
  SessionUnreadableError,
  nextUnreadableCount,
  offerFreshStart,
  parseUnreadableCount,
  shouldCountUnreadableLaunch,
} from '../services/sessionUnreadableEscape';
import { NoSupabaseSessionError, sessionReadOutcome } from './sessionRead';

export { SessionUnreadableError } from '../services/sessionUnreadableEscape';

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
/** The whole of ensureSupabaseAuth() or startFreshSession(), from its first read to its result. */
let bootstrapInFlight: Promise<string> | null = null;
/**
 * Which bootstrap attempt may still mint (GOO-529). See attemptFence.ts for why refusing the
 * MINT is the only effective fence: the store adopts sessions from `onAuthStateChange`, so
 * discarding a superseded attempt's return value does not stop it taking over the account.
 */
const bootstrapFence = createAttemptFence();
/**
 * Whether this process has already counted an unreadable-session launch (GOO-535). Module state
 * is per process, so this is "per launch": a Retry inside one launch must never move the count.
 */
let unreadableCountedThisLaunch = false;
/** A confirmed fresh start from its tap to its result, so two taps share one (GOO-535). */
let freshStartInFlight: Promise<string> | null = null;

/**
 * The current session's uid, for DATA calls. Never signs anyone up.
 *
 * Waits for a bootstrap sign-in already in flight, and otherwise throws
 * `NoSupabaseSessionError`. Only `initialize()` may create a session, through
 * `ensureSupabaseAuth()` below; see `./sessionRead` for why (GOO-559).
 */
export async function requireSupabaseSession(): Promise<string> {
  if (!USE_SUPABASE) {
    throw new Error('requireSupabaseSession called while EXPO_PUBLIC_USE_SUPABASE is not enabled');
  }
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const outcome = sessionReadOutcome(session?.user?.id ?? null, bootstrapInFlight !== null);
  if (outcome.kind === 'use') return outcome.uid;
  if (outcome.kind === 'await-sign-in' && bootstrapInFlight) return bootstrapInFlight;
  throw new NoSupabaseSessionError();
}

/**
 * Reuse the persisted session, or CREATE an anonymous one.
 *
 * Bootstrap only — `initialize()` in the journal store. Data helpers must call
 * `requireSupabaseSession()` instead: a sign-up reachable from a data read is how a stale
 * request undid a sign-out (GOO-559).
 */
export function ensureSupabaseAuth(): Promise<string> {
  // The WHOLE bootstrap is published as one promise, before its first await — not just the
  // sign-in step at the end. requireSupabaseSession() waits on this, and a data call made while
  // the marker and blob probes below are still running would otherwise find no session and
  // nothing in flight, and give up (GOO-559). It also dedupes concurrent bootstraps end to end.
  if (!bootstrapInFlight) {
    const attempt = bootstrapFence.begin();
    bootstrapInFlight = runSupabaseBootstrap(attempt).finally(() => {
      // Only the attempt that still owns the slot may clear it. An abandoned one settling later
      // must not wipe the retry that replaced it (GOO-529).
      if (bootstrapFence.isCurrent(attempt)) bootstrapInFlight = null;
    });
  }
  return bootstrapInFlight;
}

/**
 * Give up on the bootstrap in flight so the next `ensureSupabaseAuth()` starts a fresh one
 * (GOO-529).
 *
 * The journal store bounds its bootstrap with a deadline, but `withStoreTimeout` cannot cancel
 * the work it wraps. Without this, the timed-out attempt keeps owning `bootstrapInFlight`
 * forever when it hangs, so tapping Retry re-joins the same dead promise and times out again —
 * indefinitely. Superseding it frees the slot AND revokes its permission to mint, so the
 * abandoned attempt cannot sign in an anonymous user the store would then adopt.
 *
 * Deliberately does not reject the outstanding promise: `requireSupabaseSession()` may be
 * awaiting it, and a rejection there would surface as a data error rather than the retry the
 * user is being offered. It is left to settle and be ignored.
 */
export function abandonSupabaseBootstrap(): void {
  bootstrapFence.abandon();
  bootstrapInFlight = null;
}

async function runSupabaseBootstrap(attempt: number): Promise<string> {
  if (!USE_SUPABASE) {
    throw new Error('ensureSupabaseAuth called while EXPO_PUBLIC_USE_SUPABASE is not enabled');
  }
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  // Surface a read failure instead of silently creating a second anonymous user.
  if (sessionError) throw sessionError;
  if (session?.user) {
    await resetUnreadableCount();
    return session.user.id;
  }

  // "No session" from storage is not always the truth (GOO-490): an Android Keystore
  // hiccup answers "nothing" while the real session sits undecryptable for a moment,
  // and minting a fresh anonymous user here is how a journal gets orphaned (the Play
  // robo crawl's second signup, 73 s after the first, was this path). The adapter
  // maintains a non-secret marker alongside the secure blob; while it says a session
  // exists, fail this call — the next one retries the read — rather than sign up.
  const sessionMarkerPresent = await hasPersistedSessionMarker(SESSION_STORAGE_KEY);
  const { probe: blobProbe, failure } = await probePersistedSessionBlobDetail(SESSION_STORAGE_KEY);
  const gate = resolveAnonymousSignInGate(sessionMarkerPresent, blobProbe);
  if (gate === 'block') {
    // Still a refusal, every time: nothing here mints. What changes is that the refusal is
    // counted per launch, so one that keeps coming back can offer the user a choice (GOO-535).
    // A locked iOS keychain is refused but neither counted nor offered the way out: it is
    // transient by definition, and the session reads again once the device is unlocked.
    if (!shouldCountUnreadableLaunch(failure)) throw new SessionUnreadableError(false);
    throw new SessionUnreadableError(offerFreshStart(await countUnreadableLaunch()));
  }
  if (gate === 'clear-marker-then-mint') {
    await clearSessionMarker(SESSION_STORAGE_KEY);
  }

  // The last point of no return: everything above only READS. A superseded attempt stops here
  // rather than minting (GOO-529). The store adopts whatever session `onAuthStateChange`
  // reports, and auth-js fires that before `signInAnonymously` resolves, so an abandoned
  // attempt reaching this line would hand the store an orphaned anonymous account — or
  // overwrite the account the retry just established — no matter that nobody awaits its result.
  if (!bootstrapFence.isCurrent(attempt)) throw new SupersededAttemptError('Supabase bootstrap');

  // De-dupe concurrent callers so two simultaneous calls don't each create an
  // anonymous user (the same race we guard in the RevenueCat identify path).
  signInInFlight ??= (async () => {
    try {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error || !data.user) throw error ?? new Error('Supabase anonymous sign-in failed');
      await resetUnreadableCount();
      return data.user.id;
    } finally {
      signInInFlight = null;
    }
  })();
  return signInInFlight;
}

/**
 * The user's way out of a session blob this device can no longer decrypt (GOO-535).
 *
 * Only ever called from an explicit, confirmed tap: it discards the blob, which is the one thing
 * GOO-490 exists to never do on its own. Everything after the discard is the ordinary bootstrap,
 * so the mint gate still decides — a removal that did not take leaves the blob unreadable, and the
 * gate refuses again rather than minting over it.
 *
 * Two taps share one attempt (`freshStartInFlight`). A bootstrap already in flight is waited
 * out first, its rejection ignored, and the fresh start is then published as `bootstrapInFlight`
 * itself — so requireSupabaseSession() waits on it, and a bootstrap started meanwhile joins it
 * instead of racing it to a second sign-up. runFreshStart re-reads before it removes anything,
 * so a session the waited-for bootstrap found is kept.
 */
export function startFreshSession(): Promise<string> {
  freshStartInFlight ??= publishFreshStart().finally(() => {
    freshStartInFlight = null;
  });
  return freshStartInFlight;
}

async function publishFreshStart(): Promise<string> {
  // A loop, not one await: another bootstrap can start while this one settles. The check and
  // the assignment below run with no await between them, so nothing can slip in after it.
  while (bootstrapInFlight) {
    await bootstrapInFlight.catch(() => undefined);
  }
  // Claimed synchronously, between the drain above and the assignment below, so the "no await
  // in between" property the loop relies on still holds.
  const attempt = bootstrapFence.begin();
  const running = runFreshStart(attempt).finally(() => {
    if (bootstrapFence.isCurrent(attempt)) bootstrapInFlight = null;
  });
  bootstrapInFlight = running;
  return running;
}

async function runFreshStart(attempt: number): Promise<string> {
  if (!USE_SUPABASE) {
    throw new Error('startFreshSession called while EXPO_PUBLIC_USE_SUPABASE is not enabled');
  }
  // The ordinary read first, and a session that reads now is never deleted. The offer can be
  // on screen for a process whose session is readable — the launches that raised the count may
  // have failed for a reason that has since passed — and discarding a readable anonymous
  // session orphans its journal, the exact harm GOO-490 guards against.
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (session?.user) {
    await resetUnreadableCount();
    return session.user.id;
  }
  const launches = parseUnreadableCount(await readUnreadableCount());
  // The adapter's own remove path: every chunk key, then the count key, then the legacy
  // AsyncStorage copy, and the presence marker last — and the marker ONLY once every chunk
  // delete succeeded (GOO-535). It never throws; a failed delete is reported there and caught
  // by the gate below.
  //
  // This used to clear the marker again here, belt and braces. That is now wrong rather than
  // redundant: a removal that left a chunk behind deliberately keeps the marker, so clearing it
  // from out here would undo the one thing standing between the fragments and a second
  // anonymous account (GOO-490).
  await secureSessionStorage.removeItem(SESSION_STORAGE_KEY);
  // The count is NOT reset here: the bootstrap below resets it when it returns a session. A
  // removal that did not take leaves the blob unreadable, the gate refuses again, and the user
  // must still be offered the way out rather than wait three more launches for it.
  // No identifiers: the count is the whole story.
  Sentry.captureMessage('session unreadable: user started fresh', {
    level: 'warning',
    tags: { flow: 'sessionUnreadable' },
    extra: { launches },
  });
  // The bootstrap body directly, not ensureSupabaseAuth(): this IS the in-flight bootstrap, and
  // awaiting it from inside itself would never settle.
  return runSupabaseBootstrap(attempt);
}

/** Bump the unreadable-launch count at most once per launch, and return it. */
async function countUnreadableLaunch(): Promise<number> {
  const previous = parseUnreadableCount(await readUnreadableCount());
  const next = nextUnreadableCount(previous, unreadableCountedThisLaunch);
  unreadableCountedThisLaunch = true;
  if (next !== previous) {
    try {
      await AsyncStorage.setItem(SESSION_UNREADABLE_COUNT_KEY, String(next));
    } catch {
      /* advisory: a lost write only delays the offer by a launch */
    }
  }
  return next;
}

async function readUnreadableCount(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(SESSION_UNREADABLE_COUNT_KEY);
  } catch {
    return null;
  }
}

async function resetUnreadableCount(): Promise<void> {
  try {
    await AsyncStorage.removeItem(SESSION_UNREADABLE_COUNT_KEY);
  } catch {
    /* advisory: a stale count can only offer a choice the user still has to confirm */
  }
}
