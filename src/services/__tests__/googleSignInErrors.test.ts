import {
  ANDROID_DEVELOPER_ERROR_CODE,
  GoogleSignInError,
  classifyGoogleSignInError,
  googleSignInFailureCopy,
  googleSignInSentryTags,
} from '../googleSignInErrors';

// The library's statusCodes come from the native module; the classifier takes them as a
// parameter so this stays pure and the values here are representative, not load-bearing.
const CODES = { SIGN_IN_CANCELLED: '12501', IN_PROGRESS: '12502', PLAY_SERVICES_NOT_AVAILABLE: '12503' };

describe('classifyGoogleSignInError', () => {
  // GOO-491: every Google sign-in failure on Android collapsed into "Sign-in failed" with
  // no Sentry capture, so the classic misconfigurations were invisible in production.
  it('recognises the library status codes', () => {
    expect(classifyGoogleSignInError({ code: '12501', message: 'cancelled' }, CODES)).toBe('cancelled');
    expect(classifyGoogleSignInError({ code: '12502', message: 'in progress' }, CODES)).toBe('in_progress');
    expect(classifyGoogleSignInError({ code: '12503', message: 'no play' }, CODES)).toBe('play_services');
  });

  // DEVELOPER_ERROR is GoogleSignInStatusCodes 10 on Android — an unregistered signing
  // certificate SHA-1 (Play App Signing key vs upload key) or a wrong client id. It is
  // not in the library's statusCodes; it arrives as code "10" and/or the name in the
  // message.
  it('recognises DEVELOPER_ERROR by code or by message', () => {
    expect(ANDROID_DEVELOPER_ERROR_CODE).toBe('10');
    expect(classifyGoogleSignInError({ code: '10', message: 'DEVELOPER_ERROR' }, CODES)).toBe('developer_error');
    expect(classifyGoogleSignInError({ code: 10, message: 'boom' }, CODES)).toBe('developer_error');
    expect(classifyGoogleSignInError(new Error('A non-recoverable sign in failure occurred: DEVELOPER_ERROR'), CODES)).toBe('developer_error');
    expect(classifyGoogleSignInError({ code: '8', message: 'DEVELOPER_ERROR' }, CODES)).toBe('developer_error');
  });

  it('falls back to other for anything else', () => {
    expect(classifyGoogleSignInError(new Error('network'), CODES)).toBe('other');
    expect(classifyGoogleSignInError({ code: '99999' }, CODES)).toBe('other');
    expect(classifyGoogleSignInError({ code: '', message: 42 }, CODES)).toBe('other');
    expect(classifyGoogleSignInError(null, CODES)).toBe('other');
    expect(classifyGoogleSignInError('nope', CODES)).toBe('other');
  });
});

describe('googleSignInFailureCopy', () => {
  it('tells the user what is actually wrong for the two actionable kinds', () => {
    expect(googleSignInFailureCopy('developer_error').message).toMatch(/set up|configured/i);
    expect(googleSignInFailureCopy('play_services').message).toMatch(/Google Play services/);
  });

  it('keeps the generic copy for everything else', () => {
    for (const kind of ['other', 'in_progress'] as const) {
      expect(googleSignInFailureCopy(kind)).toEqual({
        title: 'Sign-in failed',
        message: 'We couldn’t sign you in. Please try again.',
      });
    }
  });
});

describe('GoogleSignInError + googleSignInSentryTags', () => {
  it('carries the kind and the raw status code for Sentry', () => {
    const cause = { code: '10', message: 'DEVELOPER_ERROR' };
    const error = new GoogleSignInError('developer_error', cause);
    expect(error.kind).toBe('developer_error');
    expect(error.code).toBe('10');
    expect(error.cause).toBe(cause);
    expect(error.message).toContain('developer_error');
    expect(googleSignInSentryTags(error)).toEqual({
      flow: 'googleSignIn',
      'googleSignIn.kind': 'developer_error',
      'googleSignIn.code': '10',
    });
  });

  it('reports an absent code as none', () => {
    const error = new GoogleSignInError('other', new Error('network'));
    expect(error.code).toBeNull();
    expect(googleSignInSentryTags(error)['googleSignIn.code']).toBe('none');
  });
});
