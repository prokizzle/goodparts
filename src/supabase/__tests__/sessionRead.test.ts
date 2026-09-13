import {
  NoSupabaseSessionError,
  isNoSupabaseSession,
  sessionReadOutcome,
} from '../sessionRead';

describe('sessionReadOutcome', () => {
  it('uses the session when there is one', () => {
    expect(sessionReadOutcome('user-a', false)).toEqual({ kind: 'use', uid: 'user-a' });
    // A live session wins even while a sign-in is running: there is nothing to wait for.
    expect(sessionReadOutcome('user-a', true)).toEqual({ kind: 'use', uid: 'user-a' });
  });

  it('waits for a bootstrap sign-in already in flight instead of starting one', () => {
    expect(sessionReadOutcome(null, true)).toEqual({ kind: 'await-sign-in' });
  });

  it('gives up when there is no session and nobody is creating one', () => {
    // The post-sign-out case. A data call here must fail, not sign a new anonymous user up
    // and undo the sign-out the user just made.
    expect(sessionReadOutcome(null, false)).toEqual({ kind: 'no-session' });
  });
});

describe('NoSupabaseSessionError', () => {
  it('is recognisable, so callers can treat "no session" as a quiet no-op', () => {
    const e = new NoSupabaseSessionError();
    expect(e.name).toBe('NoSupabaseSessionError');
    expect(e.message).toBe('No Supabase session');
    expect(isNoSupabaseSession(e)).toBe(true);
    expect(isNoSupabaseSession(new Error('No Supabase session'))).toBe(false);
    expect(isNoSupabaseSession(null)).toBe(false);
  });
});
