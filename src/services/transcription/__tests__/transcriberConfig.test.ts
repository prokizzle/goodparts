import {
  TRANSCRIBER_IDS,
  DEFAULT_TRANSCRIBER_ID,
  resolveTranscriberId,
} from '../transcriberConfig';

describe('transcriber id constants', () => {
  it('defaults to on-device whisper in Phase 1', () => {
    expect(DEFAULT_TRANSCRIBER_ID).toBe('whisperOnDevice');
  });

  it('lists every known engine id', () => {
    expect(TRANSCRIBER_IDS).toContain('whisperOnDevice');
    expect(TRANSCRIBER_IDS).toContain('cloudAssemblyAI');
    expect(TRANSCRIBER_IDS).toContain('speechAnalyzerOnDevice');
  });

  it('keeps the default within the known id set', () => {
    expect(TRANSCRIBER_IDS).toContain(DEFAULT_TRANSCRIBER_ID);
  });
});

describe('resolveTranscriberId', () => {
  it('returns the default when there is no stored choice', () => {
    expect(resolveTranscriberId(null)).toBe('whisperOnDevice');
    expect(resolveTranscriberId(undefined)).toBe('whisperOnDevice');
  });

  it('honours a stored choice that is currently available', () => {
    expect(resolveTranscriberId('whisperOnDevice')).toBe('whisperOnDevice');
  });

  it('falls back to the default when the stored choice is not yet built', () => {
    // Phase 1 only builds whisper, so a stale "cloud" preference must not select it.
    expect(resolveTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
  });

  it('falls back to the default for an unrecognized value', () => {
    expect(resolveTranscriberId('totally-bogus')).toBe('whisperOnDevice');
  });

  it('honours a stored choice when it is explicitly listed as available (future)', () => {
    expect(
      resolveTranscriberId('cloudAssemblyAI', ['whisperOnDevice', 'cloudAssemblyAI']),
    ).toBe('cloudAssemblyAI');
  });
});
