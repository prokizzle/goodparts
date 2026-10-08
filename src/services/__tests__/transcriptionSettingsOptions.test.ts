import {
  ALL_TRANSCRIPTION_OPTIONS,
  visibleTranscriptionOptions,
  transcriptionSettingsNote,
  effectiveDisplayedChoice,
} from '../transcriptionSettingsOptions';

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
  // The cloud disclosure is no longer a footnote: CloudDisclosureNotice owns it (GOO-1003).
  it('has nothing to add while on-device transcription is unselectable', () => {
    expect(transcriptionSettingsNote(false)).toBeNull();
  });

  it('describes on-device transcription once it is selectable, without the cloud disclosure', () => {
    const note = transcriptionSettingsNote(true);
    expect(note).toMatch(/on-device/i);
    expect(note).not.toMatch(/Allow GoodParts|cloud service providers/);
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
