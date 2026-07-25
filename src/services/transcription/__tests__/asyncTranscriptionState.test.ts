import {
  ASYNC_TRANSCRIPTION_THRESHOLD_SEC,
  shouldUseAsyncTranscription,
} from '../asyncTranscriptionState';

describe('ASYNC_TRANSCRIPTION_THRESHOLD_SEC', () => {
  it('is a positive number of seconds', () => {
    expect(ASYNC_TRANSCRIPTION_THRESHOLD_SEC).toBeGreaterThan(0);
  });
});

describe('shouldUseAsyncTranscription', () => {
  const T = ASYNC_TRANSCRIPTION_THRESHOLD_SEC;

  it('is async for a long cloud take (>= threshold)', () => {
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: T })).toBe(true);
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: T + 1 })).toBe(true);
  });

  it('is sync for a short cloud take (< threshold)', () => {
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: T - 1 })).toBe(false);
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: 0 })).toBe(false);
  });

  it('is never async for the on-device engine, regardless of length', () => {
    expect(shouldUseAsyncTranscription({ engine: 'whisperOnDevice', durationSec: T + 100 })).toBe(false);
    expect(shouldUseAsyncTranscription({ engine: 'whisperOnDevice', durationSec: 1 })).toBe(false);
  });

  // Only cloudAssemblyAI has the Storage + worker + webhook path, so any other
  // declared engine must stay synchronous rather than fall into it by default.
  it('is never async for a non-cloud engine outside EffectiveEngine', () => {
    expect(
      shouldUseAsyncTranscription({ engine: 'speechAnalyzerOnDevice', durationSec: T + 100 }),
    ).toBe(false);
  });
});
