import {
  classifyTranscriptionFailure,
  LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE,
  MAX_NETWORK_ATTEMPTS,
  retryDelayMs,
  shouldRetryTranscription,
} from '../transcriptionRetryPolicy';
import { parseTranscribeResponse } from '../transcription/cloudAssemblyAIParse';

describe('classifyTranscriptionFailure', () => {
  it('recognises the failure that actually happened in production', () => {
    // GOODPARTS-IOS-16: the request never left the device, and the same edge
    // function answered 200 twenty-two seconds later.
    const error = new Error('Failed to send a request to the Edge Function');
    error.name = 'FunctionsFetchError';
    expect(classifyTranscriptionFailure(error, false)).toBe('network');
  });

  it('treats a react-native fetch failure as network', () => {
    expect(classifyTranscriptionFailure(new Error('Network request failed'), false)).toBe('network');
  });

  it('treats a timeout as network', () => {
    expect(classifyTranscriptionFailure(new Error('Upload timed out. Please try again.'), false))
      .toBe('network');
  });

  it('treats a 5xx as the server saying "not now"', () => {
    expect(classifyTranscriptionFailure(new Error('Audio upload failed (HTTP 503).'), false))
      .toBe('network');
  });

  it('treats the whole 5xx range as "not now", not just the familiar codes', () => {
    // A CDN in front of the edge function answers 520/522/524 for this class of
    // problem, and 507 is capacity. Matching only 500-504 would kill takes the
    // server would have accepted moments later.
    for (const status of [500, 502, 503, 507, 520, 522, 524, 599]) {
      expect(classifyTranscriptionFailure(new Error(`Upload failed (HTTP ${status}).`), false))
        .toBe('network');
    }
  });

  it('does not treat a 4xx that is not a rate limit as retryable', () => {
    // 400/401/403 are the server saying "no", not "not now" — retrying re-asks a
    // question that was already answered.
    for (const status of [400, 401, 403, 404, 422]) {
      expect(classifyTranscriptionFailure(new Error(`Upload failed (HTTP ${status}).`), false))
        .toBe('terminal');
    }
  });

  it('treats a rate limit as retryable', () => {
    expect(classifyTranscriptionFailure(new Error('Request failed with 429'), false)).toBe('network');
  });

  it('treats a non-2xx edge function response as retryable', () => {
    expect(classifyTranscriptionFailure(new Error('Edge Function returned a non-2xx status code'), false))
      .toBe('network');
  });

  it('reads the HTTP status preserved on the stable cloud error', () => {
    let thrown: unknown;
    try {
      parseTranscribeResponse(null, new Error('Edge Function returned a non-2xx status code'), {
        status: 502,
        cfRay: null,
        server: null,
        contentType: 'text/plain',
        bodySnippet: 'Bad Gateway',
      });
    } catch (error) {
      thrown = error;
    }
    expect(classifyTranscriptionFailure(thrown, false)).toBe('network');

    try {
      parseTranscribeResponse(null, new Error('Edge Function returned a non-2xx status code'), {
        status: 403,
        cfRay: null,
        server: null,
        contentType: 'text/plain',
        bodySnippet: 'Forbidden',
      });
    } catch (error) {
      thrown = error;
    }
    expect(classifyTranscriptionFailure(thrown, false)).toBe('terminal');
  });

  it('keeps a gate rejection out of the retry path entirely', () => {
    // The trial gate is a real answer, not a hiccup — retrying just re-asks a
    // question the server already answered.
    expect(classifyTranscriptionFailure(new Error('trial_exhausted'), true)).toBe('gated');
  });

  it('does not retry a missing recording', () => {
    // GOODPARTS-IOS-14: the file is gone. Every attempt fails identically.
    expect(classifyTranscriptionFailure(new Error("File '/x/recording-1.wav' is not readable"), false))
      .toBe('terminal');
  });

  it('does not retry a local transcribe timeout, despite it saying "timed out"', () => {
    // The model took too long on this device over this file. Neither of those changes
    // in five seconds, so a retry re-runs an expensive job to land in the same place.
    expect(classifyTranscriptionFailure(new Error(LOCAL_TRANSCRIBE_TIMEOUT_MESSAGE), false))
      .toBe('terminal');
  });

  it('still retries a network timeout', () => {
    // The override above must not take the whole "timed out" class with it — an iOS
    // NSURLError timeout is the blip this feature exists for.
    expect(classifyTranscriptionFailure(new Error('The request timed out.'), false))
      .toBe('network');
    expect(classifyTranscriptionFailure(new Error('Upload timed out. Please try again.'), false))
      .toBe('network');
  });

  it('defaults an unrecognised failure to terminal', () => {
    // Being wrong in this direction is today's behaviour; being wrong the other way
    // is three times the delay and the Sentry noise before the user is told.
    expect(classifyTranscriptionFailure(new Error('something unfamiliar'), false)).toBe('terminal');
  });

  it('handles a thrown non-Error without crashing the drain', () => {
    expect(classifyTranscriptionFailure({ message: 'Network request failed' }, false)).toBe('network');
    expect(classifyTranscriptionFailure('network error', false)).toBe('network');
    expect(classifyTranscriptionFailure(null, false)).toBe('terminal');
    expect(classifyTranscriptionFailure(undefined, false)).toBe('terminal');
    expect(classifyTranscriptionFailure({}, false)).toBe('terminal');
  });

  it('matches the signature wherever it appears in the message', () => {
    expect(classifyTranscriptionFailure(new Error('whisper: ECONNRESET while reading'), false))
      .toBe('network');
  });
});

describe('shouldRetryTranscription', () => {
  it('retries a network failure that has not exhausted its attempts', () => {
    expect(shouldRetryTranscription('network', 1)).toBe(true);
    expect(shouldRetryTranscription('network', MAX_NETWORK_ATTEMPTS - 1)).toBe(true);
  });

  it('stops once the attempts are spent, so a real outage still surfaces', () => {
    expect(shouldRetryTranscription('network', MAX_NETWORK_ATTEMPTS)).toBe(false);
    expect(shouldRetryTranscription('network', MAX_NETWORK_ATTEMPTS + 5)).toBe(false);
  });

  it('never retries a gated take', () => {
    expect(shouldRetryTranscription('gated', 1)).toBe(false);
  });

  it('never retries a terminal failure', () => {
    expect(shouldRetryTranscription('terminal', 1)).toBe(false);
  });
});

describe('retryDelayMs', () => {
  it('waits long enough to outlast a blip on the first retry', () => {
    expect(retryDelayMs(1)).toBe(5000);
  });

  it('backs off rather than hammering', () => {
    expect(retryDelayMs(2)).toBeGreaterThan(retryDelayMs(1));
  });

  it('clears the ~20 second recovery seen in production within its budget', () => {
    // GOODPARTS-IOS-16 recovered in ~22s; the attempts must span at least that.
    const total = retryDelayMs(1) + retryDelayMs(2);
    expect(total).toBeGreaterThanOrEqual(20_000);
  });

  it('stays in seconds, not minutes — the user is still holding the phone', () => {
    expect(retryDelayMs(MAX_NETWORK_ATTEMPTS)).toBeLessThanOrEqual(60_000);
  });

  it('treats a zero or negative attempt as the first', () => {
    expect(retryDelayMs(0)).toBe(retryDelayMs(1));
    expect(retryDelayMs(-3)).toBe(retryDelayMs(1));
  });
});
