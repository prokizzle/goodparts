import {
  analyticsRevokesIn,
  deriveAnalyticsConsent,
  hasCarriedAnalyticsGrant,
  gatedAnalyticsVersions,
  hasOutdatedAnalyticsGrant,
  hasUnseenAnalyticsRevoke,
  registeredAnalyticsVersions,
  withAnalyticsReceipt,
  withAnalyticsRevoked,
} from '../analyticsConsentState';
import type { LedgerConsent } from '../consentLedgerState';
import { ANALYTICS_CONSENT_VERSION } from '../analyticsDisclosure';
import registry from '../consent-disclosures.json';

function row(overrides: Partial<LedgerConsent> = {}): LedgerConsent {
  return {
    id: 1,
    kind: 'analytics',
    app: 'goodparts',
    version: '2026-11-01',
    grantedAt: '2026-11-02T00:00:00Z',
    revokedAt: null,
    carried: false,
    ...overrides,
  };
}

const base = { rows: [] as LedgerConsent[], registeredVersions: ['2026-11-01'], processingWithdrawn: false, locallyDeclined: false };

describe('deriveAnalyticsConsent', () => {
  it('is none with nothing recorded', () => {
    expect(deriveAnalyticsConsent(base)).toBe('none');
  });

  it('is granted for the account’s own live row for a registered version', () => {
    expect(deriveAnalyticsConsent({ ...base, rows: [row()] })).toBe('granted');
  });

  it('is declined when the person said no on this device, even over a grant', () => {
    expect(deriveAnalyticsConsent({ ...base, locallyDeclined: true })).toBe('declined');
    expect(deriveAnalyticsConsent({ ...base, rows: [row()], locallyDeclined: true })).toBe('declined');
  });

  it('is withdrawn when the analytics row was revoked and nothing live replaced it', () => {
    expect(deriveAnalyticsConsent({ ...base, rows: [row({ revokedAt: '2026-11-03T00:00:00Z' })] })).toBe('withdrawn');
  });

  it('is withdrawn under any active processing withdrawal, over a live grant and over a decline', () => {
    expect(deriveAnalyticsConsent({ ...base, rows: [row()], processingWithdrawn: true })).toBe('withdrawn');
    expect(deriveAnalyticsConsent({ ...base, locallyDeclined: true, processingWithdrawn: true })).toBe('withdrawn');
  });

  it('is granted again after a revoke, once a newer live row exists', () => {
    const revoked = row({ id: 1, revokedAt: '2026-11-03T00:00:00Z' });
    const regranted = row({ id: 2, grantedAt: '2026-11-04T00:00:00Z' });
    expect(deriveAnalyticsConsent({ ...base, rows: [revoked, regranted] })).toBe('granted');
  });

  it('never grants for a version this build does not register', () => {
    expect(deriveAnalyticsConsent({ ...base, rows: [row({ version: '2099-01-01' })] })).toBe('none');
    expect(deriveAnalyticsConsent({ ...base, rows: [row()], registeredVersions: [] })).toBe('none');
  });

  // GOO-1102: someone who opted in, out, then in again under an earlier text is asked again.
  it('is none, not withdrawn, for a live grant of an earlier text beside an older revoked row', () => {
    const revoked = row({ id: 1, version: '2026-10-01', revokedAt: '2026-10-02T00:00:00Z' });
    const outdated = row({ id: 2, version: '2026-10-08', grantedAt: '2026-10-09T00:00:00Z' });
    expect(deriveAnalyticsConsent({ ...base, rows: [revoked, outdated] })).toBe('none');
    expect(deriveAnalyticsConsent({ ...base, rows: [revoked, outdated], processingWithdrawn: true })).toBe('withdrawn');
  });

  it('never grants on a row carried in from a claimed anonymous journal, another app, or another kind', () => {
    expect(deriveAnalyticsConsent({ ...base, rows: [row({ carried: true })] })).toBe('none');
    expect(deriveAnalyticsConsent({ ...base, rows: [row({ app: 'becomingone' })] })).toBe('none');
    expect(deriveAnalyticsConsent({ ...base, rows: [row({ kind: 'collection' })] })).toBe('none');
    expect(deriveAnalyticsConsent({ ...base, rows: [row({ kind: 'sharing', revokedAt: '2026-11-03T00:00:00Z' })] })).toBe('none');
  });
});

describe('registeredAnalyticsVersions', () => {
  it('lists GoodParts analytics disclosures only', () => {
    expect(
      registeredAnalyticsVersions([
        { kind: 'analytics', app: 'goodparts', version: 'a' },
        { kind: 'analytics', app: 'becomingone', version: 'b' },
        { kind: 'collection', app: 'goodparts', version: 'c' },
      ]),
    ).toEqual(['a']);
  });

  // GOO-969: the build registers the disclosure it shows, so a ledger grant of it opens the gate.
  // The earlier text stays registered, for the grants made under it (GOO-1102).
  it('finds the analytics disclosure this build shows in the registry it ships, and only it is gated', () => {
    expect(registeredAnalyticsVersions(registry.disclosures)).toEqual(['2026-10-08', ANALYTICS_CONSENT_VERSION]);
    expect(gatedAnalyticsVersions(registeredAnalyticsVersions(registry.disclosures), ANALYTICS_CONSENT_VERSION)).toEqual([
      ANALYTICS_CONSENT_VERSION,
    ]);
  });
});

describe('gatedAnalyticsVersions (decision 039)', () => {
  it('keeps only the current version, and only if it is registered', () => {
    expect(gatedAnalyticsVersions(['old', 'new'], 'new')).toEqual(['new']);
    expect(gatedAnalyticsVersions(['old'], 'new')).toEqual([]);
  });
});

describe('hasOutdatedAnalyticsGrant (GOO-1102)', () => {
  it('is true for a live own grant of an earlier text and none of the current one', () => {
    expect(hasOutdatedAnalyticsGrant([row({ version: 'old' })], 'new')).toBe(true);
  });

  it('is false once the current text is granted, or with nothing live of the account’s own', () => {
    expect(hasOutdatedAnalyticsGrant([row({ version: 'old' }), row({ id: 2, version: 'new' })], 'new')).toBe(false);
    expect(hasOutdatedAnalyticsGrant([row({ version: 'old', revokedAt: '2026-11-03T00:00:00Z' })], 'new')).toBe(false);
    expect(hasOutdatedAnalyticsGrant([row({ version: 'old', carried: true })], 'new')).toBe(false);
    expect(hasOutdatedAnalyticsGrant([row({ version: 'old', app: 'becomingone' })], 'new')).toBe(false);
    expect(hasOutdatedAnalyticsGrant([row({ version: 'old', kind: 'collection' })], 'new')).toBe(false);
    expect(hasOutdatedAnalyticsGrant([], 'new')).toBe(false);
  });
});

describe('hasCarriedAnalyticsGrant (GOO-969)', () => {
  it('finds a live analytics grant a claim carried in, the one decision 034 drops', () => {
    expect(hasCarriedAnalyticsGrant([row({ carried: true })])).toBe(true);
  });

  it('ignores the account\'s own rows, revoked carried rows, other kinds and other apps', () => {
    expect(hasCarriedAnalyticsGrant([row()])).toBe(false);
    expect(hasCarriedAnalyticsGrant([row({ carried: true, revokedAt: '2026-11-03T00:00:00Z' })])).toBe(false);
    expect(hasCarriedAnalyticsGrant([row({ carried: true, kind: 'collection' })])).toBe(false);
    expect(hasCarriedAnalyticsGrant([row({ carried: true, app: 'becomingone' })])).toBe(false);
  });
});

describe('withAnalyticsReceipt', () => {
  it('adds a grant receipt to the rows, replacing the same row, never mutating', () => {
    const rows = [row({ id: 1, revokedAt: '2026-11-03T00:00:00Z' }), row({ id: 2, kind: 'collection' })];
    const next = withAnalyticsReceipt(rows, row({ id: 1 }));
    expect(next).toEqual([row({ id: 2, kind: 'collection' }), row({ id: 1 })]);
    expect(rows[0].revokedAt).toBe('2026-11-03T00:00:00Z');
  });
});

describe('withAnalyticsRevoked', () => {
  it('stamps the live analytics rows for GoodParts, own and carried, as revoke_consent does; nothing else', () => {
    const at = '2026-11-04T00:00:00Z';
    const rows = [
      row({ id: 1 }),
      row({ id: 2, carried: true }),
      row({ id: 3, kind: 'collection' }),
      row({ id: 4, app: 'becomingone' }),
      row({ id: 5, revokedAt: '2026-11-03T00:00:00Z' }),
    ];
    expect(withAnalyticsRevoked(rows, at)).toEqual([
      row({ id: 1, revokedAt: at }),
      row({ id: 2, carried: true, revokedAt: at }),
      rows[2],
      rows[3],
      rows[4],
    ]);
  });
});

describe('analyticsRevokesIn (GOO-969)', () => {
  it('names the revoked analytics rows for GoodParts, own and carried, and the latest instant', () => {
    const rows = [
      row({ id: 1, revokedAt: '2026-11-03T00:00:00Z' }),
      row({ id: 2, carried: true, revokedAt: '2026-11-04T00:00:00.123456+00:00' }),
      row({ id: 3 }),
      row({ id: 4, kind: 'collection', revokedAt: '2026-11-09T00:00:00Z' }),
      row({ id: 5, app: 'becomingone', revokedAt: '2026-11-09T00:00:00Z' }),
    ];
    // Microseconds are cut, never rounded up: the instant read is never later than the server's.
    expect(analyticsRevokesIn(rows)).toEqual({ ids: [1, 2], latestAt: Date.parse('2026-11-04T00:00:00.123Z') });
  });

  it('has no instant when there is no revoke, or none it can read', () => {
    expect(analyticsRevokesIn([row()])).toEqual({ ids: [], latestAt: null });
    expect(analyticsRevokesIn([row({ id: 7, revokedAt: 'garbage' })])).toEqual({ ids: [7], latestAt: null });
  });
});

describe('hasUnseenAnalyticsRevoke (GOO-969)', () => {
  const rows = [row({ id: 1, revokedAt: '2026-11-03T00:00:00Z' }), row({ id: 2 }), row({ id: 3, kind: 'collection', revokedAt: '2026-11-03T00:00:00Z' })];

  it('is true for a revoked analytics row the grant\'s maker had not seen revoked', () => {
    expect(hasUnseenAnalyticsRevoke(rows, [])).toBe(true);
    expect(hasUnseenAnalyticsRevoke(rows, [2])).toBe(true);
  });

  it('is false when every revoke was seen, or there is none', () => {
    expect(hasUnseenAnalyticsRevoke(rows, [1])).toBe(false);
    expect(hasUnseenAnalyticsRevoke([row()], [])).toBe(false);
  });
});
