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
    expect(msg.hint).toContain('your entry was saved');
    expect(msg.error).toBeNull();
  });

  it('returns a hint when backgrounded and transcription succeeded', () => {
    const msg = messageForAutoStop('backgrounded', true);
    expect(msg.hint).toContain('background');
    expect(msg.hint).toContain('your entry was saved');
    expect(msg.error).toBeNull();
  });

  it('returns an error when the cap fired but transcription failed', () => {
    const msg = messageForAutoStop('capped', false);
    expect(msg.error).toContain('30 minute limit');
    expect(msg.error).toContain('transcription failed');
    expect(msg.hint).toBeNull();
  });

  it('returns an error when backgrounded and transcription failed', () => {
    const msg = messageForAutoStop('backgrounded', false);
    expect(msg.error).toContain('background');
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
