/**
 * What to record when the `transcribe` Edge Function answers with a non-2xx.
 *
 * GOODPARTS-IOS-13 was six events that all read "Edge Function returned a non-2xx
 * status code" and nothing more, while the status, the proxy's `cf-ray` / `server`
 * headers and the body were sitting on `error.context` (a `Response`) the whole time
 * (GOO-480). iOS at least leaves CFNetwork breadcrumbs; Android leaves none, so on
 * Android this is the only place the answer can come from. Pure (no Sentry import):
 * `cloudAssemblyAI` reads the diagnostics, `parseTranscribeResponse` hangs them on the
 * stable user-facing error, and the worker's capture attaches them via
 * `transcriptionSentryContext`.
 */

import { SESSION_MISMATCH } from '../../supabase/expectedCaller';

/**
 * Enough of the proxy's or our function's error text to recognise it; never user content.
 *
 * The one raw response body allowed into Sentry (GOO-865). The content scrubber filters any key
 * ending in `body`, and `bodySnippet` escapes that on purpose: the `transcribe` function's error
 * bodies are fixed codes (`{"error":"transcription failed"}` and the like), never the transcript,
 * and a proxy's HTML error page is exactly what this is for. If that function ever echoes content
 * in an error, this key has to be filtered.
 */
export const TRANSCRIBE_BODY_SNIPPET_CHARS = 300;

export interface TranscribeHttpDiagnostics {
  status: number;
  cfRay: string | null;
  server: string | null;
  contentType: string | null;
  bodySnippet: string | null;
}

interface ResponseLike {
  status: number;
  headers: { get: (name: string) => string | null };
  clone?: () => ResponseLike;
  text: () => Promise<string>;
}

interface FunctionsHttpErrorLike extends Error {
  context: ResponseLike;
}

const DIAGNOSTICS_KEY = 'transcribeDiagnostics';

/**
 * supabase-js throws `FunctionsHttpError` (name + a `Response` as `context`) for a
 * non-2xx, and `FunctionsFetchError` / `FunctionsRelayError` for failures that never
 * produced a response. Duck-typed rather than `instanceof` so this stays free of the
 * supabase-js runtime and testable with a plain object.
 */
export function isFunctionsHttpError(error: unknown): error is FunctionsHttpErrorLike {
  if (!(error instanceof Error) || error.name !== 'FunctionsHttpError') return false;
  const context = (error as { context?: unknown }).context;
  return (
    typeof context === 'object' &&
    context !== null &&
    typeof (context as ResponseLike).status === 'number' &&
    typeof (context as ResponseLike).text === 'function'
  );
}

/** Read status, proxy headers and a bounded body snippet; null for non-HTTP errors. */
export async function transcribeHttpDiagnostics(
  error: unknown,
): Promise<TranscribeHttpDiagnostics | null> {
  if (!isFunctionsHttpError(error)) return null;
  const response = error.context;
  const header = (name: string): string | null => {
    try {
      return response.headers.get(name) ?? null;
    } catch {
      return null;
    }
  };
  let bodySnippet: string | null = null;
  try {
    // Clone when possible: supabase-js may already have consumed the body for its own
    // error parsing, and a consumed body throws rather than returning ''.
    const readable = typeof response.clone === 'function' ? response.clone() : response;
    const text = await readable.text();
    bodySnippet = text.slice(0, TRANSCRIBE_BODY_SNIPPET_CHARS);
  } catch {
    bodySnippet = null;
  }
  return {
    status: response.status,
    cfRay: header('cf-ray'),
    server: header('server'),
    contentType: header('content-type'),
    bodySnippet,
  };
}

/**
 * Whether a non-2xx was the `transcribe` function refusing the request because the live session
 * is not the account the client stated it was acting for (GOO-678).
 *
 * The status alone is not enough — a proxy, or some later authorization failure, could answer 403
 * too. So this reads the code off the PARSED body rather than matching a substring of the
 * snippet: the function's error body is the small JSON its `jsonError` builds
 * (`{"error":"session_mismatch"}`), far inside TRANSCRIBE_BODY_SNIPPET_CHARS, so the snippet is
 * the whole body and parses. Anything else — no body, a proxy's HTML, a truncated snippet — is
 * not this, and falls through to the ordinary outage path.
 */
export function isSessionMismatchResponse(
  diagnostics: TranscribeHttpDiagnostics | null | undefined,
): boolean {
  if (diagnostics?.status !== 403) return false;
  try {
    const body = JSON.parse(diagnostics.bodySnippet ?? '') as { error?: unknown } | null;
    return body?.error === SESSION_MISMATCH;
  } catch {
    return false;
  }
}

/** The `transcribe` function's code while the `cloud_voice` kill switch is off (GOO-1019). */
export const CLOUD_VOICE_PAUSED = 'cloud_voice_paused';

/**
 * Whether a non-2xx was the `transcribe` function refusing because cloud transcription is
 * switched off on the server (GOO-1019): a 503 whose JSON body is `{"error":"cloud_voice_paused"}`,
 * answered before any audio is uploaded. Read off the parsed body for the reason
 * {@link isSessionMismatchResponse} gives: a proxy or an outage can answer 503 too, and must stay
 * an outage.
 */
export function isCloudVoicePausedResponse(
  diagnostics: TranscribeHttpDiagnostics | null | undefined,
): boolean {
  if (diagnostics?.status !== 503) return false;
  try {
    const body = JSON.parse(diagnostics.bodySnippet ?? '') as { error?: unknown } | null;
    return body?.error === CLOUD_VOICE_PAUSED;
  } catch {
    return false;
  }
}

/**
 * The `transcribe` function's refusals for the collection grant (GOO-1020), each a 403 answered
 * before any audio is uploaded: `collection_grant_missing` (the server's collection_grant_gate is on
 * and the grant has not reached its ledger) and `processing_withdrawn`. Read off the parsed body,
 * as {@link isSessionMismatchResponse} reads its own code; null for anything else.
 */
export type TranscribeGrantRefusal = 'collection_grant_missing' | 'processing_withdrawn';

export function transcribeGrantRefusal(
  diagnostics: TranscribeHttpDiagnostics | null | undefined,
): TranscribeGrantRefusal | null {
  if (diagnostics?.status !== 403) return null;
  try {
    const body = JSON.parse(diagnostics.bodySnippet ?? '') as { error?: unknown } | null;
    return body?.error === 'collection_grant_missing' || body?.error === 'processing_withdrawn' ? body.error : null;
  } catch {
    return null;
  }
}

/** Attach diagnostics to the error the recording flow will eventually capture. */
export function withTranscribeDiagnostics<E extends Error>(
  error: E,
  diagnostics: TranscribeHttpDiagnostics,
): E {
  return Object.assign(error, { [DIAGNOSTICS_KEY]: diagnostics });
}

/** Read the HTTP status preserved on a wrapped transcription failure. */
export function transcribeHttpStatus(error: unknown): number | null {
  if (!(error instanceof Error)) return null;
  const diagnostics = (error as Partial<Record<typeof DIAGNOSTICS_KEY, TranscribeHttpDiagnostics>>)[
    DIAGNOSTICS_KEY
  ];
  return diagnostics?.status ?? null;
}

/**
 * Tags and extra for `Sentry.captureException` — a `transcribe.status` tag so the
 * events group and filter by status, and the full diagnostics as extra. Empty when
 * the error carries none, so callers can spread it unconditionally.
 */
export function transcriptionSentryContext(error: unknown): {
  tags: Record<string, string>;
  extra: Record<string, unknown>;
} {
  const diagnostics =
    error instanceof Error
      ? (error as Partial<Record<typeof DIAGNOSTICS_KEY, TranscribeHttpDiagnostics>>)[DIAGNOSTICS_KEY]
      : undefined;
  if (!diagnostics) return { tags: {}, extra: {} };
  return {
    tags: { 'transcribe.status': String(diagnostics.status) },
    extra: { transcribe: diagnostics },
  };
}
