const UNAVAILABLE = 'The voice transcription service is unavailable. Please try again.';

/** Pure: turn the Edge Function's `{data,error}` into transcript text or throw a
 *  stable, user-facing message (recording flow feeds a thrown .message into card copy). */
export function parseTranscribeResponse(data: unknown, error: unknown): string {
  // Always surface the STABLE message to the UI (the recording flow shows a thrown
  // error's `.message` verbatim), but attach the underlying failure as `cause` so
  // Sentry keeps the real error for debugging instead of a generic string.
  if (error) throw new Error(UNAVAILABLE, { cause: error });
  const text = (data as { text?: unknown } | null)?.text;
  if (typeof text !== 'string') {
    throw new Error(UNAVAILABLE, { cause: new Error('transcribe response missing text') });
  }
  return text;
}
