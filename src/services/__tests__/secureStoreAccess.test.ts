import {
  SESSION_KEYCHAIN_ACCESSIBILITY,
  classifySecureStoreFailure,
  recoverSecureGet,
  recoverSecureSet,
  shouldReportSecureStoreFailureAsError,
} from '../secureStoreAccess';

describe('SESSION_KEYCHAIN_ACCESSIBILITY', () => {
  it('is AFTER_FIRST_UNLOCK so a locked device can still read the session', () => {
    // SecureStore's default is WHEN_UNLOCKED. That throws
    // "User interaction is not allowed" from the background (GOODPARTS-IOS-17)
    // and the adapter treated it as "keychain is gone" — falling back to
    // AsyncStorage or an empty session. AFTER_FIRST_UNLOCK is the class
    // expo-secure-store documents for "access the item when the phone is locked".
    // Not THIS_DEVICE_ONLY: an anonymous session IS the account and must
    // survive an encrypted backup restore.
    expect(SESSION_KEYCHAIN_ACCESSIBILITY).toBe('AFTER_FIRST_UNLOCK');
  });
});

describe('classifySecureStoreFailure', () => {
  it('recognises the production wrapping (GOODPARTS-IOS-17)', () => {
    const error = new Error(
      "FunctionCallException: Calling the 'getValueWithKeyAsync' function has failed " +
        '(at ExpoModulesCore/AsyncFunctionDefinition.swift:123)\n' +
        '→ Caused by: KeyChainException: User interaction is not allowed. ' +
        '(at ExpoSecureStore/SecureStoreModule.swift:168)',
    );
    expect(classifySecureStoreFailure(error)).toBe('interaction-denied');
  });

  it('recognises the native errSec name', () => {
    expect(classifySecureStoreFailure(new Error('errSecInteractionNotAllowed'))).toBe(
      'interaction-denied',
    );
  });

  it('walks Error.cause so a JS-wrapped native throw still matches', () => {
    const error = new Error('Calling the getValueWithKeyAsync function has failed');
    error.cause = new Error('User interaction is not allowed.');
    expect(classifySecureStoreFailure(error)).toBe('interaction-denied');
  });

  it('walks a plain-object throw with a message', () => {
    expect(
      classifySecureStoreFailure({ message: 'KeyChainException: User interaction is not allowed.' }),
    ).toBe('interaction-denied');
  });

  it('walks a string throw', () => {
    expect(classifySecureStoreFailure('User interaction is not allowed')).toBe('interaction-denied');
  });

  it('treats anything else as a real SecureStore outage', () => {
    expect(classifySecureStoreFailure(new Error('Keychain is unavailable'))).toBe('unavailable');
    expect(classifySecureStoreFailure({ code: 'ERR_SECURESTORE' })).toBe('unavailable');
    expect(classifySecureStoreFailure(null)).toBe('unavailable');
    expect(classifySecureStoreFailure(undefined)).toBe('unavailable');
    expect(classifySecureStoreFailure(42)).toBe('unavailable');
  });

  it('does not infinite-loop on a circular cause', () => {
    const error: { message: string; cause?: unknown } = { message: 'outer' };
    error.cause = error;
    expect(classifySecureStoreFailure(error)).toBe('unavailable');
  });
});

describe('recoverSecureGet', () => {
  it('returns the in-memory session when the keychain is only locked', () => {
    // Returning null here is how a background refresh becomes a second anonymous
    // user — getSession sees no session, ensureSupabaseAuth mints another.
    expect(recoverSecureGet('interaction-denied', true)).toBe('return-cached');
  });

  it('does not fall back to AsyncStorage just because the device is locked', () => {
    // After a successful migration the plaintext copy is gone. Falling back
    // would look like "no session" and, on set, would write the refresh token
    // back into unencrypted storage — the thing this adapter exists to stop.
    expect(recoverSecureGet('interaction-denied', false)).toBe('empty');
  });

  it('still falls back to AsyncStorage when SecureStore is actually unavailable', () => {
    expect(recoverSecureGet('unavailable', true)).toBe('fallback-async');
    expect(recoverSecureGet('unavailable', false)).toBe('fallback-async');
  });
});

describe('recoverSecureSet', () => {
  it('keeps the value in memory when the keychain refuses interaction', () => {
    expect(recoverSecureSet('interaction-denied')).toBe('keep-memory');
  });

  it('falls back to AsyncStorage only for a real outage', () => {
    expect(recoverSecureSet('unavailable')).toBe('fallback-async');
  });
});

describe('shouldReportSecureStoreFailureAsError', () => {
  it('does not page on a locked-device read', () => {
    expect(shouldReportSecureStoreFailureAsError('interaction-denied')).toBe(false);
  });

  it('still reports a genuine SecureStore outage', () => {
    expect(shouldReportSecureStoreFailureAsError('unavailable')).toBe(true);
  });
});
