import {
  isTransportError,
  parseAckedAt,
  parseCurrentSecurityNotice,
  securityNoticeFailure,
  securityNoticeServerMessage,
} from '../securityNoticeRpc';
import { NoSupabaseSessionError } from '../sessionRead';

const ROW = {
  id: 7,
  title: 'Important: a security problem affected your account',
  body: 'On 1 October we learned that…',
  severity: 'important',
  url: null,
  starts_at: '2026-10-02T12:00:00+00:00',
  published_at: '2026-10-02T12:00:00+00:00',
  acked_at: null,
};

const NOTICE = {
  id: 7,
  title: ROW.title,
  body: ROW.body,
  severity: 'important',
  url: null,
  ackedAt: null,
};

describe('parseCurrentSecurityNotice', () => {
  it('reads no live notice as null', () => {
    expect(parseCurrentSecurityNotice([])).toEqual({ notice: null });
  });

  it('reads the one live notice', () => {
    expect(parseCurrentSecurityNotice([ROW])).toEqual({ notice: NOTICE });
    expect(
      parseCurrentSecurityNotice([{ ...ROW, url: 'https://goodparts.ai/notice', acked_at: '2026-10-02T13:00:00+00:00' }]),
    ).toEqual({ notice: { ...NOTICE, url: 'https://goodparts.ai/notice', ackedAt: '2026-10-02T13:00:00+00:00' } });
  });

  it.each([
    ['not an array', ROW],
    ['null', null],
    ['more than one row', [ROW, ROW]],
    ['a row that is not an object', [7]],
    ['an array row', [[ROW]]],
    ['a string id', [{ ...ROW, id: '7' }]],
    ['a fractional id', [{ ...ROW, id: 7.5 }]],
    ['a blank title', [{ ...ROW, title: '  ' }]],
    ['a missing body', [{ ...ROW, body: undefined }]],
    ['a numeric severity', [{ ...ROW, severity: 2 }]],
    ['a non-string url', [{ ...ROW, url: 3 }]],
    ['a missing acked_at', [{ ...ROW, acked_at: undefined }]],
  ])('refuses %s', (_label, data) => {
    expect(parseCurrentSecurityNotice(data)).toBeNull();
  });
});

describe('parseAckedAt', () => {
  it('reads the recorded time', () => {
    expect(parseAckedAt('2026-10-02T13:00:00+00:00')).toBe('2026-10-02T13:00:00+00:00');
  });

  it.each([[null], [''], [42], [{}]])('refuses %p', (data) => {
    expect(parseAckedAt(data)).toBeNull();
  });
});

describe('securityNoticeFailure', () => {
  it.each([
    ['no session on the device', new NoSupabaseSessionError(), 'no_session'],
    ['PostgREST missing function', { code: 'PGRST202', message: 'Could not find the function' }, 'unavailable'],
    ['Postgres undefined function', { code: '42883', message: 'function does not exist' }, 'unavailable'],
    ['the expected caller moved', { code: '28000', message: 'session_mismatch' }, 'session_changed'],
    ['no uid on the server', { code: '28000', message: 'not_authenticated' }, 'no_session'],
    ['a claimed journal', { code: '28000', message: 'account_claimed' }, 'session_changed'],
    ['a deleted account', { code: '28000', message: 'account_deleted' }, 'session_changed'],
    ['an unknown notice', { code: 'P0002', message: 'unknown_security_notice' }, 'not_found'],
    ['the network', new TypeError('Network request failed'), 'failed'],
    ['a message that is not a string', { message: 5 }, 'failed'],
    ['a bare string', 'boom', 'failed'],
    ['null', null, 'failed'],
  ])('maps %s', (_label, error, failure) => {
    expect(securityNoticeFailure(error)).toBe(failure);
  });
});

describe('securityNoticeServerMessage', () => {
  it('returns the message without PostgREST detail, or null', () => {
    expect(securityNoticeServerMessage({ message: 'unknown_security_notice' })).toBe('unknown_security_notice');
    expect(securityNoticeServerMessage({ message: 1 })).toBeNull();
    expect(securityNoticeServerMessage(undefined)).toBeNull();
  });
});

describe('isTransportError', () => {
  it.each([
    ['a thrown fetch failure', new TypeError('Network request failed')],
    ['supabase-js wrapping it, with an empty code', { code: '', message: 'TypeError: Network request failed' }],
    ['no code at all', { message: 'Failed to fetch' }],
    ['a node fetch failure', { message: 'fetch failed' }],
    ['a timeout', { code: '', message: 'The request timed out' }],
    ['an abort', { message: 'Aborted' }],
  ])('is true for %s', (_label, error) => {
    expect(isTransportError(error)).toBe(true);
  });

  it.each([
    ['a server error with a code', { code: 'XX000', message: 'network is unreachable from the database' }],
    ['a server error without network words', { message: 'boom' }],
    ['a message that is not a string', { message: 5 }],
    ['a thrown bug', new Error('boom')],
    ['a bare string', 'Network request failed'],
    ['null', null],
  ])('is false for %s', (_label, error) => {
    expect(isTransportError(error)).toBe(false);
  });
});
