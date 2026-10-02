import type { LedgerConsent } from '../consentLedgerState';

const mockRegistry = { disclosures: [] as { kind: string; app: string; version: string }[] };
jest.mock('../consent-disclosures.json', () => mockRegistry);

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
});
