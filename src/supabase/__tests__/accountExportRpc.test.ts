/** The pure parser and error mapping behind the server account export (GOO-892). */
import { ACCOUNT_EXPORT_FORMAT, accountExportFailure, parseAccountExport } from '../accountExportRpc';
import { NoSupabaseSessionError } from '../sessionRead';

const doc = (overrides: Record<string, unknown> = {}) => ({
  format: ACCOUNT_EXPORT_FORMAT,
  format_version: 1,
  exported_at: '2026-10-02T17:00:00+00:00',
  account: { id: 'u1', is_anonymous: true },
  entries: [{ id: 'e1', transcript: 'hello' }],
  consents: [],
  ...overrides,
});

describe('parseAccountExport', () => {
  it('returns the server document unchanged for the expected account', () => {
    const data = doc();
    expect(parseAccountExport(data, 'u1')).toEqual({ ok: true, document: data });
  });

  it('accepts a later format version, so a server change does not break export on older builds', () => {
    expect(parseAccountExport(doc({ format_version: 2 }), 'u1')).toMatchObject({ ok: true });
  });

  it('refuses a document for another account as session_changed', () => {
    expect(parseAccountExport(doc({ account: { id: 'u2' } }), 'u1')).toEqual({ ok: false, failure: 'session_changed' });
  });

  it.each([
    ['not an object', 'export'],
    ['null', null],
    ['an array', [doc()]],
    ['another format', doc({ format: 'something-else' })],
    ['no version', doc({ format_version: undefined })],
    ['a version below 1', doc({ format_version: 0 })],
    ['a fractional version', doc({ format_version: 1.5 })],
    ['no account', doc({ account: null })],
    ['an account with no id', doc({ account: { id: 7 } })],
    ['no entries list', doc({ entries: {} })],
  ])('refuses %s as failed', (_label, data) => {
    expect(parseAccountExport(data, 'u1')).toEqual({ ok: false, failure: 'failed' });
  });
});

describe('accountExportFailure', () => {
  it.each([
    [new NoSupabaseSessionError(), 'no_session'],
    [{ message: 'not_authenticated', code: '28000' }, 'no_session'],
    [{ message: 'account_claimed', code: '28000' }, 'session_changed'],
    [{ message: 'session_mismatch', code: '28000' }, 'session_changed'],
    [{ message: 'Could not find the function', code: 'PGRST202' }, 'unavailable'],
    [{ message: 'no function', code: '42883' }, 'unavailable'],
    [new Error('account_claimed [code=28000]'), 'session_changed'],
    [{ message: 'canceling statement due to statement timeout', code: '57014' }, 'failed'],
    [{ message: 42 }, 'failed'],
    ['offline', 'failed'],
    [null, 'failed'],
  ])('maps %p to %s', (error, failure) => {
    expect(accountExportFailure(error)).toBe(failure);
  });
});
