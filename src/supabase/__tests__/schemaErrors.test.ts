import { isMissingDeleteStampColumnError, isMissingRpcError } from '../schemaErrors';

describe('isMissingDeleteStampColumnError (GOO-1040)', () => {
  it('matches only an undefined deleting_at column', () => {
    expect(isMissingDeleteStampColumnError({ code: '42703', message: 'column entries.deleting_at does not exist' })).toBe(true);
    expect(isMissingDeleteStampColumnError({ code: '42703', message: 'column entries.letter_kind does not exist' })).toBe(false);
    expect(isMissingDeleteStampColumnError({ code: '42703' })).toBe(false);
    expect(isMissingDeleteStampColumnError({ code: '42501', message: 'deleting_at' })).toBe(false);
    expect(isMissingDeleteStampColumnError(null)).toBe(false);
    expect(isMissingDeleteStampColumnError('deleting_at')).toBe(false);
  });
});

describe('isMissingRpcError', () => {
  it('recognises both ways a database without the function answers', () => {
    // PostgREST's schema cache miss, and Postgres' own undefined_function for a request
    // that gets past it. The web surface allowlists exactly these two.
    expect(isMissingRpcError({ code: 'PGRST202', message: 'Could not find the function' })).toBe(true);
    expect(isMissingRpcError({ code: '42883', message: 'function does not exist' })).toBe(true);
  });

  it('does not mistake any other failure for a missing migration', () => {
    // Widening this set turns a real failure into a silent "no rows", which for the
    // withdrawal gates means collecting for an account that asked us to stop.
    expect(isMissingRpcError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingRpcError({ code: 'PGRST301', message: 'JWT expired' })).toBe(false);
    expect(isMissingRpcError({ message: 'no code at all' })).toBe(false);
    expect(isMissingRpcError({ code: 42883 })).toBe(false);
    expect(isMissingRpcError(null)).toBe(false);
    expect(isMissingRpcError('PGRST202')).toBe(false);
  });
});
