import {
  accountIsUnreadable,
  blockedOffersRetry,
  canSendPrivacyRequest,
  privacyRequestPanel,
  reloadAfterSubmitFailure,
  type PrivacyRequestBlock,
} from '../privacyRequestScreenState';
import type { Account } from '../accountAuth';
import type { PrivacyRequestFailure } from '../../supabase/privacyRequestRpc';

describe('privacyRequestPanel', () => {
  it('waits while the account and list load', () => {
    expect(privacyRequestPanel({ loading: true, accountUnreadable: false, uid: null, listFailure: null })).toEqual({ kind: 'loading' });
  });

  it.each([null, undefined, ''])('blocks with no_session when the device has no server account (%p)', (uid) => {
    expect(privacyRequestPanel({ loading: false, accountUnreadable: false, uid, listFailure: null })).toEqual({ kind: 'blocked', failure: 'no_session' });
  });

  it('blocks with account_unreadable, not no_session or a network failure, when the account could not be read', () => {
    expect(privacyRequestPanel({ loading: false, accountUnreadable: true, uid: null, listFailure: null }))
      .toEqual({ kind: 'blocked', failure: 'account_unreadable' });
  });

  it('shows the form once the list has loaded', () => {
    expect(privacyRequestPanel({ loading: false, accountUnreadable: false, uid: 'u1', listFailure: null })).toEqual({ kind: 'form' });
  });

  it.each<PrivacyRequestFailure>(['failed', 'rate_limited'])('keeps the form up when the list read %s', (listFailure) => {
    expect(privacyRequestPanel({ loading: false, accountUnreadable: false, uid: 'u1', listFailure })).toEqual({ kind: 'form' });
  });

  it.each<PrivacyRequestFailure>(['unavailable', 'session_changed', 'no_session'])(
    'blocks when the list read says the form cannot work either (%s)',
    (listFailure) => {
      expect(privacyRequestPanel({ loading: false, accountUnreadable: false, uid: 'u1', listFailure })).toEqual({ kind: 'blocked', failure: listFailure });
    },
  );
});

describe('canSendPrivacyRequest', () => {
  it('needs a kind and no send in flight', () => {
    expect(canSendPrivacyRequest('delete', false)).toBe(true);
    expect(canSendPrivacyRequest(null, false)).toBe(false);
    expect(canSendPrivacyRequest('delete', true)).toBe(false);
  });
});

describe('reloadAfterSubmitFailure', () => {
  it.each<[PrivacyRequestFailure, boolean]>([
    ['rate_limited', true],
    ['failed', true],
    ['unavailable', false],
    ['session_changed', false],
    ['no_session', false],
  ])('%s -> %p', (failure, reload) => {
    expect(reloadAfterSubmitFailure(failure)).toBe(reload);
  });
});

describe('accountIsUnreadable', () => {
  const NO_SESSION: Account = { signedIn: false, provider: null, name: null };

  it('is true for the identity-unknown account getAccount returns when no session can be read', () => {
    expect(accountIsUnreadable({ ...NO_SESSION, identityUnknown: true })).toBe(true);
  });

  it('is false when a uid was read, even if the server could not confirm it', () => {
    expect(accountIsUnreadable({ ...NO_SESSION, uid: 'u1', anonymous: true, identityUnknown: true })).toBe(false);
  });

  it('is false for a device that plainly has no session', () => {
    expect(accountIsUnreadable(NO_SESSION)).toBe(false);
  });
});

describe('blockedOffersRetry', () => {
  it.each<[PrivacyRequestBlock, boolean]>([
    ['account_unreadable', true],
    ['failed', true],
    ['unavailable', false],
    ['rate_limited', false],
    ['session_changed', false],
    ['no_session', false],
  ])('%s -> %p', (block, retry) => {
    expect(blockedOffersRetry(block)).toBe(retry);
  });
});
