import {
  isMissingEmbedError,
  isMissingInsightDetailColumnError,
  isMissingLetterColumnError,
  isMissingDeleteStampColumnError,
  isMissingRpcError,
  PGRST_MISSING_RELATIONSHIP,
} from '../schemaErrors';

/**
 * PostgREST answers a select that embeds a relation it cannot resolve with
 * PGRST200 — which is what production returned for
 * `insights?select=...,insight_entries(...)` while that table was undeployed:
 *
 *   http 400  PGRST200
 *   "Could not find a relationship between 'insights' and 'insight_entries'
 *    in the schema cache"
 *
 * This predicate is what lets a reader fall back to the un-embedded query
 * instead of throwing, so a client that is ahead of the database degrades
 * rather than failing.
 */
describe('isMissingEmbedError', () => {
  it('recognises the PostgREST missing-relationship code', () => {
    expect(PGRST_MISSING_RELATIONSHIP).toBe('PGRST200');
    expect(isMissingEmbedError({ code: 'PGRST200' })).toBe(true);
  });

  /**
   * Deliberately narrow. Falling back on any error would mask real failures —
   * an RLS denial or a dropped column would silently return partial data
   * instead of surfacing.
   */
  it.each([
    ['PGRST116', 'no rows returned'],
    ['PGRST301', 'JWT expired'],
    ['42P01', 'undefined_table from Postgres itself'],
    ['42501', 'insufficient privilege / RLS'],
  ])('does not match %s (%s)', (code) => {
    expect(isMissingEmbedError({ code })).toBe(false);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'PGRST200'],
    ['a number', 200],
    ['an object with no code', { message: 'boom' }],
    ['an object with a non-string code', { code: 200 }],
  ])('returns false for %s rather than throwing', (_label, input) => {
    expect(isMissingEmbedError(input)).toBe(false);
  });

  it('ignores the message and keys only on the code, which is the stable contract', () => {
    expect(
      isMissingEmbedError({
        code: 'PGRST200',
        message: "Could not find a relationship between 'insights' and 'insight_entries'",
      }),
    ).toBe(true);
    expect(isMissingEmbedError({ message: 'Could not find a relationship' })).toBe(false);
  });
});

describe('isMissingInsightDetailColumnError', () => {
  it('matches only an undefined detail_body column', () => {
    expect(isMissingInsightDetailColumnError({ code: '42703', message: 'column insights.detail_body does not exist' })).toBe(true);
    expect(isMissingInsightDetailColumnError({ code: '42703', message: 'column insights.title does not exist' })).toBe(false);
    expect(isMissingInsightDetailColumnError({ code: '42703' })).toBe(false);
    expect(isMissingInsightDetailColumnError({ code: '42501', message: 'detail_body' })).toBe(false);
    expect(isMissingInsightDetailColumnError(null)).toBe(false);
  });
});

describe('isMissingLetterColumnError (GOO-787)', () => {
  it('matches only an undefined letter column', () => {
    expect(isMissingLetterColumnError({ code: '42703', message: 'column entries.letter_kind does not exist' })).toBe(true);
    expect(isMissingLetterColumnError({ code: '42703', message: 'column entries.title does not exist' })).toBe(false);
    expect(isMissingLetterColumnError({ code: '42703' })).toBe(false);
    expect(isMissingLetterColumnError({ code: '42501', message: 'letter_kind' })).toBe(false);
    expect(isMissingLetterColumnError(null)).toBe(false);
    expect(isMissingLetterColumnError('letter_kind')).toBe(false);
  });
});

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
