import {
  initialWhisperPrepState,
  downloadedWhisperState,
  readyWhisperState,
  errorWhisperState,
} from '../whisperPrepUtils';

describe('initialWhisperPrepState', () => {
  it('returns checking phase when enabled', () => {
    expect(initialWhisperPrepState(true)).toEqual({
      phase: 'checking', progress: 0,
    });
  });

  it('returns idle phase when not enabled', () => {
    expect(initialWhisperPrepState(false)).toEqual({
      phase: 'idle', progress: 0,
    });
  });
});

describe('downloadedWhisperState', () => {
  it('returns initializing phase with full progress', () => {
    expect(downloadedWhisperState()).toEqual({
      phase: 'initializing', progress: 1,
    });
  });
});

describe('readyWhisperState', () => {
  it('returns ready phase with full progress', () => {
    expect(readyWhisperState()).toEqual({
      phase: 'ready', progress: 1,
    });
  });
});

describe('errorWhisperState', () => {
  it('returns error phase with the message', () => {
    expect(errorWhisperState('Model download failed')).toEqual({
      phase: 'error', progress: 0, error: 'Model download failed',
    });
  });
});
