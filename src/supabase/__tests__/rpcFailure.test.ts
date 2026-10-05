import { commonRpcFailure, rpcServerMessage } from '../rpcFailure';
import { NoSupabaseSessionError } from '../sessionRead';

describe('commonRpcFailure', () => {
  it.each([
    ['no local session', new NoSupabaseSessionError(), [], 'no_session'],
    ['missing RPC', { code: 'PGRST202', message: 'Could not find the function' }, [], 'unavailable'],
    ['moved session', { code: '28000', message: 'session_mismatch' }, [], 'session_changed'],
    ['server without a caller', { code: '28000', message: 'not_authenticated' }, [], 'no_session'],
    ['configured account transition', { code: '28000', message: 'account_deleted' }, ['account_deleted'], 'session_changed'],
    ['unconfigured account transition', { code: '28000', message: 'account_deleted' }, [], null],
    ['an unrelated error', { code: 'XX000', message: 'boom' }, ['account_deleted'], null],
  ])('maps %s', (_label, error, sessionChanges, expected) => {
    expect(commonRpcFailure(error, sessionChanges)).toBe(expected);
  });
});

describe('rpcServerMessage', () => {
  it('returns a server message without PostgREST detail, or null', () => {
    expect(rpcServerMessage({ message: 'account_claimed [code=28000]' })).toBe('account_claimed');
    expect(rpcServerMessage({ message: 1 })).toBeNull();
    expect(rpcServerMessage(null)).toBeNull();
  });
});
