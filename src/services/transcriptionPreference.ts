import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  parseTranscriptionPreference,
  setChoice,
  grantConsent,
  type TranscriptionChoice,
  type TranscriptionPreference,
} from './transcriptionPreferenceState';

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
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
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
  return persist(setChoice(cache, choice));
}

/** Resolves true when the write landed, false when it failed (never rejects). */
export async function saveCloudConsent(at: number): Promise<boolean> {
  return persist(grantConsent(cache, at));
}

/**
 * Chooses Cloud and records consent in ONE write, so the pair lands or fails together —
 * two separate writes could leave storage holding the choice without the consent.
 * Resolves true when the write landed, false when it failed (never rejects).
 */
export async function saveCloudChoiceWithConsent(at: number): Promise<boolean> {
  return persist(grantConsent(setChoice(cache, 'cloud'), at));
}
