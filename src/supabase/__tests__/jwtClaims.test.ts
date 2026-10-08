import { accessTokenClaims } from '../jwtClaims';
import { fakeAccessToken } from './testJwt';

const SID = '6f1c1d52-6d1e-4c8a-9f0e-1a2b3c4d5e6f';

describe('accessTokenClaims', () => {
  it('reads session_id, is_anonymous and app from the payload', () => {
    const token = fakeAccessToken({ sub: 'u1', session_id: SID, is_anonymous: true, app: 'goodparts' });
    expect(accessTokenClaims(token)).toEqual({ sessionId: SID, isAnonymous: true, app: 'goodparts' });
  });

  it('reads a missing app as unbound and a missing is_anonymous as permanent', () => {
    const token = fakeAccessToken({ sub: 'u1', session_id: SID });
    expect(accessTokenClaims(token)).toEqual({ sessionId: SID, isAnonymous: false, app: null });
  });

  it('decodes base64url payloads that use - and _', () => {
    // '>>>' and '???' encode to base64 with '+' and '/', which base64url writes as '-' and '_'.
    const token = fakeAccessToken({ session_id: SID, note: '>>>???' });
    expect(token.split('.')[1]).toMatch(/[-_]/);
    expect(accessTokenClaims(token)?.sessionId).toBe(SID);
  });

  it('treats a non-string or empty session_id as absent', () => {
    expect(accessTokenClaims(fakeAccessToken({ session_id: 42 }))?.sessionId).toBeNull();
    expect(accessTokenClaims(fakeAccessToken({ session_id: '' }))?.sessionId).toBeNull();
    expect(accessTokenClaims(fakeAccessToken({ app: 7 }))?.app).toBeNull();
    expect(accessTokenClaims(fakeAccessToken({ is_anonymous: 'true' }))?.isAnonymous).toBe(false);
  });

  it('returns null for anything that is not a three-part token with an object payload', () => {
    expect(accessTokenClaims('')).toBeNull();
    expect(accessTokenClaims('a.b')).toBeNull();
    expect(accessTokenClaims('a.%%%%.c')).toBeNull();
    const notJson = Buffer.from('not json').toString('base64url');
    expect(accessTokenClaims(`h.${notJson}.s`)).toBeNull();
    const array = Buffer.from('[1]').toString('base64url');
    expect(accessTokenClaims(`h.${array}.s`)).toBeNull();
    const nul = Buffer.from('null').toString('base64url');
    expect(accessTokenClaims(`h.${nul}.s`)).toBeNull();
  });
});
