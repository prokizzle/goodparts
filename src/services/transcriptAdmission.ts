/** Minimum content for a transcript before it can start an entry pipeline. */
export function isAdmissibleTranscript(text: string): boolean {
  return text.trim().split(/\s+/).length >= 5;
}

export const TRANSCRIPT_TOO_SHORT_MESSAGE =
  "That was only a few words, so there was nothing to listen to. Nothing was saved. Tap the mic and say a bit more when you're ready.";

/**
 * Same thin take, but the purge did not finish.
 *
 * TRANSCRIPT_TOO_SHORT_MESSAGE promises "Nothing was saved", and the pending panel keys
 * dismiss-only controls off that exact string (peekSurfaceState). Both are true only when the
 * WAV and the durable job actually went. If either survives, the take is still on the device —
 * a surviving job is re-transcribed on the next launch — so it must keep retry/discard rather
 * than claim an erasure that did not happen.
 *
 * Says "No entry was saved", never "nothing was sent". On the cloud path the WAV has already
 * gone through the transcribe Edge Function by the time the transcript is measured, so the
 * take is found thin only AFTER the audio left the device. What is actually true in both
 * engines is that no entry was created — which is also the thing the user cares about.
 */
export const TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE =
  "That was only a few words, so there was nothing to listen to. No entry was saved, but clearing it from this device did not finish, so this take may appear again.";

/**
 * Thin take whose audio DID go, but whose durable job record did not.
 *
 * Distinct from the kept message because the recoverable options differ: with the WAV gone
 * there is nothing left to re-transcribe, so offering Retry would offer a button that can only
 * fail. The record is still on the device, though, so this must not claim a clean purge either.
 */
export const TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE =
  "That was only a few words, so there was nothing to listen to. The recording is deleted, but clearing its record from this device did not finish.";
