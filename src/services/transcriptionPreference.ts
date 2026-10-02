import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  parseTranscriptionPreference,
  serializeTranscriptionPreference,
  setChoice,
  grantConsent,
  dropGrant,
  bindUnboundConsent,
  takeHasCloudConsent,
  type ConsentChannel,
  type TakeConsentOwner,
  type TranscriptionChoice,
  type TranscriptionPreference,
} from './transcriptionPreferenceState';
import { activeProcessingWithdrawal } from './processingWithdrawalState';

const KEY = 'goodparts:transcriptionPreference';

// Synchronous snapshot for getActiveTranscriber() (hot path, can't await). Hydrated
// by loadTranscriptionPreference() at app init and rewritten on every save.
let cache: TranscriptionPreference = { ...DEFAULT_TRANSCRIPTION_PREFERENCE };

export function cachedTranscriptionPreference(): TranscriptionPreference {
  return cache;
}

export async function loadTranscriptionPreference(): Promise<TranscriptionPreference> {
  // A save made while the read is pending (a choice picked before startup hydration
  // resolves) is newer than what the read returns; installing the read would undo it and
  // could route the next take to the wrong engine. Only install when no write began.
  const seqAtRead = writeSeq;
  // Queue hydration can follow an un-awaited consent save; read after that write lands.
  await writeChain;
  let loaded: TranscriptionPreference;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    loaded = raw
      ? parseTranscriptionPreference(JSON.parse(raw))
      : { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'loadTranscriptionPreference' } });
    loaded = { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  }
  if (writeSeq !== seqAtRead) return cache;
  cache = loaded;
  persisted = loaded;
  return cache;
}

// Serialize AsyncStorage writes through a single chain. saveTranscriptionChoice and
// saveCloudConsent are called back-to-back and un-awaited from the UI (`void save…`);
// without this, their two setItem writes to the same key can complete out of order and
// clobber each other (e.g. the choice-only write landing after the consent write, wiping
// cloudConsentGrantedAt back to null → the consent prompt reappears). Both the stored
// chain and the returned promise SWALLOW rejections: a stored rejection would wedge every
// later write, and a rejected return would surface as an unhandled rejection under the
// UI's fire-and-forget `void save…` — so an op that unexpectedly throws can do neither.
// Success is reported as a boolean instead: a caller that must roll back on a failed
// write (the Settings screen) reads it, and fire-and-forget callers can still ignore it.
let writeChain: Promise<boolean> = Promise.resolve(true);
function serializeWrite(op: () => Promise<boolean>): Promise<boolean> {
  writeChain = writeChain.then(op).catch(() => false);
  return writeChain;
}

// What storage is known to hold: the last value loaded or successfully written. A failed
// write restores the cache to this, so the runtime (activeTranscriberId, a later Settings
// open) never keeps acting on a value that never reached disk.
let persisted: TranscriptionPreference = cache;
// Numbers each write; only the newest may roll the cache back. An older failed write whose
// successor is still queued leaves the cache alone — the successor was built on top of it
// and will either land (carrying the change) or roll back itself.
let writeSeq = 0;

async function persist(next: TranscriptionPreference): Promise<boolean> {
  cache = next; // update the sync cache first so the hot path sees it immediately
  const seq = ++writeSeq;
  return serializeWrite(async () => {
    try {
      await AsyncStorage.setItem(KEY, serializeTranscriptionPreference(next));
      persisted = next;
      return true;
    } catch (e) {
      if (seq === writeSeq) cache = persisted;
      Sentry.captureException(e, { tags: { flow: 'saveTranscriptionPreference' } });
      return false;
    }
  });
}

/** Resolves true when the write landed, false when it failed (never rejects). */
export async function saveTranscriptionChoice(choice: TranscriptionChoice): Promise<boolean> {
  return announcePreferenceChange(await persist(setChoice(cache, choice)));
}

/**
 * Records `uid`'s consent to the current cloud disclosure (GOO-654): the account that saw it, not
 * the device. Null `uid` (no session yet) holds it unbound for the first account signed in.
 * `channel` is the surface it was given on, for the server ledger (GOO-893), which the landing
 * announcement prompts the outbox to send.
 * Resolves true when the write landed, false when it failed (never rejects).
 */
export async function saveCloudConsent(uid: string | null, at: number, channel: ConsentChannel): Promise<boolean> {
  return announcePreferenceChange(await persist(grantConsent(cache, uid, at, channel)));
}

/**
 * Chooses Cloud and records consent in ONE write, so the pair lands or fails together —
 * two separate writes could leave storage holding the choice without the consent.
 * Resolves true when the write landed, false when it failed (never rejects).
 */
export async function saveCloudChoiceWithConsent(
  uid: string | null,
  at: number,
  channel: ConsentChannel,
): Promise<boolean> {
  return announcePreferenceChange(await persist(grantConsent(setChoice(cache, 'cloud'), uid, at, channel)));
}

/**
 * Applies a ledger outcome to the stored preference (GOO-893): an acknowledgement, a restore, or a
 * grant the server revoked. Hydrates first and transforms the cache as it stands after that read,
 * so a grant saved meanwhile is the one transformed, never overwritten. Resolves true when nothing
 * needed writing or the write landed (never rejects).
 */
export async function applyConsentLedgerUpdate(
  transform: (pref: TranscriptionPreference) => TranscriptionPreference,
): Promise<boolean> {
  await loadTranscriptionPreference();
  const next = transform(cache);
  if (next === cache) return true;
  return announcePreferenceChange(await persist(next));
}

/**
 * Forgets `uid`'s cloud grant after it withdrew collection here (GOO-893): the withdrawal revoked
 * the server's record, the device follows, and after a restore the next cloud take asks again.
 * Resolves true when nothing needed writing or the write landed (never rejects).
 */
export async function forgetCloudConsent(uid: string): Promise<boolean> {
  return applyConsentLedgerUpdate((pref) => dropGrant(pref, uid));
}

/**
 * Gives an unbound grant to `uid` (see `bindUnboundConsent`). Called for the account signed in, so
 * a device-wide grant written by the build before per-account consent goes to the account signed
 * in at the first launch after the update. Hydrates first, because it can run before the startup
 * read lands, and binds on the cache as it stands after that read, so a save meanwhile is kept.
 * Resolves true when nothing needed writing or the write landed (never rejects).
 */
export async function bindUnboundCloudConsent(uid: string): Promise<boolean> {
  await loadTranscriptionPreference();
  const next = bindUnboundConsent(cache, uid);
  if (next === cache) return true;
  return announcePreferenceChange(await persist(next));
}

/**
 * Whether a queued take may go to the cloud engine now: its owner, or the anonymous account a proven
 * merge moved it from, holds consent for the CURRENT disclosure (GOO-654). Reads storage rather than
 * the cache, because the drain can reach a take on relaunch before the startup hydration has landed,
 * and an unhydrated cache reads as "no consent".
 */
export async function hasCloudConsentForTake(take: TakeConsentOwner, onAuthorityFailure?: () => void): Promise<boolean> {
  const consented = takeHasCloudConsent(await loadTranscriptionPreference(), take);
  if (!consented) return false;
  if (process.env.EXPO_PUBLIC_USE_SUPABASE !== 'true') return true;
  try {
    const { activeProcessingWithdrawals } = require('../supabase/journal') as typeof import('../supabase/journal');
    const withdrawals = await activeProcessingWithdrawals(take.uid ?? null);
    return activeProcessingWithdrawal(withdrawals, 'collection') === null;
  } catch (error) {
    onAuthorityFailure?.();
    Sentry.captureException(error, { tags: { flow: 'cloudConsentWithdrawalCheck' } });
    return false;
  }
}


// Tell the queue after any preference write lands, so parked work can be re-evaluated
// when the engine changes as well as when consent is granted.
// Replaced rather than mutated, so a listener that unsubscribes during the loop cannot skip another.
let preferenceListeners: ReadonlyArray<() => void> = [];

/** Calls `listener` after every consent write that lands. Returns the unsubscribe. */
export function onTranscriptionPreferenceLanded(listener: () => void): () => void {
  preferenceListeners = [...preferenceListeners, listener];
  return () => {
    preferenceListeners = preferenceListeners.filter((registered) => registered !== listener);
  };
}

function announcePreferenceChange(landed: boolean): boolean {
  if (!landed) return false;
  for (const listener of preferenceListeners) {
    try {
      listener();
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'transcriptionPreferenceLanded' } });
    }
  }
  return true;
}
