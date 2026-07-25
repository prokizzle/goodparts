// Regression coverage for the cloud sync path. This module is in the
// `collectCoverageFrom` exclusion list (it is thin glue over expo-file-system +
// supabase-js), which is exactly why the body-serialization bug below reached
// production untested — nothing ever asserted what actually goes over the wire.
const mockReadAsStringAsync = jest.fn();
const mockInvoke = jest.fn();
const mockEnsureAuth = jest.fn();

jest.mock('expo-file-system/legacy', () => ({
  readAsStringAsync: (...args: unknown[]) => mockReadAsStringAsync(...args),
  EncodingType: { Base64: 'base64' },
}));

jest.mock('../../../supabase/config', () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => mockInvoke(...args) } },
  ensureSupabaseAuth: () => mockEnsureAuth(),
}));

import { cloudAssemblyAITranscriber } from '../cloudAssemblyAI';

// "RIFF" — the first four bytes of any WAV header, so a correctly-transmitted body
// is recognizable byte-for-byte at the far end.
const RIFF_B64 = 'UklGRg==';
const RIFF_BYTES = [0x52, 0x49, 0x46, 0x46];

beforeEach(() => {
  jest.clearAllMocks();
  mockReadAsStringAsync.mockResolvedValue(RIFF_B64);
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

  // Asserts ORDER, not just that both ran. The Edge Function rejects an unauthenticated
  // caller with 401, so an invoke that raced ahead of ensureSupabaseAuth would fail for a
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

  it('surfaces the stable message when reading the file throws', async () => {
    mockReadAsStringAsync.mockRejectedValue(new Error('ENOENT'));
    await expect(
      cloudAssemblyAITranscriber.transcribe('file:///take.wav', { language: 'en' }),
    ).rejects.toThrow('The voice transcription service is unavailable. Please try again.');
  });
});
