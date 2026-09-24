import {
  initialWhisperPrepState,
  downloadedWhisperState,
  readyWhisperState,
  errorWhisperState,
  whisperReleaseAction,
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

describe('whisperReleaseAction', () => {
  const GRACE = 1500;

  it('releases immediately when there is no grace window', () => {
    expect(whisperReleaseAction('active', 'background', false, 0)).toBe('release');
    expect(whisperReleaseAction('active', 'inactive', false, 0)).toBe('release');
  });

  it('arms a deferred release instead of releasing when a grace window applies', () => {
    expect(whisperReleaseAction('active', 'background', false, GRACE)).toBe('arm');
  });

  it('cancels the pending release when the app comes straight back', () => {
    expect(whisperReleaseAction('background', 'active', true, GRACE)).toBe('cancel');
  });

  it('does not re-arm while a release is already pending', () => {
    // Android can re-emit 'background' (e.g. a second dialog) before the first grace
    // window has elapsed; the first timer is the one that counts.
    expect(whisperReleaseAction('unknown', 'background', true, GRACE)).toBe('none');
  });

  it('does not fire a second immediate release while one is already pending (busy retry poll)', () => {
    // iOS fires 'active' -> 'inactive' -> 'background' as two separate events
    // on a real backgrounding; if the first left a busy-retry poll armed
    // (releaseTimer already set), the second must not orphan it with a
    // second, uncancelable timer (GOO-682 review).
    expect(whisperReleaseAction('active', 'inactive', true, 0)).toBe('none');
  });

  it('ignores a return to active when nothing is pending', () => {
    expect(whisperReleaseAction('background', 'active', false, GRACE)).toBe('none');
  });

  it('ignores no-op repeats and plain foregrounding', () => {
    expect(whisperReleaseAction('background', 'background', false, GRACE)).toBe('none');
    expect(whisperReleaseAction('active', 'active', false, 0)).toBe('none');
  });
});
