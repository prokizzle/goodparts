/**
 * The onboarding seed waits for the collection grant (GOO-918): `seed_prompts` sends the person's
 * self-reported focus and first part, so it is held until they turn collection on, and retried on
 * the next grant write that lands (the same signal that resumes parked takes). The retry runs the
 * whole seed again, so its once-per-account stamp and its grant check still decide.
 */
let stopListening: (() => void) | null = null;

export function deferSeedUntilGranted(retry: () => Promise<void>): void {
  if (stopListening) return;
  // Lazy: the preference module pulls in AsyncStorage, which the store must not load eagerly.
  const { onTranscriptionPreferenceLanded } =
    require('../services/transcriptionPreference') as typeof import('../services/transcriptionPreference');
  const stop = onTranscriptionPreferenceLanded(() => {
    stop();
    stopListening = null;
    void retry();
  });
  stopListening = stop;
}
