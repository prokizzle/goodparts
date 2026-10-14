import type { LedgerConsent } from '../consentLedgerState';

const mockRegistry = { disclosures: [] as { kind: string; app: string; version: string }[] };
jest.mock('../consent-disclosures.json', () => mockRegistry);
// The text this build shows: the gate counts only a grant of it (decision 039).
jest.mock('../analyticsDisclosure', () => ({ ANALYTICS_CONSENT_VERSION: 'v1' }));

function load(): typeof import('../analyticsConsent') {
  return require('../analyticsConsent');
}

function grant(overrides: Partial<LedgerConsent> = {}): LedgerConsent {
  return {
    id: 1,
    kind: 'analytics',
    app: 'goodparts',
    version: 'v1',
    grantedAt: '2026-11-02T00:00:00Z',
    revokedAt: null,
    carried: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.resetModules();
  mockRegistry.disclosures = [{ kind: 'analytics', app: 'goodparts', version: 'v1' }];
});

describe('analyticsConsent', () => {
  it('starts at none and applies it to the sink the moment one registers', () => {
    const consent = load();
    const sink = jest.fn();
    consent.setAnalyticsConsentSink(sink);
    expect(consent.analyticsConsentState()).toBe('none');
    expect(sink).toHaveBeenCalledWith('none', { account: null, transient: false });
  });

  it('grants on the ledger’s answer for the current account, sink first, then listeners', () => {
    const consent = load();
    const order: string[] = [];
    consent.setAnalyticsConsentSink((state) => order.push(`sink:${state}`));
    consent.onAnalyticsConsentChange((state) => order.push(`listener:${state}`));

    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });

    expect(consent.analyticsConsentState()).toBe('granted');
    expect(order).toEqual(['sink:none', 'sink:granted', 'listener:granted']);
  });

  it('stays none while no analytics disclosure is registered, whatever the ledger holds', () => {
    mockRegistry.disclosures = [{ kind: 'collection', app: 'goodparts', version: 'v1' }];
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    expect(consent.analyticsConsentState()).toBe('none');
  });

  it('withdraws on a processing withdrawal, and grants again once it is gone', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: true });
    expect(consent.analyticsConsentState()).toBe('withdrawn');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    expect(consent.analyticsConsentState()).toBe('granted');
  });

  it('falls to none when the ledger cannot be read, never keeping the last answer', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    consent.applyLedgerAnalyticsConsent('user-1', null);
    expect(consent.analyticsConsentState()).toBe('none');
  });

  it('tells the sink an unreadable ledger is a transient none for the same account', () => {
    const consent = load();
    const sink = jest.fn();
    const listener = jest.fn();
    consent.setAnalyticsConsentSink(sink);
    consent.onAnalyticsConsentChange(listener);
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    sink.mockClear();

    consent.applyLedgerAnalyticsConsent('user-1', null);
    consent.applyLedgerAnalyticsConsent('user-1', null);

    expect(sink.mock.calls).toEqual([['none', { account: 'user-1', transient: true }]]);
    expect(listener.mock.calls).toEqual([['granted'], ['none']]);
  });

  it('applies a real none after a transient one, though the state is the same', () => {
    const consent = load();
    const sink = jest.fn();
    const listener = jest.fn();
    consent.setAnalyticsConsentSink(sink);
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', null);
    consent.onAnalyticsConsentChange(listener);
    sink.mockClear();

    consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false });

    expect(sink.mock.calls).toEqual([['none', { account: 'user-1', transient: false }]]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('an unreadable ledger keeps a local decline, which is never transient', () => {
    const consent = load();
    const sink = jest.fn();
    consent.setAnalyticsConsentSink(sink);
    consent.setAnalyticsConsentDeclined(true);
    consent.setAnalyticsConsentAccount('user-1');
    sink.mockClear();

    consent.applyLedgerAnalyticsConsent('user-1', null);

    expect(consent.analyticsConsentState()).toBe('declined');
    expect(sink).not.toHaveBeenCalled();
  });

  it('tells the sink which account a grant belongs to', () => {
    const consent = load();
    const sink = jest.fn();
    consent.setAnalyticsConsentSink(sink);
    consent.setAnalyticsConsentAccount('user-2');
    consent.applyLedgerAnalyticsConsent('user-2', { rows: [grant()], processingWithdrawn: false });
    expect(sink).toHaveBeenLastCalledWith('granted', { account: 'user-2', transient: false });
  });

  it('withdraws at once on a withdrawal made on this device, for the current account only', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });

    consent.noteAnalyticsProcessingWithdrawn('user-2');
    expect(consent.analyticsConsentState()).toBe('granted');

    consent.noteAnalyticsProcessingWithdrawn('user-1');
    expect(consent.analyticsConsentState()).toBe('withdrawn');
  });

  it('withdraws on a local withdrawal even before the ledger has answered', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.noteAnalyticsProcessingWithdrawn('user-1');
    expect(consent.analyticsConsentState()).toBe('withdrawn');
  });

  it('drops to none at an account change, and ignores a late answer for the account it left', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });

    consent.setAnalyticsConsentAccount('user-2');
    expect(consent.analyticsConsentState()).toBe('none');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    expect(consent.analyticsConsentState()).toBe('none');

    consent.setAnalyticsConsentAccount('user-2');
    consent.setAnalyticsConsentAccount(null);
    expect(consent.analyticsConsentState()).toBe('none');
  });

  it('declines through the setter, before or after the ledger answers, and takes it back', () => {
    const consent = load();
    consent.setAnalyticsConsentDeclined(true);
    expect(consent.analyticsConsentState()).toBe('declined');
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    expect(consent.analyticsConsentState()).toBe('declined');
    consent.setAnalyticsConsentDeclined(false);
    expect(consent.analyticsConsentState()).toBe('granted');
  });

  it('tells a listener nothing when the state does not change, or once it unsubscribes', () => {
    const consent = load();
    const listener = jest.fn();
    const stop = consent.onAnalyticsConsentChange(listener);
    consent.setAnalyticsConsentDeclined(false);
    expect(listener).not.toHaveBeenCalled();
    stop();
    consent.setAnalyticsConsentDeclined(true);
    expect(listener).not.toHaveBeenCalled();
  });

  it('commits with no sink registered, and forgets everything on the test reset', () => {
    const consent = load();
    consent.setAnalyticsConsentDeclined(true);
    expect(consent.analyticsConsentState()).toBe('declined');
    consent.resetAnalyticsConsentForTests();
    expect(consent.analyticsConsentState()).toBe('none');
  });
  // GOO-969: a revoke made on this device stops capture at once, for that account only, until
  // the ledger has recorded it.
  it('declines while a revoke is pending for the current account, and only that account', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });

    consent.setAnalyticsRevokePending('user-1', true);
    expect(consent.analyticsConsentState()).toBe('declined');

    consent.setAnalyticsConsentAccount('user-2');
    consent.applyLedgerAnalyticsConsent('user-2', { rows: [grant()], processingWithdrawn: false });
    expect(consent.analyticsConsentState()).toBe('granted');

    // Another account's clear leaves user-1's pending revoke alone.
    consent.setAnalyticsRevokePending('user-2', false);
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    expect(consent.analyticsConsentState()).toBe('declined');

    consent.setAnalyticsRevokePending('user-1', false);
    expect(consent.analyticsConsentState()).toBe('granted');
  });

  it('applies a grant receipt for the current account at once, without reading the ledger again', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false });

    consent.noteAnalyticsGrantRecorded('user-2', grant());
    expect(consent.analyticsConsentState()).toBe('none');

    consent.noteAnalyticsGrantRecorded('user-1', grant());
    expect(consent.analyticsConsentState()).toBe('granted');
  });

  it('waits for the ledger before applying a receipt it has no answer to add to', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.noteAnalyticsGrantRecorded('user-1', grant());
    expect(consent.analyticsConsentState()).toBe('none');
  });

  it('applies a recorded revoke at once, so clearing the pending revoke does not grant again', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
    consent.setAnalyticsRevokePending('user-1', true);

    consent.noteAnalyticsRevoked('user-2', '2026-11-04T00:00:00Z');
    consent.noteAnalyticsRevoked('user-1', '2026-11-04T00:00:00Z');
    consent.setAnalyticsRevokePending('user-1', false);

    expect(consent.analyticsConsentState()).toBe('withdrawn');
  });

  it('ignores a recorded revoke before the ledger has answered', () => {
    const consent = load();
    consent.setAnalyticsConsentAccount('user-1');
    consent.noteAnalyticsRevoked('user-1', '2026-11-04T00:00:00Z');
    expect(consent.analyticsConsentState()).toBe('none');
  });

  describe('the revokes a grant is ordered after (GOO-969)', () => {
    it('reads them from the last answer for the current account only', () => {
      const consent = load();
      const none = { ids: [], latestAt: null };
      expect(consent.analyticsRevokesSeen(null)).toEqual(none);
      consent.setAnalyticsConsentAccount('user-1');
      expect(consent.analyticsRevokesSeen('user-1')).toEqual(none);
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ id: 4, revokedAt: '2026-11-04T00:00:00Z' })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsRevokesSeen('user-1')).toEqual({ ids: [4], latestAt: Date.parse('2026-11-04T00:00:00Z') });
      expect(consent.analyticsRevokesSeen('user-2')).toEqual(none);
    });

    it('tells a revoke a grant\'s maker had not seen, only with an answer for that account', () => {
      const consent = load();
      expect(consent.analyticsRevokeUnseen('user-1', [])).toBe(false);
      consent.setAnalyticsConsentAccount('user-1');
      expect(consent.analyticsRevokeUnseen('user-1', [])).toBe(false);
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ id: 4, revokedAt: '2026-11-04T00:00:00Z' })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsRevokeUnseen('user-1', [])).toBe(true);
      expect(consent.analyticsRevokeUnseen('user-1', [4])).toBe(false);
      expect(consent.analyticsRevokeUnseen('user-2', [])).toBe(false);
    });
  });

  // GOO-1015: the newest server revoke instant a grant made now has seen, which the server checks
  // the grant against. Unknown (undefined) until a ledger answer carried the off marker, so a grant
  // never claims to have seen everything when the marker was not read.
  describe('the revoke instant a grant made now has seen (GOO-1015)', () => {
    it('is unknown with no answer, or an answer that did not read the off marker', () => {
      const consent = load();
      expect(consent.analyticsRevokeSeenAt(null)).toBeUndefined();
      consent.setAnalyticsConsentAccount('user-1');
      expect(consent.analyticsRevokeSeenAt('user-1')).toBeUndefined();
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ id: 4, revokedAt: '2026-11-04T00:00:00Z' })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsRevokeSeenAt('user-1')).toBeUndefined();
    });

    it('is none when the answer shows no revoke and no marker, and the newest of both otherwise', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false, revokeMarker: null });
      expect(consent.analyticsRevokeSeenAt('user-1')).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ id: 4, revokedAt: '2026-11-04T00:00:00Z' })],
        processingWithdrawn: false,
        revokeMarker: '2026-11-05T00:00:00.123456+00:00',
      });
      expect(consent.analyticsRevokeSeenAt('user-1')).toBe(Date.parse('2026-11-05T00:00:00.123Z'));
      expect(consent.analyticsRevokeSeenAt('user-2')).toBeUndefined();
    });

    it('moves past this device\'s own recorded revoke while the marker is known', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false, revokeMarker: null });
      consent.noteAnalyticsRevoked('user-1', '2026-11-06T00:00:00Z');
      expect(consent.analyticsRevokeSeenAt('user-1')).toBe(Date.parse('2026-11-06T00:00:00Z'));
      consent.noteAnalyticsProcessingWithdrawn('user-1');
      expect(consent.analyticsRevokeSeenAt('user-1')).toBeUndefined();
    });

    // Review of 274a3de3: a revoke known only by this device's clock is not a server instant. On a
    // fast clock it would claim revokes made elsewhere as seen and get a grant past them.
    it('stops claiming anything seen after an off known only by the device clock', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false, revokeMarker: null });
      consent.noteAnalyticsRevoked('user-1', '2026-11-06T00:00:00Z', { serverInstant: false });
      expect(consent.analyticsRevokeSeenAt('user-1')).toBeUndefined();
      expect(consent.analyticsConsentState()).not.toBe('granted');
    });

    it('keeps the later of the marker and an own off, and ignores an off it cannot read', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      const marker = '2026-11-05T00:00:00.000+00:00';
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false, revokeMarker: marker });
      consent.noteAnalyticsRevoked('user-1', '2026-11-01T00:00:00Z');
      expect(consent.analyticsRevokeSeenAt('user-1')).toBe(Date.parse(marker));
      consent.noteAnalyticsRevoked('user-1', 'not a time');
      expect(consent.analyticsRevokeSeenAt('user-1')).toBe(Date.parse(marker));
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false, revokeMarker: 'not a time' });
      consent.noteAnalyticsRevoked('user-1', '2026-11-07T00:00:00Z');
      expect(consent.analyticsRevokeSeenAt('user-1')).toBe(Date.parse('2026-11-07T00:00:00Z'));
    });
  });

  describe('strict re-consent to a new text (GOO-1102)', () => {
    beforeEach(() => {
      mockRegistry.disclosures = [
        { kind: 'analytics', app: 'goodparts', version: 'v0' },
        { kind: 'analytics', app: 'goodparts', version: 'v1' },
      ];
    });

    it('never counts a live grant of an earlier text, though the registry still lists it', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant({ version: 'v0' })], processingWithdrawn: false });
      expect(consent.analyticsConsentState()).toBe('none');
      expect(consent.analyticsRegrantAskDue()).toBe('user-1');
    });

    it('asks again when the live earlier grant follows an older revoked one', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ id: 1, version: 'v0', revokedAt: '2026-11-01T00:00:00Z' }), grant({ id: 2, version: 'v0' })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsConsentState()).toBe('none');
      expect(consent.analyticsRegrantAskDue()).toBe('user-1');
    });

    it('is settled by a grant of the current text, a revoke, a withdrawal or an unread ledger', () => {
      const consent = load();
      expect(consent.analyticsRegrantAskDue()).toBeNull();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ version: 'v0' }), grant({ id: 2 })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsConsentState()).toBe('granted');
      expect(consent.analyticsRegrantAskDue()).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant({ version: 'v0' })], processingWithdrawn: true });
      expect(consent.analyticsRegrantAskDue()).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', null);
      expect(consent.analyticsRegrantAskDue()).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant({ version: 'v0' })], processingWithdrawn: false });
      consent.noteAnalyticsRevoked('user-1', '2026-11-04T00:00:00Z');
      expect(consent.analyticsRegrantAskDue()).toBeNull();
    });

    it('is not due for a grant a claim carried in: that is the ask after a claim', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ version: 'v0', carried: true })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsRegrantAskDue()).toBeNull();
      expect(consent.analyticsClaimAskDue()).toBe('user-1');
    });

    it('says a decline must revoke whenever a grant may be in force', () => {
      const consent = load();
      // Before any ledger answer for the account, nothing says there is none.
      expect(consent.analyticsGrantMayExist('user-1')).toBe(true);
      consent.setAnalyticsConsentAccount('user-1');
      expect(consent.analyticsGrantMayExist('user-1')).toBe(true);
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false });
      expect(consent.analyticsGrantMayExist('user-1')).toBe(false);
      expect(consent.analyticsGrantMayExist('user-2')).toBe(true);
      for (const rows of [[grant()], [grant({ version: 'v0' })], [grant({ carried: true })]]) {
        consent.applyLedgerAnalyticsConsent('user-1', { rows, processingWithdrawn: false });
        expect(consent.analyticsGrantMayExist('user-1')).toBe(true);
      }
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ revokedAt: '2026-11-03T00:00:00Z' }), grant({ app: 'becomingone' })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsGrantMayExist('user-1')).toBe(false);
    });

    it('counts nothing when this build’s text is missing from the registry', () => {
      mockRegistry.disclosures = [{ kind: 'analytics', app: 'goodparts', version: 'v0' }];
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant()], processingWithdrawn: false });
      expect(consent.analyticsConsentState()).toBe('none');
    });
  });

  describe('the ask after a claim', () => {
    it('is due for the account whose only analytics grant was carried in by a claim', () => {
      const consent = load();
      expect(consent.analyticsClaimAskDue()).toBeNull();
      consent.setAnalyticsConsentAccount('user-1');
      expect(consent.analyticsClaimAskDue()).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false });
      expect(consent.analyticsClaimAskDue()).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant({ carried: true })], processingWithdrawn: false });
      expect(consent.analyticsConsentState()).toBe('none');
      expect(consent.analyticsClaimAskDue()).toBe('user-1');
    });

    it('is not due once the account answered for itself, or under a withdrawal, or unread', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', {
        rows: [grant({ carried: true }), grant({ id: 2 })],
        processingWithdrawn: false,
      });
      expect(consent.analyticsClaimAskDue()).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant({ carried: true })], processingWithdrawn: true });
      expect(consent.analyticsClaimAskDue()).toBeNull();
      consent.applyLedgerAnalyticsConsent('user-1', null);
      expect(consent.analyticsClaimAskDue()).toBeNull();
    });

    it('is not due once a revoke is recorded: revoke_consent retires the carried grant too', () => {
      const consent = load();
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [grant({ carried: true })], processingWithdrawn: false });
      expect(consent.analyticsClaimAskDue()).toBe('user-1');
      consent.noteAnalyticsRevoked('user-1', '2026-11-04T00:00:00Z');
      expect(consent.analyticsClaimAskDue()).toBeNull();
      expect(consent.analyticsConsentState()).toBe('none');
    });

    it('tells ledger listeners after each answer for the current account, until they unsubscribe', () => {
      const consent = load();
      const listener = jest.fn();
      const stop = consent.onAnalyticsLedgerApplied(listener);
      consent.setAnalyticsConsentAccount('user-1');
      consent.applyLedgerAnalyticsConsent('user-2', { rows: [], processingWithdrawn: false });
      expect(listener).not.toHaveBeenCalled();
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false });
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false });
      expect(listener).toHaveBeenCalledTimes(2);
      stop();
      consent.applyLedgerAnalyticsConsent('user-1', { rows: [], processingWithdrawn: false });
      expect(listener).toHaveBeenCalledTimes(2);
    });
  });
});
