import { toError, isUnsupportedPushEnvironmentError } from '../errors';

describe('toError', () => {
  it('returns the same Error instance when given an Error', () => {
    const err = new Error('boom');
    expect(toError(err)).toBe(err);
  });

  it('preserves subclassed Error instances', () => {
    class CodedError extends Error {}
    const err = new CodedError('coded');
    expect(toError(err)).toBe(err);
  });

  it('extracts the message from a non-Error object with a string message', () => {
    // Reproduces GOODPARTS-IOS-W: whisper.rn rejects with a plain object,
    // which Sentry otherwise logs as "Object captured as exception with keys: message".
    const thrown = { message: 'Failed to load the model' };
    const result = toError(thrown);
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe('Failed to load the model');
  });

  it('stringifies a string primitive', () => {
    const result = toError('plain string failure');
    expect(result).toBeInstanceOf(Error);
    expect(result.message).toBe('plain string failure');
  });

  it('falls back to String() for objects without a string message', () => {
    expect(toError({ code: 500 }).message).toBe('[object Object]');
  });

  it('falls back to String() when message is not a string', () => {
    expect(toError({ message: 42 }).message).toBe('[object Object]');
  });

  it('handles null and undefined', () => {
    expect(toError(null).message).toBe('null');
    expect(toError(undefined).message).toBe('undefined');
  });
});

describe('isUnsupportedPushEnvironmentError', () => {
  it('matches the Android FCM "FirebaseApp is not initialized" error', () => {
    // Reproduces GOODPARTS-IOS-M (message generalized, not copied verbatim).
    const err = new Error(
      'Unable to get Firebase Messaging instance. Did you configure googleServicesFile? ' +
        'Default FirebaseApp is not initialized in this process. Make sure to call FirebaseApp.initializeApp first.',
    );
    expect(isUnsupportedPushEnvironmentError(err)).toBe(true);
  });

  it('matches on the googleServicesFile hint alone (case-insensitive)', () => {
    expect(
      isUnsupportedPushEnvironmentError(new Error('missing GOOGLESERVICESFILE path in app config')),
    ).toBe(true);
  });

  it('matches a non-Error object carrying the signature message', () => {
    expect(
      isUnsupportedPushEnvironmentError({ message: 'Default FirebaseApp is not initialized in this process' }),
    ).toBe(true);
  });

  it('matches a raw string signature', () => {
    expect(isUnsupportedPushEnvironmentError('Default FirebaseApp is not initialized')).toBe(true);
  });

  it('does NOT downgrade a generic firebase messaging failure (matcher is narrow)', () => {
    // Broad "firebase messaging" text alone is not a missing-config signal, so
    // it must still surface at error level rather than being silenced.
    expect(
      isUnsupportedPushEnvironmentError(new Error('Firebase Messaging instance unavailable')),
    ).toBe(false);
  });

  it('does not match an unrelated error', () => {
    expect(isUnsupportedPushEnvironmentError(new Error('Network request failed'))).toBe(false);
  });

  it('returns false when there is no usable message', () => {
    expect(isUnsupportedPushEnvironmentError(null)).toBe(false);
    expect(isUnsupportedPushEnvironmentError(undefined)).toBe(false);
    expect(isUnsupportedPushEnvironmentError({ code: 12 })).toBe(false);
    expect(isUnsupportedPushEnvironmentError(42)).toBe(false);
  });
});
