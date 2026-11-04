import {
  SAVE_GATE_MESSAGE,
  emptyFlowMessage,
  formatApproachingLimitMessage,
  formatRecordingDuration,
  autoStopHint,
} from '../recordingFlowMessages';

// An auto-stopped take is saved in the background, so its line is a pending "saving" hint. Its
// only failure path is the save's own error (GOO-731), so there is no failure copy here (GOO-754).
describe('autoStopHint', () => {
  it('names the cap, and says the entry is saving', () => {
    const hint = autoStopHint('capped');
    expect(hint).toContain('30 minute limit');
    expect(hint).toContain('Saving your entry…');
  });

  // The copy used to say "went to the background", which blamed the user for a stop the
  // OS caused — on Android the screen timing out, or a dialog pausing the Activity, ended
  // the take (GOO-482). "Interrupted" is true on both platforms and does not blame anyone.
  it('says the app was interrupted, never that it went to the background', () => {
    const hint = autoStopHint('backgrounded');
    expect(hint).toContain('interrupted');
    expect(hint).not.toContain('background');
    expect(hint).toContain('Saving your entry…');
  });

  // GOO-500: another app taking audio focus (phone call, assistant) ends the take
  // with honest copy instead of leaving a silently-truncated WAV unexplained.
  it('says another app took the microphone, and that what was captured is saving', () => {
    const hint = autoStopHint('interrupted');
    expect(hint).toMatch(/microphone/i);
    expect(hint).toMatch(/saving/i);
  });
});

describe('formatApproachingLimitMessage', () => {
  it('rounds to the nearest minute', () => {
    expect(formatApproachingLimitMessage(310)).toContain('5 min');
    expect(formatApproachingLimitMessage(290)).toContain('5 min');
  });

  it('mentions the 30 minute cap', () => {
    expect(formatApproachingLimitMessage(300)).toContain('30 minute limit');
  });

  it('floors at 1 minute to avoid a confusing zero', () => {
    expect(formatApproachingLimitMessage(0)).toContain('1 min');
    expect(formatApproachingLimitMessage(20)).toContain('1 min');
  });
});

describe('formatRecordingDuration', () => {
  it('renders M:SS with a zero-padded seconds field', () => {
    expect(formatRecordingDuration(0)).toBe('0:00');
    expect(formatRecordingDuration(9)).toBe('0:09');
    expect(formatRecordingDuration(65)).toBe('1:05');
    expect(formatRecordingDuration(600)).toBe('10:00');
  });

  it('floors fractional seconds', () => {
    expect(formatRecordingDuration(1.9)).toBe('0:01');
  });

  it('clamps negative inputs to 0:00', () => {
    expect(formatRecordingDuration(-5)).toBe('0:00');
  });
});

describe('emptyFlowMessage', () => {
  it('returns a stable null/null message', () => {
    const msg = emptyFlowMessage();
    expect(msg.hint).toBeNull();
    expect(msg.error).toBeNull();
  });
});

// The approved free-entries card, on every platform again since goodparts-npww.
describe('SAVE_GATE_MESSAGE', () => {
  it('is the approved save-gate copy', () => {
    expect(SAVE_GATE_MESSAGE).toBe("You're out of free entries. Subscribe, then tap Retry to save this one.");
  });
});
