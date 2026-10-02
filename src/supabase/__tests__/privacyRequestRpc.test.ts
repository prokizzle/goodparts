/** The pure parsers and error mapping behind the in-app privacy request service (GOO-668 C3). */
import {
  PRIVACY_REQUEST_LIST_LIMIT,
  parsePrivacyRequestList,
  parsePrivacyRequestReceipt,
  privacyRequestFailure,
} from '../privacyRequestRpc';
import { NoSupabaseSessionError } from '../sessionRead';

const RECEIPT = {
  ref: 'RR-ABCDE-FGHJK',
  kind: 'delete',
  received_at: '2026-10-01T17:00:00+00:00',
  acknowledged_at: '2026-10-01T17:00:00+00:00',
  ack_due_at: '2026-10-15T17:00:00+00:00',
  due_at: '2026-11-15T17:00:00+00:00',
};

const row = (overrides: Record<string, unknown> = {}) => ({
  ref: 'RR-ABCDE-FGHJK',
  kind: 'access',
  channel: 'in_app',
  received_at: '2026-10-01T17:00:00+00:00',
  acknowledged_at: '2026-10-01T17:00:00+00:00',
  ack_due_at: '2026-10-15T17:00:00+00:00',
  due_at: '2026-11-15T17:00:00+00:00',
  extended: false,
  responded_at: null,
  outcome: null,
  appeal_received_at: null,
  appeal_due_at: null,
  appeal_decided_at: null,
  appeal_outcome: null,
  ...overrides,
});

describe('parsePrivacyRequestReceipt', () => {
  it.each([
    ['not an object', 'RR-1'],
    ['null', null],
    ['an array', [RECEIPT]],
    ['no ref', { ...RECEIPT, ref: 7 }],
    ['an unknown kind', { ...RECEIPT, kind: 'other' }],
    ['no receipt time', { ...RECEIPT, received_at: null }],
    ['no due date', { ...RECEIPT, due_at: undefined }],
  ])('refuses %s', (_label, data) => {
    expect(parsePrivacyRequestReceipt(data)).toBeNull();
  });
});

describe('parsePrivacyRequestList', () => {
  it('accepts an empty history', () => {
    expect(parsePrivacyRequestList([])).toEqual([]);
  });

  it('refuses a list longer than the server ever returns', () => {
    expect(parsePrivacyRequestList(Array.from({ length: PRIVACY_REQUEST_LIST_LIMIT + 1 }, () => row()))).toBeNull();
  });

  it.each([
    ['a null row', null],
    ['a row with no ref', row({ ref: null })],
    ['a row with no kind', row({ kind: 3 })],
    ['a row with no receipt time', row({ received_at: null })],
    ['a row with no due date', row({ due_at: 1 })],
    ['a row with no extension flag', row({ extended: 'no' })],
    ['a row missing a status field', (() => { const r: Record<string, unknown> = row(); delete r.outcome; return r; })()],
    ['a row with a status field of the wrong type', row({ responded_at: 5 })],
  ])('refuses the whole list over %s, so no request silently disappears', (_label, bad) => {
    expect(parsePrivacyRequestList([row(), bad])).toBeNull();
  });
});

describe('privacyRequestFailure', () => {
  it.each([
    [new NoSupabaseSessionError(), 'no_session'],
    [{ message: 'not_authenticated', code: '28000' }, 'no_session'],
    // The anonymous account was claimed into a signed-in one while the screen was open.
    [{ message: 'account_claimed', code: '28000' }, 'session_changed'],
    // The account was deleted and its session token is still valid (GOO-912): same screen
    // outcome, the account under it is gone.
    [{ message: 'account_deleted', code: '28000' }, 'session_changed'],
    [{ message: 'no function', code: '42883' }, 'unavailable'],
    [{ message: 'session_mismatch', code: '28000' }, 'session_changed'],
    [new Error('rights_request_rate_limited [code=P0001]'), 'rate_limited'],
    [{ message: 'unknown_rights_request_kind', code: '22023' }, 'failed'],
    [{ message: 42 }, 'failed'],
    ['offline', 'failed'],
    [null, 'failed'],
  ])('maps %p to %s', (error, failure) => {
    expect(privacyRequestFailure(error)).toBe(failure);
  });
});
