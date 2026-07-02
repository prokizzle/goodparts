import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  RECORDING_MAX_DURATION_SEC,
  RECORDING_WARN_THRESHOLD_SEC,
  clampFraction,
  classifyRecordingDuration,
  secondsUntilCap,
  shouldStopRecordingOnAppState,
  normalizeRecordingError,
  extractTranscription,
  stripNonSpeechMarkers,
} from '../recordingUtils';

describe('WHISPER_MODEL_FILENAME', () => {
  it('is the small English Whisper model', () => {
    expect(WHISPER_MODEL_FILENAME).toBe('ggml-small.en.bin');
  });
});

describe('WHISPER_MODEL_URL', () => {
  it('points to the Hugging Face whisper.cpp release', () => {
    expect(WHISPER_MODEL_URL).toContain('huggingface.co/ggerganov/whisper.cpp');
    expect(WHISPER_MODEL_URL).toContain(WHISPER_MODEL_FILENAME);
  });

  it('pins an immutable commit revision, not the moving main ref', () => {
    // A `resolve/main` URL lets upstream re-uploads change the file size and
    // break the exact-size cache check (model re-downloads every launch).
    expect(WHISPER_MODEL_URL).not.toContain('/resolve/main/');
    expect(WHISPER_MODEL_URL).toMatch(/\/resolve\/[0-9a-f]{40}\//);
  });
});

describe('WHISPER_MODEL_BYTES', () => {
  it('is the known size of ggml-small.en.bin at the pinned revision', () => {
    expect(WHISPER_MODEL_BYTES).toBe(487614201);
  });
});

describe('WHISPER_DOWNLOAD_STATE', () => {
  it('names the download state file', () => {
    expect(WHISPER_DOWNLOAD_STATE).toBe('download-state.json');
  });
});

describe('RECORDING_MAX_DURATION_SEC', () => {
  it('caps recordings at 30 minutes', () => {
    expect(RECORDING_MAX_DURATION_SEC).toBe(30 * 60);
  });
});

describe('RECORDING_WARN_THRESHOLD_SEC', () => {
  it('warns 5 minutes before the cap', () => {
    expect(RECORDING_WARN_THRESHOLD_SEC).toBe(25 * 60);
    expect(RECORDING_MAX_DURATION_SEC - RECORDING_WARN_THRESHOLD_SEC).toBe(5 * 60);
  });
});

describe('clampFraction', () => {
  it('returns the value unchanged when in range', () => {
    expect(clampFraction(0)).toBe(0);
    expect(clampFraction(0.5)).toBe(0.5);
    expect(clampFraction(1)).toBe(1);
  });

  it('clamps values below 0 to 0', () => {
    expect(clampFraction(-0.1)).toBe(0);
    expect(clampFraction(-1)).toBe(0);
  });

  it('clamps values above 1 to 1', () => {
    expect(clampFraction(1.1)).toBe(1);
    expect(clampFraction(2)).toBe(1);
  });
});

describe('classifyRecordingDuration', () => {
  it('returns "ok" before the warn threshold', () => {
    expect(classifyRecordingDuration(0)).toBe('ok');
    expect(classifyRecordingDuration(60)).toBe('ok');
    expect(classifyRecordingDuration(RECORDING_WARN_THRESHOLD_SEC - 1)).toBe('ok');
  });

  it('returns "warning" between warn threshold and cap', () => {
    expect(classifyRecordingDuration(RECORDING_WARN_THRESHOLD_SEC)).toBe('warning');
    expect(classifyRecordingDuration(RECORDING_MAX_DURATION_SEC - 1)).toBe('warning');
  });

  it('returns "capped" at or beyond the hard cap', () => {
    expect(classifyRecordingDuration(RECORDING_MAX_DURATION_SEC)).toBe('capped');
    expect(classifyRecordingDuration(RECORDING_MAX_DURATION_SEC + 30)).toBe('capped');
  });

  it('respects custom thresholds', () => {
    expect(classifyRecordingDuration(10, 5, 20)).toBe('warning');
    expect(classifyRecordingDuration(25, 5, 20)).toBe('capped');
    expect(classifyRecordingDuration(2, 5, 20)).toBe('ok');
  });
});

describe('secondsUntilCap', () => {
  it('returns remaining seconds until the cap', () => {
    expect(secondsUntilCap(0)).toBe(RECORDING_MAX_DURATION_SEC);
    expect(secondsUntilCap(60)).toBe(RECORDING_MAX_DURATION_SEC - 60);
  });

  it('floors at 0 past the cap', () => {
    expect(secondsUntilCap(RECORDING_MAX_DURATION_SEC)).toBe(0);
    expect(secondsUntilCap(RECORDING_MAX_DURATION_SEC + 100)).toBe(0);
  });

  it('respects a custom cap', () => {
    expect(secondsUntilCap(10, 60)).toBe(50);
    expect(secondsUntilCap(120, 60)).toBe(0);
  });
});

describe('shouldStopRecordingOnAppState', () => {
  it('stops when active recording goes to background', () => {
    expect(shouldStopRecordingOnAppState('active', 'background', true)).toBe(true);
  });

  it('stops when active recording becomes inactive', () => {
    expect(shouldStopRecordingOnAppState('active', 'inactive', true)).toBe(true);
  });

  it('does nothing when not recording', () => {
    expect(shouldStopRecordingOnAppState('active', 'background', false)).toBe(false);
    expect(shouldStopRecordingOnAppState('active', 'inactive', false)).toBe(false);
  });

  it('does nothing when staying active', () => {
    expect(shouldStopRecordingOnAppState('active', 'active', true)).toBe(false);
  });

  it('suppresses no-op repeats (same prev and next)', () => {
    expect(shouldStopRecordingOnAppState('background', 'background', true)).toBe(false);
    expect(shouldStopRecordingOnAppState('inactive', 'inactive', true)).toBe(false);
  });

  it('still stops when prev is unknown — Android cold start case', () => {
    expect(shouldStopRecordingOnAppState('unknown', 'background', true)).toBe(true);
    expect(shouldStopRecordingOnAppState('unknown', 'inactive', true)).toBe(true);
  });

  it('stops when transitioning between background and inactive', () => {
    expect(shouldStopRecordingOnAppState('inactive', 'background', true)).toBe(true);
    expect(shouldStopRecordingOnAppState('background', 'inactive', true)).toBe(true);
  });

  it('does nothing when foregrounding', () => {
    expect(shouldStopRecordingOnAppState('background', 'active', true)).toBe(false);
    expect(shouldStopRecordingOnAppState('inactive', 'active', true)).toBe(false);
  });
});

describe('normalizeRecordingError', () => {
  it('uses Error.message when available', () => {
    expect(normalizeRecordingError(new Error('boom'), 'fallback')).toBe('boom');
  });

  it('uses the string itself when given a string', () => {
    expect(normalizeRecordingError('mic busy', 'fallback')).toBe('mic busy');
  });

  it('falls back when given an empty string', () => {
    expect(normalizeRecordingError('', 'fallback')).toBe('fallback');
  });

  it('falls back when given Error without message', () => {
    const e = new Error('');
    expect(normalizeRecordingError(e, 'fallback')).toBe('fallback');
  });

  it('falls back for unknown error shapes', () => {
    expect(normalizeRecordingError({ code: 500 }, 'fallback')).toBe('fallback');
    expect(normalizeRecordingError(null, 'fallback')).toBe('fallback');
    expect(normalizeRecordingError(undefined, 'fallback')).toBe('fallback');
    expect(normalizeRecordingError(42, 'fallback')).toBe('fallback');
  });
});

describe('extractTranscription', () => {
  it('returns trimmed text from the result field', () => {
    expect(extractTranscription({ result: '  hello world  ' })).toBe('hello world');
  });

  it('returns trimmed text from the text field', () => {
    expect(extractTranscription({ text: '  hi  ' })).toBe('hi');
  });

  it('prefers result over text when both non-empty', () => {
    expect(extractTranscription({ result: 'primary', text: 'secondary' })).toBe('primary');
  });

  it('falls back to text when result is an empty string', () => {
    expect(extractTranscription({ result: '', text: 'fallback' })).toBe('fallback');
  });

  it('falls back to text when result is only whitespace', () => {
    expect(extractTranscription({ result: '   \n  ', text: 'real text' })).toBe('real text');
  });

  it('returns empty string for null or undefined input', () => {
    expect(extractTranscription(null)).toBe('');
    expect(extractTranscription(undefined)).toBe('');
  });

  it('returns empty string when neither field is present', () => {
    expect(extractTranscription({})).toBe('');
  });

  it('returns empty string when both fields are empty', () => {
    expect(extractTranscription({ result: '', text: '' })).toBe('');
    expect(extractTranscription({ result: '   ', text: '   ' })).toBe('');
  });

  it('treats whisper non-speech markers as empty (no entry from silence)', () => {
    expect(extractTranscription({ result: '[BLANK_AUDIO]' })).toBe('');
    expect(extractTranscription({ result: '[ Silence ]' })).toBe('');
    expect(extractTranscription({ result: '(music)' })).toBe('');
    expect(extractTranscription({ result: ' [BLANK_AUDIO] \n [BLANK_AUDIO] ' })).toBe('');
  });

  it('falls back past a non-speech result to a real-speech text', () => {
    expect(extractTranscription({ result: '[BLANK_AUDIO]', text: 'real words' })).toBe('real words');
  });

  it('keeps real speech and strips embedded markers', () => {
    expect(extractTranscription({ result: 'hello [BLANK_AUDIO] world' })).toBe('hello world');
  });
});

describe('stripNonSpeechMarkers', () => {
  it('removes bracketed and parenthesized annotations', () => {
    expect(stripNonSpeechMarkers('[BLANK_AUDIO]')).toBe('');
    expect(stripNonSpeechMarkers('(silence)')).toBe('');
    expect(stripNonSpeechMarkers('hi [MUSIC] there')).toBe('hi there');
  });

  it('collapses whitespace and trims', () => {
    expect(stripNonSpeechMarkers('  hello   world  ')).toBe('hello world');
  });

  it('leaves plain speech untouched', () => {
    expect(stripNonSpeechMarkers('just talking')).toBe('just talking');
  });
});
