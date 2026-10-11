import {
  MIC_DENIED_ANNOUNCEMENT,
  afterFailedSave,
  afterRecordTap,
  recordStatusAnnouncement,
} from '../recordStatusAnnouncement';
import { RECORDING_PAUSED_MESSAGE } from '../../../services/recordingFlowMessages';
import { MIC_DENIED_ERROR } from '../../../services/recordingFlowMessages';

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
  const SAY_NOTHING = { say: null, keepListening: false };
  const SAVE_FAILED = 'Could not save your recording. Try again.';
  const START_FAILED = 'Could not start recording. Please try again.';

  it('speaks the status the voice model raises in the render after its refusal, and stops listening', () => {
    expect(afterRecordTap('model', { ...IDLE, status: 'Voice model is preparing' })).toEqual({
      say: 'Voice model is preparing',
      keepListening: false,
    });
  });

  // GOO-1019: a tap the recording kill switch refuses is answered by the paused message the
  // provider raises in the same render, like the voice model's refusal.
  it('speaks the paused message raised for a tap the recording kill switch refuses, and stops listening', () => {
    expect(afterRecordTap('paused', { ...IDLE, status: RECORDING_PAUSED_MESSAGE })).toEqual({
      say: RECORDING_PAUSED_MESSAGE,
      keepListening: false,
    });
  });

  // PR #554 (Copilot): the paywall raises no status of its own, so a status in the render after
  // its refusal is one an earlier take left, not this tap's. Consent never refuses a tap (GOO-918).
  it.each(['paywall'] as const)('says nothing for a tap the %s refuses, whatever status is showing', (reason) => {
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

  // GOO-732: an older take can end while the start is in flight (a failed save's error, an
  // auto-stop's hint). That status is not the start's answer, so the start's own failure, after it,
  // must still be heard.
  it('speaks a status seen while a dispatched start is in flight, and keeps listening for the start', () => {
    expect(afterRecordTap('dispatched', { ...IDLE, takeInFlight: true, status: SAVE_FAILED })).toEqual({
      say: SAVE_FAILED,
      keepListening: true,
    });
  });

  it('never says the same words twice for one tap, and says different words', () => {
    const inFlight = { ...IDLE, takeInFlight: true, status: SAVE_FAILED };
    expect(afterRecordTap('dispatched', inFlight, SAVE_FAILED)).toEqual({ say: null, keepListening: true });
    expect(afterRecordTap('dispatched', { ...IDLE, status: SAVE_FAILED }, SAVE_FAILED)).toEqual({
      say: null,
      keepListening: false,
    });
    expect(afterRecordTap('dispatched', { ...IDLE, status: START_FAILED }, SAVE_FAILED)).toEqual({
      say: START_FAILED,
      keepListening: false,
    });
    expect(afterRecordTap('model', { ...IDLE, status: 'Voice model is preparing' }, 'Voice model is preparing')).toEqual(
      SAY_NOTHING,
    );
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

describe('afterFailedSave', () => {
  const SAVE_FAILED = 'Could not save your recording. Try again.';
  const FAILED = { error: SAVE_FAILED, takeInFlight: false, shownInLiveRegion: false, appActive: true };
  const LET_GO = { say: null, waitForForeground: false };

  it('speaks the error a failed save left, with the app in front', () => {
    expect(afterFailedSave(FAILED)).toEqual({ say: SAVE_FAILED, waitForForeground: false });
  });

  // The newer tap hears whatever this render shows (afterRecordTap), so speaking here as well
  // would say it twice. Letting go wins over waiting, too: that tap is listening now.
  it('lets it go while a take is in flight', () => {
    expect(afterFailedSave({ ...FAILED, takeInFlight: true })).toEqual(LET_GO);
    expect(afterFailedSave({ ...FAILED, takeInFlight: true, error: null })).toEqual(LET_GO);
    expect(afterFailedSave({ ...FAILED, takeInFlight: true, appActive: false })).toEqual(LET_GO);
  });

  it('says nothing when no error is showing (a superseded take, or one a new attempt cleared)', () => {
    expect(afterFailedSave({ ...FAILED, error: null })).toEqual(LET_GO);
    expect(afterFailedSave({ ...FAILED, error: '' })).toEqual(LET_GO);
  });

  it('leaves it to a live region that already reads it', () => {
    expect(afterFailedSave({ ...FAILED, shownInLiveRegion: true })).toEqual(LET_GO);
  });

  it('waits for the app to come back instead of speaking from the background', () => {
    expect(afterFailedSave({ ...FAILED, appActive: false })).toEqual({ say: null, waitForForeground: true });
  });
});
