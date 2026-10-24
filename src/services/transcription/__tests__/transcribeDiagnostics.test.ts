import {
  TRANSCRIBE_BODY_SNIPPET_CHARS,
  isFunctionsHttpError,
  isCloudVoicePausedResponse,
  transcribeGrantRefusal,
  isSessionMismatchResponse,
  transcribeHttpDiagnostics,
  transcriptionSentryContext,
  type TranscribeHttpDiagnostics,
} from '../transcribeDiagnostics';
import { parseTranscribeResponse } from '../cloudAssemblyAIParse';

function fakeResponse(init: {
  status: number;
  headers?: Record<string, string>;
  body?: string;
  textThrows?: boolean;
}) {
  const headers = new Map(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  const response = {
    status: init.status,
    headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
    clone: () => response,
    text: () => (init.textThrows ? Promise.reject(new Error('body consumed')) : Promise.resolve(init.body ?? '')),
  };
  return response;
}

function functionsHttpError(context: unknown) {
  const error = new Error('Edge Function returned a non-2xx status code');
  error.name = 'FunctionsHttpError';
  return Object.assign(error, { context });
}

describe('isFunctionsHttpError', () => {
  it('recognises supabase-js FunctionsHttpError by name + Response context', () => {
    expect(isFunctionsHttpError(functionsHttpError(fakeResponse({ status: 502 })))).toBe(true);
  });

  it('rejects relay/fetch errors and plain errors', () => {
    const relay = new Error('Failed to send a request to the Edge Function');
    relay.name = 'FunctionsFetchError';
    expect(isFunctionsHttpError(relay)).toBe(false);
    expect(isFunctionsHttpError(new Error('boom'))).toBe(false);
    expect(isFunctionsHttpError(null)).toBe(false);
    expect(isFunctionsHttpError({ name: 'FunctionsHttpError' })).toBe(false);
  });
});

describe('transcribeHttpDiagnostics', () => {
  // GOODPARTS-IOS-13: six events, every one of them "non-2xx" and nothing else — the
  // status, the proxy headers and the body were on `error.context` the whole time and
  // were never read. Android has no native HTTP breadcrumbs (iOS gets CFNetwork), so
  // this is the only place the answer can come from there.
  it('pulls status, proxy headers and a body snippet off the Response', async () => {
    const diag = await transcribeHttpDiagnostics(
      functionsHttpError(
        fakeResponse({
          status: 502,
          headers: { 'cf-ray': '8f1-SJC', server: 'cloudflare', 'content-type': 'text/html' },
          body: '<html>502 Bad Gateway</html>',
        }),
      ),
    );
    expect(diag).toEqual({
      status: 502,
      cfRay: '8f1-SJC',
      server: 'cloudflare',
      contentType: 'text/html',
      bodySnippet: '<html>502 Bad Gateway</html>',
    });
  });

  it('bounds the body snippet — it is the proxy\'s error text, not the transcript', async () => {
    const diag = await transcribeHttpDiagnostics(
      functionsHttpError(fakeResponse({ status: 413, body: 'x'.repeat(2000) })),
    );
    expect(diag?.bodySnippet).toHaveLength(TRANSCRIBE_BODY_SNIPPET_CHARS);
    expect(TRANSCRIBE_BODY_SNIPPET_CHARS).toBeLessThanOrEqual(512);
  });

  it('still reports the status when the body cannot be read', async () => {
    const diag = await transcribeHttpDiagnostics(
      functionsHttpError(fakeResponse({ status: 404, textThrows: true })),
    );
    expect(diag).toEqual({ status: 404, cfRay: null, server: null, contentType: null, bodySnippet: null });
  });

  it('reads the body directly when the Response cannot be cloned, and survives a throwing headers.get', async () => {
    const response = {
      status: 500,
      headers: {
        get: () => {
          throw new Error('headers detached');
        },
      },
      text: () => Promise.resolve('upstream exploded'),
    };
    const diag = await transcribeHttpDiagnostics(functionsHttpError(response));
    expect(diag).toEqual({
      status: 500,
      cfRay: null,
      server: null,
      contentType: null,
      bodySnippet: 'upstream exploded',
    });
  });

  it('is null for anything that is not an HTTP error', async () => {
    await expect(transcribeHttpDiagnostics(new Error('offline'))).resolves.toBeNull();
    await expect(transcribeHttpDiagnostics(undefined)).resolves.toBeNull();
  });
});

describe('parseTranscribeResponse + transcriptionSentryContext', () => {
  const diag: TranscribeHttpDiagnostics = {
    status: 502,
    cfRay: '8f1-SJC',
    server: 'cloudflare',
    contentType: 'text/html',
    bodySnippet: 'Bad Gateway',
  };

  it('carries the diagnostics on the stable error so the later capture can attach them', () => {
    let thrown: unknown;
    try {
      parseTranscribeResponse(null, new Error('non-2xx'), diag);
    } catch (e) {
      thrown = e;
    }
    expect((thrown as Error).message).toBe(
      'The voice transcription service is unavailable. Please try again.',
    );
    expect(transcriptionSentryContext(thrown)).toEqual({
      tags: { 'transcribe.status': '502' },
      extra: { transcribe: diag },
    });
  });

  it('adds nothing for errors without diagnostics', () => {
    expect(transcriptionSentryContext(new Error('file missing'))).toEqual({ tags: {}, extra: {} });
    expect(transcriptionSentryContext('not an error')).toEqual({ tags: {}, extra: {} });
    let thrown: unknown;
    try {
      parseTranscribeResponse(null, new Error('non-2xx'));
    } catch (e) {
      thrown = e;
    }
    expect(transcriptionSentryContext(thrown)).toEqual({ tags: {}, extra: {} });
  });
});

// GOO-678: the `transcribe` function refuses a request whose `x-goodparts-expected-uid` names a
// different account than the JWT resolves to. The client has to recognise THAT 403 specifically,
// because it means "park this take for its real owner", not "the service is down".
describe('isSessionMismatchResponse', () => {
  const at403 = (bodySnippet: string | null): TranscribeHttpDiagnostics => ({
    status: 403,
    cfRay: null,
    server: null,
    contentType: 'application/json',
    bodySnippet,
  });

  it('recognises the function\'s own session_mismatch body', () => {
    expect(isSessionMismatchResponse(at403('{"error":"session_mismatch"}'))).toBe(true);
  });

  it('ignores a 403 that is not this code', () => {
    // Status alone must not be enough: a proxy or a future authorization failure can also 403,
    // and parking the take for a different owner would be the wrong response to either.
    expect(isSessionMismatchResponse(at403('{"error":"unauthorized"}'))).toBe(false);
    expect(isSessionMismatchResponse(at403('<html>Forbidden</html>'))).toBe(false);
    expect(isSessionMismatchResponse(at403(null))).toBe(false);
  });

  it('ignores the same body on another status, and a non-HTTP failure', () => {
    expect(
      isSessionMismatchResponse({ ...at403('{"error":"session_mismatch"}'), status: 502 }),
    ).toBe(false);
    expect(isSessionMismatchResponse(null)).toBe(false);
    expect(isSessionMismatchResponse(undefined)).toBe(false);
  });
});

describe('isCloudVoicePausedResponse (GOO-1019)', () => {
  const at503 = (bodySnippet: string | null): TranscribeHttpDiagnostics => ({
    status: 503,
    cfRay: null,
    server: null,
    contentType: 'application/json',
    bodySnippet,
  });

  it('recognises the function refusing because cloud voice is switched off', () => {
    expect(isCloudVoicePausedResponse(at503('{"error":"cloud_voice_paused"}'))).toBe(true);
  });

  it('leaves any other 503 an outage', () => {
    // A proxy or a real outage answers 503 too, and must stay a failure the Retry can clear.
    expect(isCloudVoicePausedResponse(at503('{"error":"transcription failed"}'))).toBe(false);
    expect(isCloudVoicePausedResponse(at503('<html>Service Unavailable</html>'))).toBe(false);
    expect(isCloudVoicePausedResponse(at503('null'))).toBe(false);
    expect(isCloudVoicePausedResponse(at503(null))).toBe(false);
  });

  it('ignores the same body on another status, and a non-HTTP failure', () => {
    expect(isCloudVoicePausedResponse({ ...at503('{"error":"cloud_voice_paused"}'), status: 500 })).toBe(false);
    expect(isCloudVoicePausedResponse(null)).toBe(false);
    expect(isCloudVoicePausedResponse(undefined)).toBe(false);
  });
});

describe('transcribeGrantRefusal (GOO-1020)', () => {
  const at = (status: number, bodySnippet?: string) => ({ status, bodySnippet }) as Parameters<typeof transcribeGrantRefusal>[0];

  it('names the two refusals the function answers with a 403', () => {
    expect(transcribeGrantRefusal(at(403, '{"error":"collection_grant_missing"}'))).toBe('collection_grant_missing');
    expect(transcribeGrantRefusal(at(403, '{"error":"processing_withdrawn"}'))).toBe('processing_withdrawn');
  });

  it('is null for another status, another code, or a body that is not the function\'s JSON', () => {
    expect(transcribeGrantRefusal(at(503, '{"error":"collection_grant_missing"}'))).toBeNull();
    expect(transcribeGrantRefusal(at(403, '{"error":"session_mismatch"}'))).toBeNull();
    expect(transcribeGrantRefusal(at(403, '<html>Forbidden</html>'))).toBeNull();
    expect(transcribeGrantRefusal(at(403, 'null'))).toBeNull();
    expect(transcribeGrantRefusal(at(403))).toBeNull();
    expect(transcribeGrantRefusal(null)).toBeNull();
  });
});
