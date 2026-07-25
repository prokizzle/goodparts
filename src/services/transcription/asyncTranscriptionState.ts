import type { TranscriberId } from './types';

/**
 * Above this recording length, a cloud take is transcribed via the async
 * Storage + worker + webhook path instead of the synchronous `transcribe` Edge
 * Function (whose ~114 s in-request poll can't wait for long audio). Tunable;
 * chosen to keep short takes inside the sync budget with margin — validate against
 * real AssemblyAI latency before flipping the flags.
 */
export const ASYNC_TRANSCRIPTION_THRESHOLD_SEC = 180;

/**
 * Cloud takes at/above the threshold go async; on-device engines never do.
 *
 * Takes the full `TranscriberId` (the engine actually in use), not the narrower
 * `EffectiveEngine` (the resolved preference). Callers hold a `Transcriber`, so
 * typing it this way lets them pass `transcriber.id` directly instead of
 * casting away the ids `EffectiveEngine` omits. Only `cloudAssemblyAI` has the
 * Storage + worker + webhook path, so every other engine — including
 * `speechAnalyzerOnDevice` — correctly stays synchronous.
 */
export function shouldUseAsyncTranscription(input: {
  engine: TranscriberId;
  durationSec: number;
}): boolean {
  return input.engine === 'cloudAssemblyAI' && input.durationSec >= ASYNC_TRANSCRIPTION_THRESHOLD_SEC;
}
