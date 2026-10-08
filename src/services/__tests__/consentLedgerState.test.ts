import { createHash } from 'crypto';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TEXT,
  CLOUD_DISCLOSURE_TITLE,
} from '../cloudDisclosure';
import {
  CLOUD_DISCLOSURE_SHA256,
  CONSENT_APP,
  classifyLedgerError,
  cloudConsentClientKey,
  parseGrantReceipt,
  parseLedgerRows,
  reconcileWithLedger,
  type LedgerConsent,
} from '../consentLedgerState';
import {
  CLOUD_CONSENT_VERSION,
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  type CloudConsentGrant,
} from '../transcriptionPreferenceState';
import registry from '../consent-disclosures.json';

const V = CLOUD_CONSENT_VERSION;

describe('the disclosure hash', () => {
  // GOO-893: the server refuses a grant whose hash is not its registered text, so the text, this
  // constant and the backend registry (generated copy) must agree, or every grant is refused.
  // GOO-1003: the person agrees on the summary screen, so the hashed text is the title, the
  // summary and the full text behind "See details", in that order: the ledger proves the screen.
  it('hashes the title, the summary and the full text, joined by blank lines', () => {
    expect(CLOUD_DISCLOSURE_TEXT).toBe(
      [CLOUD_DISCLOSURE_TITLE, CLOUD_DISCLOSURE_SUMMARY, CLOUD_DISCLOSURE_FULL].join('\n\n'),
    );
  });

  it('is the sha256 of the text the app shows', () => {
    expect(createHash('sha256').update(CLOUD_DISCLOSURE_TEXT, 'utf8').digest('hex')).toBe(CLOUD_DISCLOSURE_SHA256);
  });

  it('is the registry\'s hash for the version the app grants, so a text edit needs a version bump', () => {
    const row = registry.disclosures.find(
      (d) => d.kind === 'collection' && d.app === CONSENT_APP && d.version === CLOUD_CONSENT_VERSION,
    );
    expect(row?.textSha256).toBe(CLOUD_DISCLOSURE_SHA256);
  });

  // GOO-918: the consent covers storing and analysing the journal, not only transcription, so the
  // title says so (Nick, 2026-10-08). Summary and full text are unchanged; the title alone moves
  // the hash, and the new version re-asks every person once.
  it('titles the collection consent as storing and analysing the journal, the hash covering it', () => {
    expect(CLOUD_DISCLOSURE_TITLE).toBe('Store and analyse your journal in the cloud?');
    expect(CLOUD_DISCLOSURE_TEXT.startsWith(`${CLOUD_DISCLOSURE_TITLE}\n\n`)).toBe(true);
    expect(CLOUD_DISCLOSURE_SHA256).toBe('eab0d5c5760bdd1ea879061b3f516b0d694f3e6a27764e32cf4b9fbb43b36480');
  });
});

describe('cloudConsentClientKey', () => {
  it('is derived from the grant, so a resend is the same key', () => {
    expect(cloudConsentClientKey({ at: 1759363200000, version: V, channel: 'app_settings' })).toBe(
      `cloud:${V}:1759363200000`,
    );
  });
});

describe('classifyLedgerError', () => {
  it('names a database without the ledger', () => {
    expect(classifyLedgerError({ code: 'PGRST202', message: 'no function' })).toBe('missing_rpc');
    expect(classifyLedgerError({ code: '42883', message: 'undefined function' })).toBe('missing_rpc');
  });

  it('names a withdrawal, raw or rendered by fromPostgrestError', () => {
    expect(classifyLedgerError({ code: 'P0001', message: 'processing_withdrawn' })).toBe('withdrawn');
    expect(classifyLedgerError({ message: 'processing_withdrawn [code=P0001]' })).toBe('withdrawn');
  });

  it('names an analytics grant a later revoke superseded, raw or rendered', () => {
    expect(classifyLedgerError({ code: 'P0001', message: 'analytics_grant_superseded' })).toBe('superseded');
    expect(classifyLedgerError({ message: 'analytics_grant_superseded [code=P0001]' })).toBe('superseded');
  });

  it('names the server refusing the grant itself', () => {
    for (const code of [
      'unknown_consent_disclosure',
      'consent_disclosure_retired',
      'disclosure_mismatch',
      'unknown_consent_kind',
      'unknown_consent_channel',
      'invalid_consent_client_key',
      'consent_kind_service_only',
      'consent_disclosure_not_published',
    ]) {
      expect(classifyLedgerError({ code: '22023', message: code })).toBe('rejected');
    }
  });

  it('treats everything else as transient, including a moved session', () => {
    expect(classifyLedgerError({ code: '28000', message: 'session_mismatch' })).toBe('transient');
    expect(classifyLedgerError({ code: '500' })).toBe('transient');
    expect(classifyLedgerError(new Error('Network request failed'))).toBe('transient');
    expect(classifyLedgerError(null)).toBe('transient');
    expect(classifyLedgerError('boom')).toBe('transient');
  });
});

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  kind: 'collection',
  app: 'goodparts',
  version: V,
  granted_at: '2026-10-02T01:00:00+00:00',
  recorded_at: '2026-10-02T01:00:01+00:00',
  revoked_at: null,
  carried: false,
  ...overrides,
});

describe('parseGrantReceipt', () => {
  it('reads the receipt', () => {
    expect(parseGrantReceipt(row({ revoked_at: '2026-10-03T00:00:00Z' }))).toEqual({
      id: 1,
      kind: 'collection',
      app: 'goodparts',
      version: V,
      grantedAt: '2026-10-02T01:00:00+00:00',
      revokedAt: '2026-10-03T00:00:00Z',
      carried: false,
    });
  });

  it('refuses a receipt it cannot read, including one for a kind it does not know', () => {
    expect(() => parseGrantReceipt(null)).toThrow('grant_consent returned a row this build cannot read');
    expect(() => parseGrantReceipt(row({ kind: 'sms_verification' }))).toThrow('cannot read');
  });
});

describe('parseLedgerRows', () => {
  it('reads rows, marks carried ones, and leaves out kinds this build does not know', () => {
    expect(parseLedgerRows([
      row(),
      row({ id: 2, kind: 'sharing', carried: true }),
      row({ kind: 'sms_verification' }),
      row({ id: 3, kind: 'analytics' }),
    ]))
      .toEqual([
        expect.objectContaining({ id: 1, kind: 'collection', carried: false }),
        expect.objectContaining({ id: 2, kind: 'sharing', carried: true }),
        // Read for the analytics consent gate (GOO-776).
        expect.objectContaining({ id: 3, kind: 'analytics' }),
      ]);
  });

  it('throws on a response it cannot read rather than reading it as no grant', () => {
    expect(() => parseLedgerRows(null)).toThrow('my_consents returned an unexpected response');
    for (const bad of [
      null,
      'row',
      row({ kind: 7 }),
      row({ id: '1' }),
      row({ app: null }),
      row({ version: 1 }),
      row({ granted_at: 'yesterday' }),
      row({ revoked_at: 0 }),
      row({ revoked_at: 'never' }),
    ]) {
      expect(() => parseLedgerRows([bad])).toThrow('my_consents returned a row this build cannot read');
    }
  });
});

describe('reconcileWithLedger', () => {
  const GRANTED = Date.parse('2026-10-02T01:00:00Z');
  const live = (overrides: Partial<LedgerConsent> = {}): LedgerConsent => ({
    id: 1,
    kind: 'collection',
    app: 'goodparts',
    version: V,
    grantedAt: '2026-10-02T01:00:00Z',
    revokedAt: null,
    carried: false,
    ...overrides,
  });
  const withGrant = (grant: CloudConsentGrant) => ({ ...DEFAULT_TRANSCRIPTION_PREFERENCE, cloudConsents: { u1: grant } });

  it('restores a live row for exactly the current disclosure, acknowledged, and never the choice', () => {
    const next = reconcileWithLedger(DEFAULT_TRANSCRIPTION_PREFERENCE, 'u1', [live()], false);
    expect(next.cloudConsents.u1).toEqual({ at: GRANTED, version: V, recorded: true });
    expect(next.choice).toBeNull();
  });

  it('never restores another version, another app, another kind or a carried row', () => {
    const rows = [
      live({ version: '2026-09-01' }),
      live({ app: 'becomingone' }),
      live({ kind: 'sharing' }),
      live({ carried: true }),
    ];
    const start = DEFAULT_TRANSCRIPTION_PREFERENCE;
    expect(reconcileWithLedger(start, 'u1', rows, false)).toBe(start);
  });

  it('drops the device grant while collection is withdrawn, even with a live row', () => {
    const next = reconcileWithLedger(withGrant({ at: 5, version: V, recorded: true }), 'u1', [live()], true);
    expect(next.cloudConsents).toEqual({});
  });

  it('drops an acknowledged grant the server no longer holds live', () => {
    const next = reconcileWithLedger(
      withGrant({ at: GRANTED, version: V, recorded: true }),
      'u1',
      [live({ revokedAt: '2026-10-03T00:00:00Z' })],
      false,
    );
    expect(next.cloudConsents).toEqual({});
  });

  it('drops an unacknowledged grant a later revoke supersedes', () => {
    const next = reconcileWithLedger(
      withGrant({ at: GRANTED, version: V }),
      'u1',
      [live({ revokedAt: '2026-10-03T00:00:00Z' })],
      false,
    );
    expect(next.cloudConsents).toEqual({});
  });

  it('keeps an unacknowledged grant newer than any revoke, or with no row at all, for the outbox', () => {
    const fresh = withGrant({ at: Date.parse('2026-10-04T00:00:00Z'), version: V, channel: 'app_settings' });
    expect(reconcileWithLedger(fresh, 'u1', [live({ revokedAt: '2026-10-03T00:00:00Z' })], false)).toBe(fresh);
    expect(reconcileWithLedger(fresh, 'u1', [], false)).toBe(fresh);
  });

  it('leaves an account with no grant and no live row as it is', () => {
    const start = withGrant({ at: 1, version: V });
    expect(reconcileWithLedger(start, 'u2', [], false)).toBe(start);
  });
});
