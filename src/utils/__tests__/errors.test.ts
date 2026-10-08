import {
  toError,
  fromPostgrestError,
  isUnsupportedPushEnvironmentError,
  isTransientPushTokenServiceError,
  withoutPostgrestDetail,
} from '../errors';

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

describe('fromPostgrestError', () => {
  it('returns an Error instance', () => {
    expect(fromPostgrestError({ message: 'JWT expired', code: '401', details: null, hint: null })).toBeInstanceOf(Error);
  });

  it('includes message, code, details, and hint when all are present', () => {
    const err = fromPostgrestError({
      message: 'permission denied',
      code: '42501',
      details: 'Row security policy violation',
      hint: 'Check RLS policies',
    });
    expect(err.message).toBe('permission denied [code=42501 details=Row security policy violation hint=Check RLS policies]');
  });

  it('includes only the fields that are truthy', () => {
    const err = fromPostgrestError({ message: 'JWT expired', code: '401', details: null, hint: null });
    expect(err.message).toBe('JWT expired [code=401]');
  });

  it('omits the bracketed detail section when no optional fields are present', () => {
    // Reproduces the StorageError shape which only carries message.
    const err = fromPostgrestError({ message: 'Object not found' });
    expect(err.message).toBe('Object not found');
  });

  it('omits falsy code even when details or hint are present', () => {
    const err = fromPostgrestError({ message: 'oops', code: '', details: 'some detail', hint: null });
    expect(err.message).toBe('oops [details=some detail]');
  });
});

describe('withoutPostgrestDetail', () => {
  it('gives back the server message fromPostgrestError wrapped', () => {
    for (const error of [
      { message: 'trial_exhausted', code: 'P0001', details: null, hint: null },
      { message: 'subject_not_owned_no_entry', code: '42501', details: 'row absent', hint: 'retry' },
      { message: 'storage_path_not_owned' },
    ]) {
      expect(withoutPostgrestDetail(fromPostgrestError(error).message)).toBe(error.message);
    }
  });

  it('strips only a trailing block of the keys fromPostgrestError writes', () => {
    expect(withoutPostgrestDetail('trial_ [code=P0001]exhausted')).toBe('trial_ [code=P0001]exhausted');
    expect(withoutPostgrestDetail('trial_exhausted [note=x]')).toBe('trial_exhausted [note=x]');
    expect(withoutPostgrestDetail('trial_exhausted[code=P0001]')).toBe('trial_exhausted[code=P0001]');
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

describe('isTransientPushTokenServiceError (GOO-509)', () => {
  // The exact production signature that filed the ticket.
  const gatewayTimeout =
    'Error encountered while fetching Expo token, expected an OK response, received: Gateway Timeout (body: "").';

  it('matches the Gateway Timeout signature from Sentry', () => {
    expect(isTransientPushTokenServiceError(new Error(gatewayTimeout))).toBe(true);
  });

  it.each(['Bad Gateway', 'Service Unavailable', 'Internal Server Error'])(
    'matches sibling 5xx status "%s" from the same wrapper',
    (status) => {
      expect(
        isTransientPushTokenServiceError(
          new Error(
            `Error encountered while fetching Expo token, expected an OK response, received: ${status} (body: "").`,
          ),
        ),
      ).toBe(true);
    },
  );

  it('matches a non-Error object carrying the signature message', () => {
    expect(isTransientPushTokenServiceError({ message: gatewayTimeout })).toBe(true);
  });

  it('matches a lost network connection from ExpoModulesCore before an HTTP status exists', () => {
    expect(
      isTransientPushTokenServiceError(
        new Error('Error: fetch failed: UnexpectedException: The network connection was lost. (at ExpoModulesCore/Promise.swift:56)'),
      ),
    ).toBe(true);
  });

  it('matches the same transport failure when expo-notifications wraps it', () => {
    expect(
      isTransientPushTokenServiceError(
        new Error('Error encountered while fetching Expo token: Error: fetch failed: UnexpectedException: The network connection was lost.'),
      ),
    ).toBe(true);
  });

  it('does not downgrade an unrelated fetch failure without the network-loss signature', () => {
    expect(isTransientPushTokenServiceError(new Error('Error: fetch failed: invalid URL'))).toBe(false);
  });

  it.each(['500', '502', '503', '504'])(
    'matches a bare numeric 5xx "%s" (HTTP/2 has no reason phrase)',
    (code) => {
      expect(
        isTransientPushTokenServiceError(
          new Error(
            `Error encountered while fetching Expo token, expected an OK response, received: ${code} (body: "").`,
          ),
        ),
      ).toBe(true);
    },
  );

  it('does NOT match a bare numeric 4xx from the token endpoint', () => {
    expect(
      isTransientPushTokenServiceError(
        new Error(
          'Error encountered while fetching Expo token, expected an OK response, received: 403 (body: "").',
        ),
      ),
    ).toBe(false);
  });

  it('does NOT match a 4xx from the token endpoint — client errors are actionable', () => {
    expect(
      isTransientPushTokenServiceError(
        new Error(
          'Error encountered while fetching Expo token, expected an OK response, received: Forbidden (body: "").',
        ),
      ),
    ).toBe(false);
  });

  it('does NOT match a gateway timeout from some other service (needs the token-fetch marker)', () => {
    expect(isTransientPushTokenServiceError(new Error('Gateway Timeout'))).toBe(false);
    expect(
      isTransientPushTokenServiceError(new Error('supabase request failed: Gateway Timeout')),
    ).toBe(false);
  });

  it('does NOT match the missing-FCM-config signature (that is the other classifier)', () => {
    expect(
      isTransientPushTokenServiceError(new Error('Default FirebaseApp is not initialized')),
    ).toBe(false);
  });

  it('returns false when there is no usable message', () => {
    expect(isTransientPushTokenServiceError(null)).toBe(false);
    expect(isTransientPushTokenServiceError(undefined)).toBe(false);
    expect(isTransientPushTokenServiceError({ code: 504 })).toBe(false);
  });
});

describe('isTransportMessage', () => {
  const { isTransportMessage } = require('../errors') as typeof import('../errors');
  it('accepts a dropped-connection message, wrapped or a TypeError', () => {
    expect(isTransportMessage(new Error('Error: fetch failed: The network connection was lost.'))).toBe(true);
    expect(isTransportMessage(new TypeError('Network request failed'))).toBe(true);
  });
  it('rejects a bare TypeError from code, a PostgREST code, and non-objects', () => {
    expect(isTransportMessage(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isTransportMessage({ code: 'PGRST301', message: 'fetch failed' })).toBe(false);
    expect(isTransportMessage('fetch failed')).toBe(false);
    expect(isTransportMessage(null)).toBe(false);
  });
});
