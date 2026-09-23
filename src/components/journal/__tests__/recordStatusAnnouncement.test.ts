import {
  MIC_DENIED_ANNOUNCEMENT,
  MIC_DENIED_ERROR,
  afterRecordTap,
  recordStatusAnnouncement,
} from '../recordStatusAnnouncement';

describe('recordStatusAnnouncement', () => {
  it('speaks what RecordHeroFooter shows: the error first, else the hint', () => {
    expect(recordStatusAnnouncement('Could not start recording', 'Voice model is preparing')).toBe('Could not start recording');
    expect(recordStatusAnnouncement(null, 'Voice model is preparing')).toBe('Voice model is preparing');
    expect(recordStatusAnnouncement(undefined, undefined)).toBeNull();
    expect(recordStatusAnnouncement('', '')).toBeNull();
  });

  // The footer shows the grant row for this error, not its text.
  it('speaks the grant row’s point for a denied microphone, not the raw error', () => {
    expect(recordStatusAnnouncement(MIC_DENIED_ERROR, null)).toBe(MIC_DENIED_ANNOUNCEMENT);
    expect(MIC_DENIED_ERROR).toBe('Microphone permission denied');
  });
});

describe('afterRecordTap', () => {
  it('speaks the status a refused start leaves in the render after the tap, and stops listening', () => {
    expect(afterRecordTap('refused', 'Voice model is preparing', false)).toEqual({ say: 'Voice model is preparing', keepListening: false });
  });

  // A refusal that opened the paywall or the consent sheet has that as its feedback.
  it('says nothing for a refused start with no status, and stops listening', () => {
    expect(afterRecordTap('refused', null, false)).toEqual({ say: null, keepListening: false });
  });

  it('keeps listening after a dispatched start until it records or fails', () => {
    expect(afterRecordTap('dispatched', null, false)).toEqual({ say: null, keepListening: true });
    expect(afterRecordTap('dispatched', 'Could not start recording', false)).toEqual({
      say: 'Could not start recording',
      keepListening: false,
    });
  });

  // RecordingSheet is a started take's feedback, and a later hint (the time limit) is not a
  // blocked start.
  it('stops listening without a word once the take is recording', () => {
    expect(afterRecordTap('dispatched', null, true)).toEqual({ say: null, keepListening: false });
    expect(afterRecordTap('dispatched', 'Heads up: about 1 min until the 30 minute limit.', true)).toEqual({
      say: null,
      keepListening: false,
    });
  });
});
