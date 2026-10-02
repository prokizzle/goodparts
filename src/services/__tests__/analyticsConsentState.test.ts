import { deriveAnalyticsConsent, registeredAnalyticsVersions } from '../analyticsConsentState';
import type { LedgerConsent } from '../consentLedgerState';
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

  it('finds none in the registry this build ships, so the gate stays shut (Needs Nick)', () => {
    expect(registeredAnalyticsVersions(registry.disclosures)).toEqual([]);
  });
});
