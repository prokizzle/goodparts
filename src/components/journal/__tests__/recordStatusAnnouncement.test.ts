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
  const IDLE = { status: null, recording: false, takeInFlight: false };

  it('speaks the status the voice model raises in the render after its refusal, and stops listening', () => {
    expect(afterRecordTap('model', { ...IDLE, status: 'Voice model is preparing' })).toEqual({
      say: 'Voice model is preparing',
      keepListening: false,
    });
  });

  // PR #554 (Copilot): the paywall and the consent sheet raise no status of their own, so a status
  // in the render after such a refusal is one an earlier take left, not this tap's.
  it.each(['paywall', 'consent'] as const)('says nothing for a tap the %s refuses, whatever status is showing', (reason) => {
    expect(afterRecordTap(reason, IDLE)).toEqual({ say: null, keepListening: false });
    expect(afterRecordTap(reason, { ...IDLE, status: 'Could not save your recording. Try again.' })).toEqual({
      say: null,
      keepListening: false,
    });
  });

  it('keeps listening after a dispatched start while it is in flight, and speaks the error it fails with', () => {
    expect(afterRecordTap('dispatched', { ...IDLE, takeInFlight: true })).toEqual({ say: null, keepListening: true });
    expect(afterRecordTap('dispatched', { ...IDLE, status: 'Could not start recording' })).toEqual({
      say: 'Could not start recording',
      keepListening: false,
    });
  });

  // A start cancelled while the mic opens settles with no status, and a status raised after that
  // does not answer the tap.
  it('stops listening once a dispatched start settles with nothing to say', () => {
    expect(afterRecordTap('dispatched', IDLE)).toEqual({ say: null, keepListening: false });
  });

  // RecordingSheet is a started take's feedback, and a later hint (the time limit) is not a
  // blocked start.
  it('stops listening without a word once the take is recording', () => {
    const live = { ...IDLE, recording: true, takeInFlight: true };
    expect(afterRecordTap('dispatched', live)).toEqual({ say: null, keepListening: false });
    expect(afterRecordTap('dispatched', { ...live, status: 'Heads up: about 1 min until the 30 minute limit.' })).toEqual({
      say: null,
      keepListening: false,
    });
  });
});
