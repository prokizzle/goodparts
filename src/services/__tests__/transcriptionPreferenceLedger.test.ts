/**
 * The grant record as the server consent ledger's outbox (GOO-893): the surface a grant was given
 * on, whether the ledger acknowledged it, and the pure moves the outbox and the restore make.
 */
import {
  CLOUD_CONSENT_VERSION,
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  MAX_CLOUD_CONSENTS,
  grantConsent,
  parseTranscriptionPreference,
  restoreGrant,
  serializeTranscriptionPreference,
  type CloudConsentGrant,
  type TranscriptionPreference,
} from '../transcriptionPreferenceState';
import {
  dropGrant,
  grantConsentForDisclosure,
  markGrantRecorded,
  restoreGrantForDisclosure,
  unrecordedGrantFor,
} from '../cloudConsentState';

const V = CLOUD_CONSENT_VERSION;

describe('cloud consent state operations', () => {
  it('applies the supplied disclosure version when creating and restoring grants', () => {
    const created = grantConsentForDisclosure(DEFAULT_TRANSCRIPTION_PREFERENCE, 'u1', 2, 'v2');
    expect(created.cloudConsents.u1).toEqual({ at: 2, version: 'v2' });
    expect(restoreGrantForDisclosure(DEFAULT_TRANSCRIPTION_PREFERENCE, 'u1', 3, 'v3').cloudConsents.u1).toEqual({
      at: 3,
      version: 'v3',
      recorded: true,
    });
  });
});

function pref(cloudConsents: Record<string, CloudConsentGrant>, extra: Partial<TranscriptionPreference> = {}) {
  return { ...DEFAULT_TRANSCRIPTION_PREFERENCE, cloudConsents, ...extra };
}

describe('the stored grant carries its channel and acknowledgement', () => {
  it('reads a known channel and a true acknowledgement, and nothing else', () => {
    const parsed = parseTranscriptionPreference({
      cloudConsents: {
        a: { at: 1, version: V, channel: 'app_onboarding', recorded: true },
        b: { at: 2, version: V, channel: 'carrier_pigeon', recorded: 'yes' },
      },
      unboundCloudConsent: { at: 3, version: V, channel: 'app_settings' },
    });
    expect(parsed.cloudConsents).toEqual({
      a: { at: 1, version: V, channel: 'app_onboarding', recorded: true },
      b: { at: 2, version: V },
    });
    expect(parsed.unboundCloudConsent).toEqual({ at: 3, version: V, channel: 'app_settings' });
  });

  it('round-trips both through storage, including an unbound grant\'s channel', () => {
    const value = pref(
      { a: { at: 1, version: V, channel: 'app_record_prompt', recorded: true } },
      { unboundCloudConsent: { at: 2, version: V, channel: 'app_onboarding' } },
    );
    expect(parseTranscriptionPreference(JSON.parse(serializeTranscriptionPreference(value)))).toEqual(value);
  });

  it('grantConsent stamps the surface, unacknowledged', () => {
    expect(grantConsent(DEFAULT_TRANSCRIPTION_PREFERENCE, 'u1', 5, 'app_queued_prompt').cloudConsents).toEqual({
      u1: { at: 5, version: V, channel: 'app_queued_prompt' },
    });
  });

  it('evicts acknowledged grants before any the ledger has not seen', () => {
    // One unacknowledged grant, older than every acknowledged one, among one more than the cap.
    const consents: Record<string, CloudConsentGrant> = { old: { at: 1, version: V } };
    for (let i = 0; i < MAX_CLOUD_CONSENTS; i += 1) consents[`r${i}`] = { at: 100 + i, version: V, recorded: true };
    const next = grantConsent(pref(consents), 'new', 1000, 'app_settings');
    const kept = Object.keys(next.cloudConsents);
    expect(kept).toHaveLength(MAX_CLOUD_CONSENTS);
    expect(kept).toEqual(expect.arrayContaining(['old', 'new']));
    expect(kept).not.toContain('r0');
    expect(kept).not.toContain('r1');
  });
});

describe('unrecordedGrantFor', () => {
  it('is the account\'s grant until the ledger acknowledges it', () => {
    const value = pref({ a: { at: 1, version: V }, b: { at: 2, version: V, recorded: true } });
    expect(unrecordedGrantFor(value, 'a')).toEqual({ at: 1, version: V });
    expect(unrecordedGrantFor(value, 'b')).toBeNull();
    expect(unrecordedGrantFor(value, 'c')).toBeNull();
    expect(unrecordedGrantFor(value, null)).toBeNull();
  });
});

describe('markGrantRecorded', () => {
  const value = pref({ a: { at: 1, version: V, channel: 'app_settings' } });

  it('acknowledges the grant the answer was about', () => {
    expect(markGrantRecorded(value, 'a', 1).cloudConsents.a).toEqual({
      at: 1, version: V, channel: 'app_settings', recorded: true,
    });
  });

  it('leaves a newer grant, an acknowledged one and a missing one alone', () => {
    expect(markGrantRecorded(value, 'a', 2)).toBe(value);
    const recorded = markGrantRecorded(value, 'a', 1);
    expect(markGrantRecorded(recorded, 'a', 1)).toBe(recorded);
    expect(markGrantRecorded(value, 'b', 1)).toBe(value);
  });
});

describe('dropGrant', () => {
  const value = pref({ a: { at: 1, version: V }, b: { at: 2, version: V } });

  it('removes the account\'s grant, and only that one', () => {
    expect(dropGrant(value, 'a').cloudConsents).toEqual({ b: { at: 2, version: V } });
    expect(dropGrant(value, 'a', 1).cloudConsents).toEqual({ b: { at: 2, version: V } });
  });

  it('keeps a grant given since, and returns the same record when nothing goes', () => {
    expect(dropGrant(value, 'a', 9)).toBe(value);
    expect(dropGrant(value, 'z')).toBe(value);
  });
});

describe('restoreGrant', () => {
  it('restores an acknowledged current grant at the server\'s time', () => {
    expect(restoreGrant(DEFAULT_TRANSCRIPTION_PREFERENCE, 'a', 7).cloudConsents).toEqual({
      a: { at: 7, version: V, recorded: true },
    });
  });

  it('keeps the surface the device recorded, and the same record when nothing changes', () => {
    const value = pref({ a: { at: 1, version: V, channel: 'app_onboarding' } });
    const restored = restoreGrant(value, 'a', 7);
    expect(restored.cloudConsents.a).toEqual({ at: 7, version: V, channel: 'app_onboarding', recorded: true });
    expect(restoreGrant(restored, 'a', 7)).toBe(restored);
  });

  it('acknowledges a device grant the ledger holds at the same time', () => {
    expect(restoreGrant(pref({ a: { at: 7, version: V } }), 'a', 7).cloudConsents.a).toEqual({
      at: 7, version: V, recorded: true,
    });
  });
});
