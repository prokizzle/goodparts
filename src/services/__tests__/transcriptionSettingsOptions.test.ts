import {
  ALL_TRANSCRIPTION_OPTIONS,
  visibleTranscriptionOptions,
  transcriptionSettingsNote,
  effectiveDisplayedChoice,
} from '../transcriptionSettingsOptions';

const DISCLOSURE = 'Allow GoodParts to collect your recording…';

describe('visibleTranscriptionOptions', () => {
  it('offers only Cloud when on-device is not selectable (v1)', () => {
    expect(visibleTranscriptionOptions(false)).toEqual([
      expect.objectContaining({ value: 'cloud' }),
    ]);
  });

  it('offers both engines once on-device is selectable', () => {
    expect(visibleTranscriptionOptions(true)).toEqual(ALL_TRANSCRIPTION_OPTIONS);
  });
});

describe('transcriptionSettingsNote', () => {
  it('does not mention on-device transcription while it is unselectable', () => {
    const note = transcriptionSettingsNote(DISCLOSURE, false);
    expect(note).toBe(DISCLOSURE);
    expect(note).not.toMatch(/on-device/i);
  });

  it('describes on-device transcription once it is selectable', () => {
    const note = transcriptionSettingsNote(DISCLOSURE, true);
    expect(note).toContain(DISCLOSURE);
    expect(note).toMatch(/on-device/i);
  });
});

describe('effectiveDisplayedChoice', () => {
  it('always shows cloud while on-device is unselectable, even with a stored on-device choice', () => {
    expect(effectiveDisplayedChoice('onDevice', false)).toBe('cloud');
    expect(effectiveDisplayedChoice('cloud', false)).toBe('cloud');
    expect(effectiveDisplayedChoice(null, false)).toBe('cloud');
  });

  it('shows the stored choice once on-device is selectable, defaulting unchosen to cloud', () => {
    expect(effectiveDisplayedChoice('onDevice', true)).toBe('onDevice');
    expect(effectiveDisplayedChoice('cloud', true)).toBe('cloud');
    expect(effectiveDisplayedChoice(null, true)).toBe('cloud');
  });
});
