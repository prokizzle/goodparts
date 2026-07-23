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
