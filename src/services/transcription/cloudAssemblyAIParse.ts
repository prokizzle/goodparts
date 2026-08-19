import { withTranscribeDiagnostics, type TranscribeHttpDiagnostics } from './transcribeDiagnostics';

const UNAVAILABLE = 'The voice transcription service is unavailable. Please try again.';

/** Pure: turn the Edge Function's `{data,error}` into transcript text or throw a
 *  stable, user-facing message (recording flow feeds a thrown .message into card copy). */
export function parseTranscribeResponse(
  data: unknown,
  error: unknown,
  diagnostics?: TranscribeHttpDiagnostics | null,
): string {
  // Always surface the STABLE message to the UI (the recording flow shows a thrown
  // error's `.message` verbatim), but attach the underlying failure as `cause` so
  // Sentry keeps the real error for debugging instead of a generic string — and, for a
  // non-2xx, the status / proxy headers / body snippet the caller read off the
  // Response, so the eventual capture says more than "non-2xx" (GOO-480).
  if (error) {
    const wrapped = new Error(UNAVAILABLE, { cause: error });
    throw diagnostics ? withTranscribeDiagnostics(wrapped, diagnostics) : wrapped;
  }
  const text = (data as { text?: unknown } | null)?.text;
  if (typeof text !== 'string') {
    throw new Error(UNAVAILABLE, { cause: new Error('transcribe response missing text') });
  }
  return text;
}
