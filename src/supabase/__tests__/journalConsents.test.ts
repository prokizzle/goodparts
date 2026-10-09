/**
 * The consent ledger's two client calls (GOO-893), driven through the recording Supabase fake.
 */
import { createFakeSupabase, opArgs, rpc, table, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();

jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'u1'),
}));

import {
  grantConsentRpc,
  ledgerFailureOf,
  loadAnalyticsRevokeMarker,
  myConsents,
  revokeAnalyticsConsentRpc,
  revokeConnectorSharingRpc,
} from '../journalConsents';

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

function onlyCall(name: string): FakeCall {
  const matching = mockFake.calls.filter(rpc(name));
  expect(matching).toHaveLength(1);
  return matching[0];
}

const receipt = {
  id: 9,
  kind: 'collection',
  app: 'goodparts',
  version: '2026-10-01',
  granted_at: '2026-10-02T01:00:00+00:00',
  recorded_at: '2026-10-02T01:00:01+00:00',
  revoked_at: null,
};

const request = {
  kind: 'collection' as const,
  version: '2026-10-01',
  disclosureSha256: 'f'.repeat(64),
  channel: 'app_onboarding' as const,
  clientKey: 'cloud:2026-10-01:5',
  grantedAt: '2026-10-02T01:00:00.000Z',
};

beforeEach(() => mockFake.reset());

// GOO-1015: an analytics grant says which revokes its maker had seen, so the server can refuse it
// past a revoke made elsewhere, whatever the device clock says. A grant that knows none sends none,
// and the server keeps its timestamp check alone.
describe('grantConsentRpc, the revoke instant a grant saw (GOO-1015)', () => {
  it('sends it when the grant knows it', async () => {
    mockFake.on(rpc('grant_consent'), { data: { ...receipt, kind: 'analytics' } });
    await grantConsentRpc({ ...request, kind: 'analytics', seenRevokedAt: '2026-10-09T10:00:00.123Z' }, 'u1');
    expect(onlyCall('grant_consent').args[0]).toMatchObject({ p_seen_revoked_at: '2026-10-09T10:00:00.123Z' });
  });

  it('sends no such key when it does not', async () => {
    mockFake.on(rpc('grant_consent'), { data: receipt });
    await grantConsentRpc(request, 'u1');
    expect(onlyCall('grant_consent').args[0]).not.toHaveProperty('p_seen_revoked_at');
  });
});

describe('loadAnalyticsRevokeMarker (GOO-1015)', () => {
  it('reads the account\'s GoodParts analytics off marker, as the server holds it', async () => {
    mockFake.on(table('profiles'), { data: { analytics_revoked_at: { goodparts: '2026-10-09T10:00:00.123456+00:00', shanks: 'x' } } });
    await expect(loadAnalyticsRevokeMarker('u1')).resolves.toBe('2026-10-09T10:00:00.123456+00:00');
    const call = mockFake.calls[0];
    expect(opArgs(call, 'select')).toEqual(['analytics_revoked_at']);
    expect(opArgs(call, 'eq')).toEqual(['user_id', 'u1']);
  });

  it('reads a microsecond marker on an engine whose Date.parse takes at most milliseconds (Hermes)', async () => {
    const nodeParse = Date.parse;
    const hermesParse = jest
      .spyOn(Date, 'parse')
      .mockImplementation((text: string) => (/\.\d{4,}/.test(text) ? Number.NaN : nodeParse(text)));
    try {
      mockFake.on(table('profiles'), { data: { analytics_revoked_at: { goodparts: '2026-10-09T10:00:00.654321+00:00' } } });
      await expect(loadAnalyticsRevokeMarker('u1')).resolves.toBe('2026-10-09T10:00:00.654321+00:00');
    } finally {
      hermesParse.mockRestore();
    }
  });

  it('is null when the account never turned analytics off here', async () => {
    mockFake.on(table('profiles'), { data: { analytics_revoked_at: {} } });
    await expect(loadAnalyticsRevokeMarker('u1')).resolves.toBeNull();
    mockFake.reset();
    mockFake.on(table('profiles'), { data: null });
    await expect(loadAnalyticsRevokeMarker('u1')).resolves.toBeNull();
  });

  it('rejects a failed read or a marker it cannot read', async () => {
    mockFake.on(table('profiles'), { data: null, error: { message: 'permission denied', code: '42501' } });
    await expect(loadAnalyticsRevokeMarker('u1')).rejects.toThrow('permission denied');
    mockFake.reset();
    mockFake.on(table('profiles'), { data: { analytics_revoked_at: { goodparts: 7 } } });
    await expect(loadAnalyticsRevokeMarker('u1')).rejects.toThrow('profiles returned an analytics marker this build cannot read');
    mockFake.reset();
    mockFake.on(table('profiles'), { data: { analytics_revoked_at: ['2026-10-09T10:00:00Z'] } });
    await expect(loadAnalyticsRevokeMarker('u1')).rejects.toThrow('cannot read');
  });
});

describe('grantConsentRpc', () => {
  it('records the grant for the stated account, for GoodParts, and reads the receipt', async () => {
    mockFake.on(rpc('grant_consent'), { data: receipt });

    await expect(grantConsentRpc(request, 'u1')).resolves.toEqual({
      id: 9,
      kind: 'collection',
      app: 'goodparts',
      version: '2026-10-01',
      grantedAt: '2026-10-02T01:00:00+00:00',
      revokedAt: null,
      carried: false,
    });
    const call = onlyCall('grant_consent');
    expect(call.args).toEqual([{
      p_kind: 'collection',
      p_app: 'goodparts',
      p_version: '2026-10-01',
      p_disclosure_sha256: 'f'.repeat(64),
      p_channel: 'app_onboarding',
      p_client_key: 'cloud:2026-10-01:5',
      p_granted_at: '2026-10-02T01:00:00.000Z',
    }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('throws an error that says why the ledger refused', async () => {
    mockFake.once(rpc('grant_consent'), { error: { message: 'processing_withdrawn', code: 'P0001' } });
    const withdrawn = await grantConsentRpc(request, 'u1').catch((e: unknown) => e);
    expect(ledgerFailureOf(withdrawn)).toBe('withdrawn');
    expect((withdrawn as Error).message).toBe('processing_withdrawn [code=P0001]');

    mockFake.once(rpc('grant_consent'), { error: { message: 'no function', code: 'PGRST202' } });
    expect(ledgerFailureOf(await grantConsentRpc(request, 'u1').catch((e: unknown) => e))).toBe('missing_rpc');

    mockFake.once(rpc('grant_consent'), { error: { message: 'disclosure_mismatch', code: '22023' } });
    expect(ledgerFailureOf(await grantConsentRpc(request, 'u1').catch((e: unknown) => e))).toBe('rejected');

    mockFake.once(rpc('grant_consent'), { error: { message: 'analytics_grant_superseded', code: 'P0001' } });
    expect(ledgerFailureOf(await grantConsentRpc(request, 'u1').catch((e: unknown) => e))).toBe('superseded');
  });

  it('refuses a receipt it cannot read', async () => {
    mockFake.on(rpc('grant_consent'), { data: null });
    await expect(grantConsentRpc(request, 'u1')).rejects.toThrow('cannot read');
  });
});

describe('myConsents', () => {
  it('reads the ledger pinned to the stated account by header and parameter', async () => {
    mockFake.on(rpc('my_consents'), { data: [{ ...receipt, carried: true }] });

    await expect(myConsents('u1')).resolves.toEqual([expect.objectContaining({ id: 9, carried: true })]);
    const call = onlyCall('my_consents');
    expect(call.args).toEqual([{ p_expected_uid: 'u1' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('throws a classified error', async () => {
    mockFake.on(rpc('my_consents'), { error: { message: 'no function', code: '42883' } });
    expect(ledgerFailureOf(await myConsents('u1').catch((e: unknown) => e))).toBe('missing_rpc');
  });
});

describe('revokeConnectorSharingRpc', () => {
  it('stamps the stated account’s connector grants for GoodParts, sending no time of its own', async () => {
    mockFake.on(rpc('revoke_connector_sharing'), { data: 1 });

    await expect(revokeConnectorSharingRpc('u1')).resolves.toBe(1);
    const call = onlyCall('revoke_connector_sharing');
    // The cutoff is Auth's revoke time, read by the server: a device clock never sets it.
    expect(call.args).toEqual([{ p_app: 'goodparts' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('reads an answer that is not a count as nothing stamped', async () => {
    mockFake.on(rpc('revoke_connector_sharing'), { data: null });
    await expect(revokeConnectorSharingRpc('u1')).resolves.toBe(0);
  });

  it('throws a classified error, missing_rpc for a backend without it', async () => {
    mockFake.on(rpc('revoke_connector_sharing'), { error: { message: 'no function', code: 'PGRST202' } });
    expect(ledgerFailureOf(await revokeConnectorSharingRpc('u1').catch((e: unknown) => e))).toBe(
      'missing_rpc',
    );
  });
});

describe('revokeAnalyticsConsentRpc (GOO-969)', () => {
  const answer = {
    at: '2026-10-09T00:00:00.123456+00:00',
    previous_at: '2026-10-08T00:00:00+00:00',
    stamped_ids: [5, 7],
  };

  it('turns the stated account’s analytics off for GoodParts under its client key, and reads what it did', async () => {
    mockFake.on(rpc('revoke_analytics_consent'), { data: answer });

    await expect(revokeAnalyticsConsentRpc('u1', 'analytics-revoke:9')).resolves.toEqual({
      at: '2026-10-09T00:00:00.123456+00:00',
      previousAt: '2026-10-08T00:00:00+00:00',
      stampedIds: [5, 7],
    });
    const call = onlyCall('revoke_analytics_consent');
    // Never a processing withdrawal: analytics is stamped directly, nothing else stops.
    expect(call.args).toEqual([{ p_app: 'goodparts', p_client_key: 'analytics-revoke:9' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('reads no earlier marker and no stamped row as such', async () => {
    mockFake.on(rpc('revoke_analytics_consent'), { data: { ...answer, previous_at: null, stamped_ids: [] } });
    await expect(revokeAnalyticsConsentRpc('u1', 'k')).resolves.toEqual({
      at: answer.at,
      previousAt: null,
      stampedIds: [],
    });
  });

  it.each([7, null, { ...answer, at: 3 }, { ...answer, previous_at: 4 }, { ...answer, stamped_ids: 'x' },
    { ...answer, stamped_ids: [1, 'x'] }])('reads an answer it cannot trust (%p) as no answer', async (data) => {
    mockFake.on(rpc('revoke_analytics_consent'), { data });
    await expect(revokeAnalyticsConsentRpc('u1', 'k')).resolves.toBeNull();
  });

  it('throws a classified error: a client key the server refuses', async () => {
    mockFake.on(rpc('revoke_analytics_consent'), { error: { message: 'invalid_consent_client_key', code: '22023' } });
    expect(ledgerFailureOf(await revokeAnalyticsConsentRpc('u1', 'k').catch((e: unknown) => e))).toBe('rejected');
  });
});

describe('ledgerFailureOf', () => {
  it('is transient for anything that is not a classified ledger error', () => {
    expect(ledgerFailureOf(new Error('Network request failed'))).toBe('transient');
    expect(ledgerFailureOf(Object.assign(new Error('x'), { ledgerFailure: 'transient' }))).toBe('transient');
    expect(ledgerFailureOf(Object.assign(new Error('x'), { ledgerFailure: 'bogus' }))).toBe('transient');
    expect(ledgerFailureOf(null)).toBe('transient');
    expect(ledgerFailureOf('boom')).toBe('transient');
  });
});
