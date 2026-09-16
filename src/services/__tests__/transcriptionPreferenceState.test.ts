import {
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  parseTranscriptionPreference,
  setChoice,
  grantConsent,
  resolveEffectiveEngine,
  shouldPromptCloudConsent,
} from '../transcriptionPreferenceState';

describe('DEFAULT_TRANSCRIPTION_PREFERENCE', () => {
  it('starts unchosen with no consent', () => {
    expect(DEFAULT_TRANSCRIPTION_PREFERENCE).toEqual({ choice: null, cloudConsentGrantedAt: null });
  });
});

describe('parseTranscriptionPreference', () => {
  it('reads a valid stored object', () => {
    expect(parseTranscriptionPreference({ choice: 'cloud', cloudConsentGrantedAt: 123 })).toEqual({
      choice: 'cloud',
      cloudConsentGrantedAt: 123,
    });
  });
  it('falls back to defaults for corrupt/partial/wrong-typed input', () => {
    expect(parseTranscriptionPreference(null)).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference('nope')).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference({ choice: 'bogus' })).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference({ choice: 'cloud', cloudConsentGrantedAt: 'x' })).toEqual({
      choice: 'cloud',
      cloudConsentGrantedAt: null,
    });
  });
});

describe('setChoice / grantConsent are immutable', () => {
  it('setChoice returns a new object with the choice set', () => {
    const p = DEFAULT_TRANSCRIPTION_PREFERENCE;
    const next = setChoice(p, 'onDevice');
    expect(next).toEqual({ choice: 'onDevice', cloudConsentGrantedAt: null });
    expect(p).toEqual({ choice: null, cloudConsentGrantedAt: null });
  });
  it('grantConsent stamps the timestamp without mutating', () => {
    const p = setChoice(DEFAULT_TRANSCRIPTION_PREFERENCE, 'cloud');
    const next = grantConsent(p, 999);
    expect(next.cloudConsentGrantedAt).toBe(999);
    expect(p.cloudConsentGrantedAt).toBeNull();
  });
});

describe('resolveEffectiveEngine', () => {
  it('is always whisper when cloud is disabled (flags off) — zero behavior change', () => {
    expect(resolveEffectiveEngine({ choice: 'cloud', cloudEnabled: false })).toBe('whisperOnDevice');
    expect(resolveEffectiveEngine({ choice: null, cloudEnabled: false })).toBe('whisperOnDevice');
  });
  it('honors an explicit on-device choice even when cloud is enabled', () => {
    expect(resolveEffectiveEngine({ choice: 'onDevice', cloudEnabled: true })).toBe('whisperOnDevice');
  });
  it('defaults to cloud when enabled with cloud/no choice', () => {
    expect(resolveEffectiveEngine({ choice: 'cloud', cloudEnabled: true })).toBe('cloudAssemblyAI');
    expect(resolveEffectiveEngine({ choice: null, cloudEnabled: true })).toBe('cloudAssemblyAI');
  });

  // v1 (GOO-574). The gate makes a stored on-device choice INERT rather than erasing it, so
  // these two cases are the whole contract: false ignores the choice, true honours it again.
  // That is what makes ON_DEVICE_TRANSCRIPTION_SELECTABLE a one-line reversal rather than a
  // migration.
  it('ignores an on-device choice when on-device is not selectable', () => {
    expect(
      resolveEffectiveEngine({ choice: 'onDevice', cloudEnabled: true, onDeviceSelectable: false }),
    ).toBe('cloudAssemblyAI');
  });

  it('honors the same stored choice again once on-device is selectable', () => {
    expect(
      resolveEffectiveEngine({ choice: 'onDevice', cloudEnabled: true, onDeviceSelectable: true }),
    ).toBe('whisperOnDevice');
  });

  // The gate narrows the choice; it never widens the flag. With cloud off there is no second
  // engine to route to, so whisper remains the answer either way.
  it('still resolves to whisper with cloud disabled, whatever the gate says', () => {
    expect(
      resolveEffectiveEngine({ choice: 'onDevice', cloudEnabled: false, onDeviceSelectable: false }),
    ).toBe('whisperOnDevice');
    expect(
      resolveEffectiveEngine({ choice: null, cloudEnabled: false, onDeviceSelectable: false }),
    ).toBe('whisperOnDevice');
  });
});

describe('shouldPromptCloudConsent', () => {
  it('prompts only for cloud without prior consent', () => {
    expect(shouldPromptCloudConsent({ engine: 'cloudAssemblyAI', consentGrantedAt: null })).toBe(true);
    expect(shouldPromptCloudConsent({ engine: 'cloudAssemblyAI', consentGrantedAt: 5 })).toBe(false);
    expect(shouldPromptCloudConsent({ engine: 'whisperOnDevice', consentGrantedAt: null })).toBe(false);
  });
});
