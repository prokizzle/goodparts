import {
  EXPECTED_CALLER_HEADER,
  SESSION_MISMATCH,
  isSessionMismatch,
  withExpectedCaller,
} from '../expectedCaller';

/** A stand-in for a PostgREST builder: records headers and returns itself, as the real one does. */
function fakeRequest() {
  const headers: Record<string, string> = {};
  const request = {
    headers,
    setHeader(name: string, value: string) {
      headers[name] = value;
      return request;
    },
  };
  return request;
}

describe('withExpectedCaller', () => {
  it('names the account the action was started for', () => {
    const request = fakeRequest();

    expect(withExpectedCaller(request, 'user-a')).toBe(request);
    expect(request.headers).toEqual({ [EXPECTED_CALLER_HEADER]: 'user-a' });
  });

  it('sends no header when there is no account to state', () => {
    // A blank header would still read as "no expectation" server-side, but omitting it keeps the
    // request byte-for-byte what an older install sends.
    for (const uid of [null, undefined, '']) {
      const request = fakeRequest();
      expect(withExpectedCaller(request, uid)).toBe(request);
      expect(request.headers).toEqual({});
    }
  });

  it('uses the header name the database function reads', () => {
    // PostgREST exposes request headers lower-cased; a capitalised name here would never match.
    expect(EXPECTED_CALLER_HEADER).toBe('x-goodparts-expected-uid');
  });
});

describe('isSessionMismatch', () => {
  it('recognises the server refusing a call for an unexpected account', () => {
    expect(isSessionMismatch({ message: SESSION_MISMATCH, code: '28000' })).toBe(true);
    expect(isSessionMismatch(new Error(`${SESSION_MISMATCH} [code=28000]`))).toBe(true);
  });

  it('does not mistake other rejections for it', () => {
    expect(isSessionMismatch({ message: 'not_authenticated', code: '28000' })).toBe(false);
    expect(isSessionMismatch({ code: '28000' })).toBe(false);
    expect(isSessionMismatch(new Error('session mismatch'))).toBe(false);
    expect(isSessionMismatch(null)).toBe(false);
    expect(isSessionMismatch('session_mismatch')).toBe(false);
  });
});
