import type { TranscriberId } from './types';

/** Cloud transcription ships dark: selectable only when the build flag is on
 *  AND the Supabase backend it depends on (submit_entry RPC, Realtime, the
 *  `transcribe` Edge Function) is actually active — the Firebase fallback path
 *  has no cloud transcription backend to call.
 *  Phase 3 replaces this with the user's onboarding choice + Settings toggle. */
export function cloudTranscriptionEnabled(): boolean {
  return (
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true' &&
    process.env.EXPO_PUBLIC_USE_SUPABASE === 'true'
  );
}

function implemented(): readonly TranscriberId[] {
  return cloudTranscriptionEnabled()
    ? ['whisperOnDevice', 'cloudAssemblyAI']
    : ['whisperOnDevice'];
}

function isImplemented(id: string): id is TranscriberId {
  return (implemented() as readonly string[]).includes(id);
}

/** The active engine id given an optional stored user choice — gated by what is
 *  actually implemented AND enabled.
 *
 *  - A stored choice that is implemented always wins (Phase 3 forward-compat:
 *    once the user has picked an engine, honor it).
 *  - Otherwise, the flag decides the default: on activates cloud (the whole
 *    point of the dev flag — cloud is unreachable if the default doesn't
 *    change), off keeps the unchanged on-device whisper default. */
export function activeTranscriberId(storedChoice?: string | null): TranscriberId {
  if (storedChoice && isImplemented(storedChoice)) {
    return storedChoice;
  }
  return cloudTranscriptionEnabled() ? 'cloudAssemblyAI' : 'whisperOnDevice';
}
