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
  try {
    const raw = await AsyncStorage.getItem(KEY);
    cache = raw
      ? parseTranscriptionPreference(JSON.parse(raw))
      : { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'loadTranscriptionPreference' } });
    cache = { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  }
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
let writeChain: Promise<void> = Promise.resolve();
function serializeWrite(op: () => Promise<void>): Promise<void> {
  writeChain = writeChain.then(op).catch(() => {});
  return writeChain;
}

async function persist(next: TranscriptionPreference): Promise<void> {
  cache = next; // update the sync cache first so the hot path sees it immediately
  return serializeWrite(async () => {
    try {
      await AsyncStorage.setItem(KEY, JSON.stringify(next));
    } catch (e) {
      // UI callers fire-and-forget (`void save…`), so a rejected write must not surface as
      // an unhandled promise rejection. The in-memory cache already holds the new value.
      Sentry.captureException(e, { tags: { flow: 'saveTranscriptionPreference' } });
    }
  });
}

export async function saveTranscriptionChoice(choice: TranscriptionChoice): Promise<void> {
  await persist(setChoice(cache, choice));
}

export async function saveCloudConsent(at: number): Promise<void> {
  await persist(grantConsent(cache, at));
}
