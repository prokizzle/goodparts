import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  clampFraction,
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
});

describe('WHISPER_MODEL_BYTES', () => {
  it('is the known size of ggml-small.en.bin', () => {
    expect(WHISPER_MODEL_BYTES).toBe(487601967);
  });
});

describe('WHISPER_DOWNLOAD_STATE', () => {
  it('names the download state file', () => {
    expect(WHISPER_DOWNLOAD_STATE).toBe('download-state.json');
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
