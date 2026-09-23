import {
  CLOUD_CONSENT_VERSION,
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  MAX_CLOUD_CONSENTS,
  parseTranscriptionPreference,
  serializeTranscriptionPreference,
  setChoice,
  grantConsent,
  bindUnboundConsent,
  cloudConsentGrantedAtFor,
  takeHasCloudConsent,
  resolveEffectiveEngine,
  shouldPromptCloudConsent,
  type TranscriptionPreference,
} from '../transcriptionPreferenceState';

const current = (at: number) => ({ at, version: CLOUD_CONSENT_VERSION });

function withGrants(
  cloudConsents: TranscriptionPreference['cloudConsents'],
  unboundCloudConsent: TranscriptionPreference['unboundCloudConsent'] = null,
): TranscriptionPreference {
  return { choice: null, cloudConsents, unboundCloudConsent };
}

describe('DEFAULT_TRANSCRIPTION_PREFERENCE', () => {
  it('starts unchosen with no consent for any account', () => {
    expect(DEFAULT_TRANSCRIPTION_PREFERENCE).toEqual({ choice: null, cloudConsents: {}, unboundCloudConsent: null });
  });
});

describe('parseTranscriptionPreference', () => {
  it("reads the choice and each account's current grant", () => {
    expect(
      parseTranscriptionPreference({ choice: 'cloud', cloudConsents: { a: current(5), b: current(6) } }),
    ).toEqual({ choice: 'cloud', cloudConsents: { a: current(5), b: current(6) }, unboundCloudConsent: null });
  });

  it('falls back to defaults for corrupt/partial/wrong-typed input', () => {
    expect(parseTranscriptionPreference(null)).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference('nope')).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference({ choice: 'bogus' })).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference({ choice: 'cloud', cloudConsents: 'x' })).toEqual({
      ...DEFAULT_TRANSCRIPTION_PREFERENCE,
      choice: 'cloud',
    });
    expect(parseTranscriptionPreference({ cloudConsents: [current(5)] })).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
  });

  it('drops a grant for an older disclosure, an invalid timestamp or an empty uid', () => {
    const grants = {
      old: { at: 5, version: 'old' },
      unversioned: { at: 5 },
      nan: { at: NaN, version: CLOUD_CONSENT_VERSION },
      inf: { at: Infinity, version: CLOUD_CONSENT_VERSION },
      negative: { at: -1, version: CLOUD_CONSENT_VERSION },
      zero: { at: 0, version: CLOUD_CONSENT_VERSION },
      text: { at: '5', version: CLOUD_CONSENT_VERSION },
      nothing: null,
      '': current(5),
      kept: current(7),
    };
    expect(parseTranscriptionPreference({ cloudConsents: grants }).cloudConsents).toEqual({ kept: current(7) });
  });

  // Migration: the build before per-account consent kept one device-wide grant at the top level.
  it('keeps a current device-wide grant unbound, for the first account signed in to claim', () => {
    expect(
      parseTranscriptionPreference({ choice: 'cloud', cloudConsentGrantedAt: 42, cloudConsentVersion: CLOUD_CONSENT_VERSION }),
    ).toEqual({ choice: 'cloud', cloudConsents: {}, unboundCloudConsent: current(42) });
  });

  it('prefers a valid nested grant, but falls back to the legacy stamp when that record is stale', () => {
    expect(
      parseTranscriptionPreference({
        unboundCloudConsent: current(9),
        cloudConsentGrantedAt: 42,
        cloudConsentVersion: CLOUD_CONSENT_VERSION,
      }).unboundCloudConsent,
    ).toEqual(current(9));
    expect(
      parseTranscriptionPreference({
        unboundCloudConsent: { at: 9, version: 'old' },
        cloudConsentGrantedAt: 42,
        cloudConsentVersion: CLOUD_CONSENT_VERSION,
      }).unboundCloudConsent,
    ).toEqual(current(42));
  });

  it('drops an outdated or invalid device-wide grant: it is simply outdated', () => {
    for (const cloudConsentGrantedAt of [123, NaN, Infinity, -1, 0]) {
      expect(parseTranscriptionPreference({ cloudConsentGrantedAt }).unboundCloudConsent).toBeNull();
    }
    for (const cloudConsentGrantedAt of [NaN, Infinity, -1, 0]) {
      expect(
        parseTranscriptionPreference({ cloudConsentGrantedAt, cloudConsentVersion: CLOUD_CONSENT_VERSION }).unboundCloudConsent,
      ).toBeNull();
    }
    expect(parseTranscriptionPreference({ cloudConsentGrantedAt: 123, cloudConsentVersion: 'old' }).unboundCloudConsent).toBeNull();
  });

  it('round-trips through serializeTranscriptionPreference', () => {
    const pref: TranscriptionPreference = { choice: 'cloud', cloudConsents: { a: current(5) }, unboundCloudConsent: current(9) };
    expect(parseTranscriptionPreference(JSON.parse(serializeTranscriptionPreference(pref)))).toEqual(pref);
    expect(parseTranscriptionPreference(JSON.parse(serializeTranscriptionPreference(DEFAULT_TRANSCRIPTION_PREFERENCE)))).toEqual(
      DEFAULT_TRANSCRIPTION_PREFERENCE,
    );
  });

  // GOO-654 follow-up: an unbound grant must NEVER be written as the legacy top-level
  // `cloudConsentGrantedAt` stamp. The build before per-account consent reads that stamp as one
  // device-wide grant covering whoever is signed in, with no notion of per-account consent — so
  // writing it back would let an OTA rollback silently grant cloud consent to a DIFFERENT account
  // than the one this build meant to cover, without that account ever seeing the disclosure. A
  // rollback must re-prompt every account instead: the unbound grant goes under its own key,
  // invisible to that older build, so it finds no device-wide grant there.
  it('never writes the legacy device-wide stamp, for an unbound grant or any other', () => {
    const withUnbound = JSON.parse(serializeTranscriptionPreference(withGrants({}, current(9))));
    expect(withUnbound).toEqual({
      choice: null,
      cloudConsents: {},
      unboundCloudConsent: current(9),
    });
    expect(withUnbound).not.toHaveProperty('cloudConsentGrantedAt');
    expect(withUnbound).not.toHaveProperty('cloudConsentVersion');

    const boundOnly = JSON.parse(serializeTranscriptionPreference(withGrants({ a: current(5) })));
    expect(boundOnly).toEqual({
      choice: null,
      cloudConsents: { a: current(5) },
    });
    expect(boundOnly).not.toHaveProperty('cloudConsentGrantedAt');
    expect(boundOnly).not.toHaveProperty('cloudConsentVersion');
  });

  // This build still READS the legacy stamp (migration from a genuinely older install), even
  // though it never writes it — read and write are not the same contract.
  it('still reads a legacy device-wide stamp it did not itself write', () => {
    expect(
      parseTranscriptionPreference({ choice: 'cloud', cloudConsentGrantedAt: 42, cloudConsentVersion: CLOUD_CONSENT_VERSION }),
    ).toEqual({ choice: 'cloud', cloudConsents: {}, unboundCloudConsent: current(42) });
  });
});

describe('setChoice / grantConsent are immutable', () => {
  it('setChoice returns a new object with the choice set', () => {
    const p = DEFAULT_TRANSCRIPTION_PREFERENCE;
    const next = setChoice(p, 'onDevice');
    expect(next).toEqual({ ...DEFAULT_TRANSCRIPTION_PREFERENCE, choice: 'onDevice' });
    expect(p).toEqual({ choice: null, cloudConsents: {}, unboundCloudConsent: null });
  });

  it('grantConsent stamps the current disclosure for that account only, without mutating', () => {
    const p = setChoice(withGrants({ other: current(1) }), 'cloud');
    const next = grantConsent(p, 'a', 999);
    expect(next).toEqual({ choice: 'cloud', cloudConsents: { other: current(1), a: current(999) }, unboundCloudConsent: null });
    expect(p.cloudConsents).toEqual({ other: current(1) });
  });

  it('grantConsent with no session records an unbound grant', () => {
    expect(grantConsent(DEFAULT_TRANSCRIPTION_PREFERENCE, null, 7)).toEqual(withGrants({}, current(7)));
    expect(grantConsent(DEFAULT_TRANSCRIPTION_PREFERENCE, '', 7)).toEqual(withGrants({}, current(7)));
  });

  it(`keeps the newest ${MAX_CLOUD_CONSENTS} accounts' grants`, () => {
    let pref = DEFAULT_TRANSCRIPTION_PREFERENCE;
    for (let i = 1; i <= MAX_CLOUD_CONSENTS + 2; i += 1) pref = grantConsent(pref, `u${i}`, i);
    expect(Object.keys(pref.cloudConsents)).toHaveLength(MAX_CLOUD_CONSENTS);
    expect(pref.cloudConsents.u1).toBeUndefined();
    expect(pref.cloudConsents.u2).toBeUndefined();
    expect(pref.cloudConsents[`u${MAX_CLOUD_CONSENTS + 2}`]).toEqual(current(MAX_CLOUD_CONSENTS + 2));
  });
});

describe('bindUnboundConsent', () => {
  it('gives an unbound grant to the account and clears it', () => {
    expect(bindUnboundConsent(withGrants({ other: current(1) }, current(9)), 'a')).toEqual(
      withGrants({ other: current(1), a: current(9) }),
    );
  });

  it("keeps the account's own grant when it already has one", () => {
    expect(bindUnboundConsent(withGrants({ a: current(3) }, current(9)), 'a')).toEqual(withGrants({ a: current(3) }));
  });

  it('returns the same preference when there is nothing to bind, or no account to bind it to', () => {
    const none = withGrants({ a: current(3) });
    expect(bindUnboundConsent(none, 'a')).toBe(none);
    const unbound = withGrants({}, current(9));
    expect(bindUnboundConsent(unbound, '')).toBe(unbound);
  });
});

describe('cloudConsentGrantedAtFor', () => {
  it("is the account's own current grant, or null", () => {
    const pref = withGrants({ a: current(5) }, current(9));
    expect(cloudConsentGrantedAtFor(pref, 'a')).toBe(5);
    // Another account on the same device must consent itself; an unbound grant is nobody's yet.
    expect(cloudConsentGrantedAtFor(pref, 'b')).toBeNull();
    expect(cloudConsentGrantedAtFor(pref, null)).toBeNull();
    // Not fooled by names on Object.prototype.
    expect(cloudConsentGrantedAtFor(pref, 'constructor')).toBeNull();
  });
});

describe('takeHasCloudConsent', () => {
  const pref = withGrants({ owner: current(5), anon: current(6) });

  it('follows the owner stamped on the take, not any other account', () => {
    expect(takeHasCloudConsent(pref, { uid: 'owner' })).toBe(true);
    expect(takeHasCloudConsent(pref, { uid: 'someone-else' })).toBe(false);
    expect(takeHasCloudConsent(pref, { uid: null })).toBe(false);
    expect(takeHasCloudConsent(pref, {})).toBe(false);
  });

  // GOO-526 re-owns an anonymous account's takes to the account it merged into. The consent the
  // anonymous account gave covers the takes it recorded, and only those.
  it('accepts the grant of the account a re-owned take was merged from', () => {
    expect(takeHasCloudConsent(pref, { uid: 'dest-without-grant', mergedFrom: 'anon' })).toBe(true);
    expect(takeHasCloudConsent(pref, { uid: 'dest-without-grant', mergedFrom: 'anon-without-grant' })).toBe(false);
    expect(takeHasCloudConsent(pref, { uid: 'dest-without-grant' })).toBe(false);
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
