import { CollectionGrantRequiredError, ServerGrantRefusalError } from '../collectionGrant';
import {
  isCloudVoicePausedResponse,
  transcribeGrantRefusal,
  withTranscribeDiagnostics,
  type TranscribeHttpDiagnostics,
} from './transcribeDiagnostics';

const UNAVAILABLE = 'The voice transcription service is unavailable. Please try again.';

/**
 * The server has cloud transcription switched off (the cloud_voice kill switch, GOO-1019), and
 * nothing was uploaded. Not a failure: the drain records the switch as off and holds the take,
 * audio kept, until it is back on. Never reported to Sentry.
 */
export class CloudVoicePausedError extends Error {
  constructor() {
    super('Cloud transcription is paused.');
    this.name = 'CloudVoicePausedError';
  }
}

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
    if (isCloudVoicePausedResponse(diagnostics)) throw new CloudVoicePausedError();
    // GOO-1020: a grant refusal uploaded nothing. A withdrawal is `missing` (the take waits for
    // the person); a grant the server has not recorded is `unknown` (the take waits and retries).
    const refusal = transcribeGrantRefusal(diagnostics);
    if (refusal) throw refusal === 'processing_withdrawn' ? new CollectionGrantRequiredError('missing') : new ServerGrantRefusalError();
    const wrapped = new Error(UNAVAILABLE, { cause: error });
    throw diagnostics ? withTranscribeDiagnostics(wrapped, diagnostics) : wrapped;
  }
  const text = (data as { text?: unknown } | null)?.text;
  if (typeof text !== 'string') {
    throw new Error(UNAVAILABLE, { cause: new Error('transcribe response missing text') });
  }
  return text;
}
