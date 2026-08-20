import {
  emptyFlowMessage,
  formatApproachingLimitMessage,
  formatRecordingDuration,
  messageForAutoStop,
} from '../recordingFlowMessages';

describe('messageForAutoStop', () => {
  it('returns a hint when the cap fired and transcription succeeded', () => {
    const msg = messageForAutoStop('capped', true);
    expect(msg.hint).toContain('30 minute limit');
    expect(msg.hint).toContain('Saving your entry…');
    expect(msg.error).toBeNull();
  });

  // The copy used to say "went to the background", which blamed the user for a stop the
  // OS caused — on Android the screen timing out, or a dialog pausing the Activity, ended
  // the take (GOO-482). "Interrupted" is true on both platforms and does not blame anyone.
  it('returns a hint when interrupted and transcription succeeded', () => {
    const msg = messageForAutoStop('backgrounded', true);
    expect(msg.hint).toContain('interrupted');
    expect(msg.hint).not.toContain('background');
    expect(msg.hint).toContain('Saving your entry…');
    expect(msg.error).toBeNull();
  });

  it('returns an error when the cap fired but transcription failed', () => {
    const msg = messageForAutoStop('capped', false);
    expect(msg.error).toContain('30 minute limit');
    expect(msg.error).toContain('transcription failed');
    expect(msg.hint).toBeNull();
  });

  it('returns an error when interrupted and transcription failed', () => {
    const msg = messageForAutoStop('backgrounded', false);
    expect(msg.error).toContain('interrupted');
    expect(msg.error).not.toContain('background');
    expect(msg.error).toContain('transcription failed');
    expect(msg.hint).toBeNull();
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

// GOO-500: another app taking audio focus (phone call, assistant) ends the take
// with honest copy instead of leaving a silently-truncated WAV unexplained.
describe('messageForAutoStop — interrupted (GOO-500)', () => {
  it('surfaces a saving hint when the interrupted take was captured', () => {
    const m = messageForAutoStop('interrupted', true);
    expect(m.error).toBeNull();
    expect(m.hint).toMatch(/interrupted|microphone/i);
    expect(m.hint).toMatch(/saving/i);
  });

  it('surfaces an error when the interrupted take also failed to transcribe', () => {
    const m = messageForAutoStop('interrupted', false);
    expect(m.hint).toBeNull();
    expect(m.error).toMatch(/interrupted|microphone/i);
  });
});
