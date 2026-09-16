import type { TranscriberId } from './types';

/** Every engine id the app knows about (built or not). */
export const TRANSCRIBER_IDS: readonly TranscriberId[] = [
  'whisperOnDevice',
  'cloudAssemblyAI',
  'speechAnalyzerOnDevice',
];

/** Engine used when the user has expressed no preference. Phase 1: on-device
 *  whisper (unchanged behavior). A later phase flips this to 'cloudAssemblyAI'. */
export const DEFAULT_TRANSCRIBER_ID: TranscriberId = 'whisperOnDevice';

/**
 * Resolve which engine to use from an optional stored user choice. `available`
 * gates ids that aren't implemented yet, so a stale stored preference can never
 * select a non-existent engine — it falls back to the default. Phase 1 passes
 * only ['whisperOnDevice'] as available (the default in the signature).
 */
export function resolveTranscriberId(
  storedChoice: string | null | undefined,
  available: readonly TranscriberId[] = ['whisperOnDevice'],
): TranscriberId {
  if (storedChoice && (available as readonly string[]).includes(storedChoice)) {
    return storedChoice as TranscriberId;
  }
  return DEFAULT_TRANSCRIBER_ID;
}

/**
 * Whether the user may SELECT the on-device engine. Off for v1 (GOO-574).
 *
 * The engine itself is untouched and still the fallback whenever `cloudTranscriptionEnabled()`
 * is false — this gate hides the CHOICE, it does not remove the capability.
 *
 * Why it exists. Build 1.0 (73) was rejected under Guideline 2.1(a): "after completing the setup
 * the app showed an error message that the voice model could not be prepared." At that review
 * `EXPO_PUBLIC_CLOUD_TRANSCRIBE` did not yet exist in the EAS production environment (it was
 * created 2026-07-25, nine days after the 2026-07-16 review), so "flags off ⇒ always whisper"
 * put every reviewer on the ~148 MB download. That specific cause is gone — the flag is on, and
 * preparation is no longer blocking — but while the choice is offered, a reviewer is one tap
 * away from the same download, on the same guideline that was already cited once.
 *
 * Turning this back on is a one-line change plus the copy that goes with it. Do it once the
 * download path is proven on real devices; the offline story it buys is real (see decision 003
 * and 002), it is just not worth a second 2.1 citation at launch.
 */
export const ON_DEVICE_TRANSCRIPTION_SELECTABLE = false;
