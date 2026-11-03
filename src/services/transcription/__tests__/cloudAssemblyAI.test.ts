// Regression coverage for the cloud sync path. This module is in the
// `collectCoverageFrom` exclusion list (it is thin glue over expo-file-system +
// supabase-js), which is exactly why the body-serialization bug below reached
// production untested — nothing ever asserted what actually goes over the wire.
const mockBytes = jest.fn();
const mockFileUris: string[] = [];
const mockInvoke = jest.fn();
const mockEnsureAuth = jest.fn();

// goodparts-bs5: the take is read as bytes natively (File.bytes(), as the import flow does), not
// as a base64 string decoded in a JS loop on the JS thread right after Stop.
jest.mock('expo-file-system', () => ({
  File: class {
    constructor(uri: string) {
      mockFileUris.push(uri);
    }
    bytes(): Promise<Uint8Array> {
      return mockBytes();
    }
  },
}));

jest.mock('../../../supabase/config', () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => mockInvoke(...args) } },
  requireSupabaseSession: () => mockEnsureAuth(),
}));

const mockBreadcrumb = jest.fn();
jest.mock('../../sentry', () => ({
  addAppBreadcrumb: (...args: unknown[]) => mockBreadcrumb(...args),
}));

import {
  cloudAssemblyAITranscriber,
  TranscribeCancelledError,
  TranscribeOwnershipMismatchError,
} from '../cloudAssemblyAI';
import { transcriptionSentryContext } from '../transcribeDiagnostics';
import { CloudVoicePausedError } from '../cloudAssemblyAIParse';

// "RIFF" — the first four bytes of any WAV header, so a correctly-transmitted body
// is recognizable byte-for-byte at the far end.
const RIFF_BYTES = [0x52, 0x49, 0x46, 0x46];

beforeEach(() => {
  jest.clearAllMocks();
  mockFileUris.length = 0;
  mockBytes.mockImplementation(() => Promise.resolve(new Uint8Array(RIFF_BYTES)));
  mockEnsureAuth.mockResolvedValue('uid-1');
  mockInvoke.mockResolvedValue({ data: { text: 'hello world' }, error: null });
});

describe('cloudAssemblyAITranscriber.transcribe', () => {
  it('returns the transcribed text on success', async () => {
    await expect(cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' })).resolves.toBe(
      'hello world',
    );
  });

  // THE regression guard. supabase-js forwards a body verbatim only for
  // Blob / ArrayBuffer / FormData / string — anything else, including a Uint8Array,
  // is JSON.stringify'd into `{"0":82,"1":73,...}` and uploaded to AssemblyAI as the
  // audio file, which rejects it as text/plain. Asserting the CONSTRUCTOR, not just
  // the bytes, is the whole point: a Uint8Array carries the same bytes and would pass
  // a content-only assertion while still being serialized wrong on the wire.
  it('sends the WAV as an ArrayBuffer, not a Uint8Array that supabase-js would JSON-stringify', async () => {
    await cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' });

    expect(mockInvoke).toHaveBeenCalledTimes(1);
    const [fnName, opts] = mockInvoke.mock.calls[0] as [string, { body: unknown; headers: unknown }];
    expect(fnName).toBe('transcribe');
    expect(opts.body).toBeInstanceOf(ArrayBuffer);
    expect(opts.body).not.toBeInstanceOf(Uint8Array);
    // Byte-exact: the decoded WAV bytes, nothing added, nothing truncated.
    expect(Array.from(new Uint8Array(opts.body as ArrayBuffer))).toEqual(RIFF_BYTES);
    expect(opts.headers).toEqual({ 'content-type': 'application/octet-stream' });
  });

  it('reads the take it was given, as bytes, and sends their buffer uncopied', async () => {
    const bytes = new Uint8Array(RIFF_BYTES);
    mockBytes.mockResolvedValueOnce(bytes);
    await cloudAssemblyAITranscriber.transcribe('file:///take-7.wav', { language: 'en' });

    expect(mockFileUris).toEqual(['file:///take-7.wav']);
    const [, opts] = mockInvoke.mock.calls[0] as [string, { body: unknown }];
    expect(opts.body).toBe(bytes.buffer);
  });

  // Asserts ORDER, not just that both ran. The Edge Function rejects an unauthenticated
  // caller with 401, so an invoke that raced ahead of requireSupabaseSession would fail for a
  // reason the user-facing copy cannot distinguish from a real outage. `toHaveBeenCalled`
  // alone would stay green through exactly that regression.
  it('authenticates before invoking, so the function never sees an anonymous caller', async () => {
    await cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' });

    expect(mockEnsureAuth).toHaveBeenCalled();
    expect(mockInvoke).toHaveBeenCalled();
    expect(mockEnsureAuth.mock.invocationCallOrder[0]).toBeLessThan(
      mockInvoke.mock.invocationCallOrder[0]!,
    );
  });

  // Every failure mode collapses to one stable, user-facing message — no
  // network/provider detail leaks into the pending-card copy.
  it('surfaces the stable message when the function returns an error', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('non-2xx') });
    await expect(
      cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' }),
    ).rejects.toThrow('The voice transcription service is unavailable. Please try again.');
  });

  // GOODPARTS-IOS-13 (GOO-480): a non-2xx used to reach Sentry as "non-2xx" and nothing
  // else. The status, proxy headers and body snippet are read off the Response and ride
  // on the stable error so the worker's capture can attach them; and the breadcrumb is
  // the only request record Android has (no native HTTP breadcrumbs there).
  it('records status, proxy headers and a body snippet for a non-2xx, on the error and as a breadcrumb', async () => {
    const httpError = Object.assign(new Error('Edge Function returned a non-2xx status code'), {
      name: 'FunctionsHttpError',
      context: {
        status: 502,
        headers: { get: (name: string) => ({ 'cf-ray': '8f1-SJC', server: 'cloudflare' })[name] ?? null },
        text: () => Promise.resolve('<html>502</html>'),
      },
    });
    mockInvoke.mockResolvedValue({ data: null, error: httpError });

    let thrown: unknown;
    await cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' }).catch((e) => {
      thrown = e;
    });

    expect((thrown as Error).message).toBe('The voice transcription service is unavailable. Please try again.');
    expect(transcriptionSentryContext(thrown)).toEqual({
      tags: { 'transcribe.status': '502' },
      extra: {
        transcribe: { status: 502, cfRay: '8f1-SJC', server: 'cloudflare', contentType: null, bodySnippet: '<html>502</html>' },
      },
    });
    const nonOk = mockBreadcrumb.mock.calls.find((c) => c[1] === 'transcribe non-2xx');
    expect(nonOk?.[0]).toBe('transcribe');
    expect(nonOk?.[2]).toMatchObject({ status: 502, cfRay: '8f1-SJC', bytes: RIFF_BYTES.length });
    expect(nonOk?.[3]).toBe('warning');
    expect(mockBreadcrumb.mock.calls.some((c) => c[1] === 'transcribe request')).toBe(true);
  });

  it('labels a failure with no Response as such, rather than as a non-2xx', async () => {
    const relay = Object.assign(new Error('Failed to send a request to the Edge Function'), {
      name: 'FunctionsFetchError',
    });
    mockInvoke.mockResolvedValue({ data: null, error: relay });
    await expect(
      cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' }),
    ).rejects.toThrow('The voice transcription service is unavailable. Please try again.');
    const crumb = mockBreadcrumb.mock.calls.find((c) => c[1] === 'transcribe no response');
    expect(crumb?.[2]).toMatchObject({ status: 'none', cfRay: 'none' });
    expect(mockBreadcrumb.mock.calls.some((c) => c[1] === 'transcribe non-2xx')).toBe(false);
  });

  // The drain passes a signal it aborts when the take is discarded. Checked after the session
  // lookup, so a discard confirmed during it sends nothing.
  it('sends nothing when the signal is aborted before the request', async () => {
    const controller = new AbortController();
    mockEnsureAuth.mockImplementation(async () => {
      controller.abort();
      return 'uid-1';
    });

    await expect(
      cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en', signal: controller.signal }),
    ).rejects.toThrow(TranscribeCancelledError);
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  // GOO-654: the LAST check before the request. requireSupabaseSession() resolves the live
  // session AFTER the WAV read (the await this whole thing is guarding), so this is where an
  // account switch that lands during that read is caught, immediately before invoke() would send
  // account A's audio under account B's session.
  describe('ownership re-check before the request', () => {
    it('sends nothing when the live session no longer matches the expected owner', async () => {
      // Simulates account B having signed in while the WAV read (before this resolves) was
      // still pending: the session requireSupabaseSession() resolves is NOT the account this
      // take was recorded for.
      mockEnsureAuth.mockResolvedValue('uid-B');

      await expect(
        cloudAssemblyAITranscriber.transcribe('file:///take.wav', {
          language: 'en',
          expectedUid: 'uid-A',
        }),
      ).rejects.toThrow(TranscribeOwnershipMismatchError);
      expect(mockInvoke).not.toHaveBeenCalled();
    });

    // Fail-before/pass-after: without the guard this added, the mismatch above would reach
    // invoke() under uid-B. With it, a matching live session still sends normally.
    it('sends when the live session matches the expected owner', async () => {
      mockEnsureAuth.mockResolvedValue('uid-A');

      await expect(
        cloudAssemblyAITranscriber.transcribe('file:///take.wav', {
          language: 'en',
          expectedUid: 'uid-A',
        }),
      ).resolves.toBe('hello world');
      expect(mockInvoke).toHaveBeenCalledTimes(1);
    });

    it('sends when no owner is stated, matching the previous no-check behavior', async () => {
      mockEnsureAuth.mockResolvedValue('uid-whatever');

      await expect(
        cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' }),
      ).resolves.toBe('hello world');
      expect(mockInvoke).toHaveBeenCalledTimes(1);
    });
  });

  // invoke reads the session token again before fetch, so the check above is not the last await
  // before the send. The signal goes to the request, and a request it dropped is reported as
  // cancelled rather than as an outage.
  it('hands the signal to the request, and reports a request the signal dropped as cancelled', async () => {
    const controller = new AbortController();
    mockInvoke.mockImplementation(async () => {
      controller.abort();
      return { data: null, error: Object.assign(new Error('Aborted'), { name: 'FunctionsFetchError' }) };
    });

    await expect(
      cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en', signal: controller.signal }),
    ).rejects.toThrow(TranscribeCancelledError);
    const [, opts] = mockInvoke.mock.calls[0] as [string, { signal?: AbortSignal }];
    expect(opts.signal).toBe(controller.signal);
    expect(mockBreadcrumb.mock.calls.some((c) => c[1] === 'transcribe no response')).toBe(false);
  });

  it('sends the audio when the signal is not aborted', async () => {
    const controller = new AbortController();
    await expect(
      cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en', signal: controller.signal }),
    ).resolves.toBe('hello world');
    expect(mockInvoke).toHaveBeenCalledTimes(1);
  });

  it('surfaces the stable message when reading the file throws', async () => {
    mockBytes.mockRejectedValue(new Error('ENOENT'));
    await expect(
      cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' }),
    ).rejects.toThrow('The voice transcription service is unavailable. Please try again.');
  });

  // GOO-678. The re-check above is NOT the last thing before the send: invoke reads the session
  // token again before it fetches, so an account switch landing there still sends account A's
  // audio under account B's JWT and no client-side check can see it. The account rides on the
  // request instead, and the function refuses a mismatch server-side.
  describe('the expected-caller header, and the 403 it can come back with', () => {
    it('states the recording account on the request when one is given', async () => {
      await cloudAssemblyAITranscriber.transcribe('file:///take.wav', {
        language: 'en',
        expectedUid: 'uid-1',
      });

      const [, opts] = mockInvoke.mock.calls[0] as [string, { headers: Record<string, string> }];
      expect(opts.headers).toEqual({
        'content-type': 'application/octet-stream',
        'x-goodparts-expected-uid': 'uid-1',
      });
    });

    it('omits the header entirely when there is no account to state', async () => {
      // Omitted, not blank: the server reads a missing header as "no expectation", which is
      // also how installs on an older OTA bundle behave. A blank one would be a new shape.
      await cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' });

      const [, opts] = mockInvoke.mock.calls[0] as [string, { headers: Record<string, string> }];
      expect(opts.headers).toEqual({ 'content-type': 'application/octet-stream' });
      expect('x-goodparts-expected-uid' in opts.headers).toBe(false);
    });

    /** The 403 the function answers with: `jsonError(403, 'session_mismatch')`. */
    const sessionMismatch403 = () =>
      Object.assign(new Error('Edge Function returned a non-2xx status code'), {
        name: 'FunctionsHttpError',
        context: {
          status: 403,
          headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
          text: () => Promise.resolve('{"error":"session_mismatch"}'),
        },
      });

    it('reports a 403 session_mismatch as an ownership mismatch, so the take parks instead of failing', async () => {
      mockInvoke.mockResolvedValue({ data: null, error: sessionMismatch403() });

      await expect(
        cloudAssemblyAITranscriber.transcribe('file:///take.wav', {
          language: 'en',
          expectedUid: 'uid-1',
        }),
      ).rejects.toThrow(TranscribeOwnershipMismatchError);
    });

    it('does not collapse that 403 into the stable outage message or the non-2xx breadcrumb', async () => {
      // The whole point: recording.ts branches on the error CLASS. Wrapped as the stable
      // "service is unavailable" error it would fail the take and show an outage card for a
      // privacy guard working exactly as intended.
      mockInvoke.mockResolvedValue({ data: null, error: sessionMismatch403() });

      let thrown: unknown;
      await cloudAssemblyAITranscriber
        .transcribe('file:///take.wav', { language: 'en', expectedUid: 'uid-1' })
        .catch((e) => {
          thrown = e;
        });

      expect(thrown).toBeInstanceOf(TranscribeOwnershipMismatchError);
      expect((thrown as Error).message).not.toContain('unavailable');
      expect(mockBreadcrumb.mock.calls.some((c) => c[1] === 'transcribe non-2xx')).toBe(false);
      const crumb = mockBreadcrumb.mock.calls.find((c) => c[1] === 'transcribe session mismatch');
      expect(crumb?.[2]).toMatchObject({ status: 403 });
      expect(crumb?.[3]).toBe('warning');
    });

    it('leaves every other 403 on the ordinary outage path', async () => {
      mockInvoke.mockResolvedValue({
        data: null,
        error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
          name: 'FunctionsHttpError',
          context: {
            status: 403,
            headers: { get: () => null },
            text: () => Promise.resolve('<html>403 Forbidden</html>'),
          },
        }),
      });

      await expect(
        cloudAssemblyAITranscriber.transcribe('file:///take.wav', {
          language: 'en',
          expectedUid: 'uid-1',
        }),
      ).rejects.toThrow('The voice transcription service is unavailable. Please try again.');
      expect(mockBreadcrumb.mock.calls.some((c) => c[1] === 'transcribe non-2xx')).toBe(true);
    });

    // GOO-1019: the function answers 503 cloud_voice_paused, before any upload, while the
    // cloud_voice kill switch is off. The drain holds the take on the error's class.
    it('reports a 503 cloud_voice_paused as CloudVoicePausedError, with its own breadcrumb', async () => {
      mockInvoke.mockResolvedValue({
        data: null,
        error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
          name: 'FunctionsHttpError',
          context: {
            status: 503,
            headers: { get: (name: string) => (name === 'content-type' ? 'application/json' : null) },
            text: () => Promise.resolve('{"error":"cloud_voice_paused"}'),
          },
        }),
      });

      await expect(
        cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en', expectedUid: 'uid-1' }),
      ).rejects.toThrow(CloudVoicePausedError);
      expect(mockBreadcrumb.mock.calls.some((c) => c[1] === 'transcribe non-2xx')).toBe(false);
      const crumb = mockBreadcrumb.mock.calls.find((c) => c[1] === 'transcribe cloud voice paused');
      expect(crumb?.[2]).toMatchObject({ status: 503 });
    });
  });
});
