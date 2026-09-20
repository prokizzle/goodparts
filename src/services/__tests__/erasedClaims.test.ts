import { erasedClaims } from '../erasedClaims';

describe('erasedClaims', () => {
  it('reads the rows the server says it acted on', () => {
    expect(
      erasedClaims([
        { token: 'a', status: 'deleted', artifacts: 2 },
        { token: 'b', status: 'absent', artifacts: 0 },
        { token: 'c', status: 'retained', artifacts: 0 },
      ]),
    ).toEqual([
      { token: 'a', status: 'deleted', artifacts: 2 },
      { token: 'b', status: 'absent', artifacts: 0 },
      { token: 'c', status: 'retained', artifacts: 0 },
    ]);
  });

  it('treats an empty array as a real answer, not a failure', () => {
    // "The server acted on nothing" is a fact the caller can act on: it clears no claims and
    // reports no residue, which is correct. Only an UNPARSEABLE reply is unknown.
    expect(erasedClaims([])).toEqual([]);
  });

  it('defaults a missing artifact count to zero rather than rejecting the row', () => {
    // An older server that returns only the token still tells us which claim it handled,
    // which is the part that must not be lost.
    expect(erasedClaims([{ token: 'a', status: 'deleted' }])).toEqual([
      { token: 'a', status: 'deleted', artifacts: 0 },
    ]);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a scalar', 3],
    ['a string', 'ok'],
    ['an object', { token: 'a', status: 'deleted' }],
  ])('returns null for %s, which is not a row list at all', (_label, value) => {
    expect(erasedClaims(value)).toBeNull();
  });

  it.each([
    ['a null row', [null]],
    ['a scalar row', ['a']],
    ['a row with no token', [{ status: 'deleted', artifacts: 1 }]],
    ['a row whose token is not a string', [{ token: 7, status: 'deleted', artifacts: 1 }]],
    ['a row whose count is not a number', [{ token: 'a', status: 'deleted', artifacts: 'two' }]],
    ['a row with no status', [{ token: 'a', artifacts: 1 }]],
    ['a row whose status is not one we know', [{ token: 'a', status: 'maybe', artifacts: 1 }]],
  ])('returns null for %s rather than silently dropping it', (_label, value) => {
    // Dropping the bad row and keeping the rest would be the dangerous reading: the caller
    // would clear the claims it did understand, delete the destination account, and report a
    // complete deletion while the source journal it could not parse is still on the server.
    expect(erasedClaims(value)).toBeNull();
  });
});
