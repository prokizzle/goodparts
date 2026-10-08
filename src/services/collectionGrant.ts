import * as Sentry from '@sentry/react-native';
import { activeProcessingWithdrawal } from './processingWithdrawalState';
import { takeHasCloudConsent } from './transcriptionPreferenceState';

/**
 * Whether an account may send journal text, audio or derived content to our servers (GOO-918):
 * - `granted`: it holds a device grant for the CURRENT collection disclosure (or, for one take a
 *   proven merge re-owned, the merged-from anonymous account does) and no 'collection' withdrawal
 *   is in force;
 * - `missing`: no such grant, or a withdrawal is in force. Only the person can change that;
 * - `unknown`: the withdrawal authority could not be read. Fails closed: nothing is sent, and the
 *   caller asks again later rather than asking the person.
 * In Firebase mode there is no withdrawal authority, so the device grant alone decides.
 */
export type CollectionGrantStatus = 'granted' | 'missing' | 'unknown';

export interface CollectionGrantOptions {
  /** The anonymous account a proven merge moved this take from (GOO-526); its grant covers the take. */
  readonly mergedFrom?: string | null;
}

/**
 * The one definition of the collection grant. Every gate (the transcription drain, the store's
 * submits and edits, Visits, Ask and the onboarding seed) asks this. Never rejects.
 *
 * Reads storage rather than the synchronous cache, because a gate can run on relaunch before the
 * startup hydration has landed, and an unhydrated cache reads as "no grant". Loaded lazily: the
 * storage module pulls in AsyncStorage, which the store and the Supabase helpers must not.
 */
export async function collectionGrantStatus(
  uid: string | null,
  options: CollectionGrantOptions = {},
): Promise<CollectionGrantStatus> {
  const { loadTranscriptionPreference } = require('./transcriptionPreference') as typeof import('./transcriptionPreference');
  const consented = takeHasCloudConsent(await loadTranscriptionPreference(), {
    uid,
    mergedFrom: options.mergedFrom ?? undefined,
  });
  if (!consented) return 'missing';
  if (process.env.EXPO_PUBLIC_USE_SUPABASE !== 'true') return 'granted';
  try {
    const { activeProcessingWithdrawals } = require('../supabase/journal') as typeof import('../supabase/journal');
    const withdrawals = await activeProcessingWithdrawals(uid);
    return activeProcessingWithdrawal(withdrawals, 'collection') === null ? 'granted' : 'missing';
  } catch (error) {
    Sentry.captureException(error, { tags: { flow: 'cloudConsentWithdrawalCheck' } });
    return 'unknown';
  }
}

const REFUSAL_MESSAGE: Readonly<Record<Exclude<CollectionGrantStatus, 'granted'>, string>> = {
  missing: 'Turn on “Store and analyse your journal in the cloud” to save this. Nothing was sent.',
  unknown: 'We couldn’t check your privacy settings, so nothing was sent. Try again when you’re online.',
};

/**
 * A send refused before any network call because the collection grant is missing or unknown. Its
 * message is what a screen shows when it has nothing better to say; the inline note beside the
 * action offers the switch.
 */
export class CollectionGrantRequiredError extends Error {
  /** Why nothing was sent. The pinned name (contract v2); `reason` is the same value. */
  readonly status: Exclude<CollectionGrantStatus, 'granted'>;

  constructor(status: Exclude<CollectionGrantStatus, 'granted'>) {
    super(REFUSAL_MESSAGE[status]);
    this.name = 'CollectionGrantRequiredError';
    this.status = status;
  }

  get reason(): Exclude<CollectionGrantStatus, 'granted'> {
    return this.status;
  }
}

export function isCollectionGrantRequired(error: unknown): error is CollectionGrantRequiredError {
  return error instanceof CollectionGrantRequiredError;
}

/** The pinned name of the guard (contract v2); the same function as isCollectionGrantRequired. */
export const isCollectionGrantRequiredError = isCollectionGrantRequired;

type RefusalListener = (status: CollectionGrantRequiredError['status']) => void;
// Replaced rather than mutated, so a listener that unsubscribes during the loop cannot skip another.
let refusalListeners: ReadonlyArray<RefusalListener> = [];

/**
 * Calls `listener` whenever a backstop refuses a send, so an inline note on screen can show the
 * current answer even when the refusal came from a path the screen did not check first. Returns the
 * unsubscribe.
 */
export function onCollectionGrantRefused(listener: RefusalListener): () => void {
  refusalListeners = [...refusalListeners, listener];
  return () => {
    refusalListeners = refusalListeners.filter((registered) => registered !== listener);
  };
}

/** Resolves when `uid` may send; otherwise throws a CollectionGrantRequiredError. No network call is made for a missing grant. */
export async function requireCollectionGrant(uid: string | null, options: CollectionGrantOptions = {}): Promise<void> {
  const status = await collectionGrantStatus(uid, options);
  if (status === 'granted') return;
  for (const listener of refusalListeners) {
    try {
      listener(status);
    } catch (error) {
      Sentry.captureException(error, { tags: { flow: 'collectionGrantRefused' } });
    }
  }
  throw new CollectionGrantRequiredError(status);
}
