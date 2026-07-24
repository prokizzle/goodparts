import { parseTranscribeResponse } from '../cloudAssemblyAIParse';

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
