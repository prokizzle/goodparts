/**
 * The pure half of Settings' ChatGPT disconnect (GOO-901): reading Auth's grant list, classifying
 * its refusals, the card's copy and the pending ledger record.
 */
import {
  CHATGPT_COPY,
  classifyGrantError,
  connectionStatusCopy,
  disconnectOutcomeCopy,
  parseGrants,
  parsePendingRevokes,
  pendingLedgerAction,
  pendingRevokeFor,
  serializePendingRevokes,
  withPendingRevoke,
  withoutPendingRevoke,
  type ChatGptGrant,
} from '../chatgptConnectionState';

const grant = (clientId: string, grantedAt: string): ChatGptGrant => ({ clientId, clientName: 'ChatGPT', grantedAt });

describe('parseGrants', () => {
  it('reads Auth’s grant rows', () => {
    expect(
      parseGrants([
        { client: { id: 'c1', name: 'ChatGPT', uri: '', logo_uri: '' }, scopes: ['openid'], granted_at: '2026-10-01T10:00:00Z' },
      ]),
    ).toEqual([grant('c1', '2026-10-01T10:00:00Z')]);
  });

  it('names a client that registered without a name', () => {
    expect(parseGrants([{ client: { id: 'c1', name: '' }, granted_at: '2026-10-01T10:00:00Z' }])[0].clientName).toBe('ChatGPT');
    expect(parseGrants([{ client: { id: 'c1' }, granted_at: '2026-10-01T10:00:00Z' }])[0].clientName).toBe('ChatGPT');
  });

  it('refuses an answer it cannot read rather than reading it as not connected', () => {
    expect(() => parseGrants(null)).toThrow('unreadable');
    expect(() => parseGrants({})).toThrow('unreadable');
    expect(() => parseGrants([null])).toThrow('unreadable');
    expect(() => parseGrants([{ client: null, granted_at: '2026-10-01T10:00:00Z' }])).toThrow('unreadable');
    expect(() => parseGrants([{ client: { id: '' }, granted_at: '2026-10-01T10:00:00Z' }])).toThrow('unreadable');
    expect(() => parseGrants([{ client: { id: 'c1' }, granted_at: 'soon' }])).toThrow('unreadable');
    expect(() => parseGrants([{ client: { id: 'c1' }, granted_at: 7 }])).toThrow('unreadable');
  });

  it('reads an empty list as no grants', () => {
    expect(parseGrants([])).toEqual([]);
  });
});

describe('classifyGrantError', () => {
  it('reads Auth’s codes', () => {
    expect(classifyGrantError({ code: 'oauth_consent_not_found', status: 404 })).toBe('no_grant');
    expect(classifyGrantError({ code: 'feature_disabled', status: 404 })).toBe('feature_disabled');
    expect(classifyGrantError({ code: 'session_not_found', status: 403 })).toBe('session');
    expect(classifyGrantError({ name: 'AuthSessionMissingError' })).toBe('session');
  });

  it('reads anything else as transient', () => {
    expect(classifyGrantError({ code: 'unexpected_failure', status: 500 })).toBe('transient');
    expect(classifyGrantError(new TypeError('Network request failed'))).toBe('transient');
    expect(classifyGrantError(null)).toBe('transient');
    expect(classifyGrantError('boom')).toBe('transient');
  });
});

describe('connectionStatusCopy', () => {
  it('names the date of the one grant', () => {
    expect(connectionStatusCopy([grant('c1', '2026-10-01T10:00:00Z')])).toBe(
      'Connected since October 1, 2026. ChatGPT can read your journal and save reflections you approve.',
    );
  });

  it('counts several connections, dated from the first', () => {
    expect(connectionStatusCopy([grant('c2', '2026-10-02T10:00:00Z'), grant('c1', '2026-09-30T10:00:00Z')])).toBe(
      '2 ChatGPT connections, since September 30, 2026. ChatGPT can read your journal and save reflections you approve.',
    );
    expect(connectionStatusCopy([grant('c1', '2026-09-30T10:00:00Z'), grant('c2', '2026-10-02T10:00:00Z')])).toMatch(
      /since September 30, 2026/,
    );
  });
});

describe('disconnectOutcomeCopy', () => {
  it('says what did and did not change', () => {
    expect(disconnectOutcomeCopy('disconnected')).toEqual({ message: 'ChatGPT is disconnected.', isError: false });
    expect(disconnectOutcomeCopy('disconnected_unrecorded')).toEqual({
      message: 'ChatGPT is disconnected. We couldn’t save a record of it yet and will try again.',
      isError: false,
    });
    expect(disconnectOutcomeCopy('failed').message).toBe('Couldn’t disconnect ChatGPT. Nothing changed. Check your connection and try again.');
    expect(disconnectOutcomeCopy('failed').isError).toBe(true);
    expect(disconnectOutcomeCopy('partial').message).toMatch(/Some connections were disconnected/);
    expect(disconnectOutcomeCopy('partial').isError).toBe(true);
    expect(disconnectOutcomeCopy('account_changed')).toEqual({
      message: 'You’re signed in to a different account now. Nothing was disconnected.',
      isError: true,
    });
  });

  it('only promises an immediate stop because the connector checks on every call', () => {
    expect(CHATGPT_COPY.confirmBody).toMatch(/right away/);
    expect(CHATGPT_COPY.confirmBody).toMatch(/stays with OpenAI/);
  });
});

describe('the pending ledger record', () => {
  it('round-trips, per account', () => {
    const pending = withPendingRevoke(withPendingRevoke({}, 'u1', '2026-10-02T10:00:00.000Z'), 'u2', '2026-10-02T11:00:00.000Z');
    const read = parsePendingRevokes(serializePendingRevokes(pending));
    expect(pendingRevokeFor(read, 'u1')).toBe('2026-10-02T10:00:00.000Z');
    expect(pendingRevokeFor(read, 'u2')).toBe('2026-10-02T11:00:00.000Z');
    expect(pendingRevokeFor(withoutPendingRevoke(read, 'u1'), 'u1')).toBeNull();
    expect(pendingRevokeFor(withoutPendingRevoke(read, 'u1'), 'u2')).toBe('2026-10-02T11:00:00.000Z');
  });

  it('keeps the later revoke, which covers every grant the earlier one did', () => {
    const pending = withPendingRevoke({}, 'u1', '2026-10-02T11:00:00.000Z');
    expect(pendingRevokeFor(withPendingRevoke(pending, 'u1', '2026-10-02T10:00:00.000Z'), 'u1')).toBe('2026-10-02T11:00:00.000Z');
    expect(pendingRevokeFor(withPendingRevoke(pending, 'u1', '2026-10-02T12:00:00.000Z'), 'u1')).toBe('2026-10-02T12:00:00.000Z');
  });

  it('does not change the record it was given', () => {
    const pending = withPendingRevoke({}, 'u1', '2026-10-02T10:00:00.000Z');
    withoutPendingRevoke(pending, 'u1');
    withPendingRevoke(pending, 'u2', '2026-10-02T10:00:00.000Z');
    expect(pending).toEqual({ u1: '2026-10-02T10:00:00.000Z' });
  });

  it('drops what it cannot read', () => {
    expect(parsePendingRevokes(null)).toEqual({});
    expect(parsePendingRevokes('not json')).toEqual({});
    expect(parsePendingRevokes('[1]')).toEqual({});
    expect(parsePendingRevokes('null')).toEqual({});
    expect(parsePendingRevokes(JSON.stringify({ u1: 'later', u2: 3, u3: '2026-10-02T10:00:00.000Z' }))).toEqual({
      u3: '2026-10-02T10:00:00.000Z',
    });
  });
});

describe('pendingLedgerAction', () => {
  it('keeps a record the ledger may still take, without a report', () => {
    expect(pendingLedgerAction('transient')).toEqual({ keep: true, report: false });
    // A bundle running ahead of its migration: expected until the migration lands.
    expect(pendingLedgerAction('missing_rpc')).toEqual({ keep: true, report: false });
  });

  it('reports and drops a record the ledger refuses for good, so it is not retried on every load', () => {
    expect(pendingLedgerAction('rejected')).toEqual({ keep: false, report: true });
    expect(pendingLedgerAction('withdrawn')).toEqual({ keep: false, report: true });
  });
});

describe('the card copy', () => {
  it('has no line for an account without a connection: the card is not shown to it', () => {
    expect(Object.keys(CHATGPT_COPY)).toEqual([
      'heading',
      'busy',
      'disconnect',
      'confirmTitle',
      'confirmBody',
      'confirmCancel',
      'confirmAction',
    ]);
  });
});
