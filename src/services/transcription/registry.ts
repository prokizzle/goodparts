import type { TranscriberId } from './types';
import { ON_DEVICE_TRANSCRIPTION_SELECTABLE } from './transcriberConfig';
import { resolveEffectiveEngine } from '../transcriptionPreferenceState';
import { cachedTranscriptionPreference } from '../transcriptionPreference';

/** Cloud transcription ships dark: selectable only when the build flag is on
 *  AND the Supabase backend it depends on (submit_entry RPC, Realtime, the
 *  `transcribe` Edge Function) is actually active — the Firebase fallback path
 *  has no cloud transcription backend to call. */
export function cloudTranscriptionEnabled(): boolean {
  return (
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true' &&
    process.env.EXPO_PUBLIC_USE_SUPABASE === 'true'
  );
}


/** The active engine id. The pure resolver composes the flag gate with the user's
 *  stored choice (read from the synchronous cache hydrated at app init):
 *  - flags off ⇒ always whisper (production default until compliance clears);
 *  - an explicit on-device choice wins, but only while on-device is selectable;
 *  - otherwise cloud is the default when enabled.
 *  Both `whisperOnDevice` and `cloudAssemblyAI` are valid TranscriberIds. */
export function activeTranscriberId(): TranscriberId {
  return resolveEffectiveEngine({
    choice: cachedTranscriptionPreference().choice,
    cloudEnabled: cloudTranscriptionEnabled(),
    onDeviceSelectable: ON_DEVICE_TRANSCRIPTION_SELECTABLE,
  });
}

// Re-exported so callers that already import the registry do not need a second import;
// it LIVES in transcriberConfig because that module pulls in nothing (registry reaches
// AsyncStorage through transcriptionPreference, which a presentational component must not).
export { ON_DEVICE_TRANSCRIPTION_SELECTABLE };
