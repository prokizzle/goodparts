import { CollectionGrantRequiredError, ServerGrantRefusalError } from '../../collectionGrant';
import { CloudVoicePausedError, parseTranscribeResponse } from '../cloudAssemblyAIParse';
import type { TranscribeHttpDiagnostics } from '../transcribeDiagnostics';

describe('parseTranscribeResponse', () => {
  it('returns the transcript text on success', () => {
    expect(parseTranscribeResponse({ text: 'hello world' }, null)).toBe('hello world');
  });

  it('returns empty string when the transcript is blank', () => {
    expect(parseTranscribeResponse({ text: '' }, null)).toBe('');
  });

  it('throws the friendly message when the function returned an error', () => {
    expect(() => parseTranscribeResponse(null, { message: 'boom' })).toThrow(
      'The voice transcription service is unavailable. Please try again.',
    );
  });

  it('throws when the response has no text field', () => {
    expect(() => parseTranscribeResponse({ notText: 1 }, null)).toThrow(
      'The voice transcription service is unavailable. Please try again.',
    );
  });
});

describe('the cloud_voice kill switch (GOO-1019)', () => {
  const paused: TranscribeHttpDiagnostics = {
    status: 503,
    cfRay: null,
    server: null,
    contentType: 'application/json',
    bodySnippet: '{"error":"cloud_voice_paused"}',
  };

  it('throws CloudVoicePausedError for a 503 cloud_voice_paused, not the outage message', () => {
    let thrown: unknown;
    try {
      parseTranscribeResponse(null, new Error('non-2xx'), paused);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(CloudVoicePausedError);
    expect((thrown as Error).name).toBe('CloudVoicePausedError');
  });

  it('keeps any other 503 the stable outage message', () => {
    expect(() =>
      parseTranscribeResponse(null, new Error('non-2xx'), { ...paused, bodySnippet: '{"error":"transcription failed"}' }),
    ).toThrow('The voice transcription service is unavailable. Please try again.');
  });
});

describe('the collection-grant refusals (GOO-1020)', () => {
  const at = (status: number, bodySnippet: string): TranscribeHttpDiagnostics =>
    ({ status, bodySnippet }) as TranscribeHttpDiagnostics;
  const thrownBy = (diagnostics: TranscribeHttpDiagnostics) => {
    try {
      parseTranscribeResponse(null, new Error('non-2xx'), diagnostics);
    } catch (error) {
      return error;
    }
    throw new Error('expected a throw');
  };

  it('reads a 403 collection_grant_missing as unknown: kept and retried', () => {
    const thrown = thrownBy(at(403, '{"error":"collection_grant_missing"}'));
    expect(thrown).toBeInstanceOf(ServerGrantRefusalError); // so the drain can count repeats
    expect((thrown as CollectionGrantRequiredError).status).toBe('unknown');
  });

  it('reads a 403 processing_withdrawn as missing: waits for the person', () => {
    const thrown = thrownBy(at(403, '{"error":"processing_withdrawn"}'));
    expect((thrown as CollectionGrantRequiredError).status).toBe('missing');
  });

  it('keeps any other 403 the stable outage message', () => {
    const thrown = thrownBy(at(403, '{"error":"app_not_allowed"}'));
    expect(thrown).not.toBeInstanceOf(CollectionGrantRequiredError);
    expect((thrown as Error).message).toBe('The voice transcription service is unavailable. Please try again.');
  });
});
