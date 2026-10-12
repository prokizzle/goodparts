import {
  describeRevenueCatError,
  isPurchaseUserCancelled,
  isBillingNotAllowedError,
  isRevenueCatConfigurationError,
  isLogOutAnonymousUserError,
} from '../errors';

describe('describeRevenueCatError', () => {
  const CONFIG_MESSAGE =
    'There is an issue with your configuration. Check the underlying error for more details. ' +
    'None of the products registered in the RevenueCat dashboard could be fetched from App Store Connect.';
  const NETWORK_TEXT = 'Error performing request. The Internet connection appears to be offline.';

  /**
   * What reaches JS on iOS when purchases-ios wraps a StoreKit network failure in a
   * ConfigurationError: RNPurchases.m rejects with the NSError, and RCTUtils.mm copies its
   * userInfo, turning NSUnderlyingError into a nested map whose `message` is the literal
   * "underlying error". The NSError's userInfo only ever carries the snake-case readable code
   * for the nested error; ErrorContainer adds the camelCase copy at the top level only.
   */
  function iosWrappedNetworkError(): Error {
    return Object.assign(new Error(CONFIG_MESSAGE), {
      code: '23',
      domain: 'RevenueCat.ErrorCode',
      userInfo: {
        readableErrorCode: 'CONFIGURATION_ERROR',
        readable_error_code: 'CONFIGURATION_ERROR',
        NSLocalizedDescription: CONFIG_MESSAGE,
        NSUnderlyingError: {
          code: '10',
          domain: 'RevenueCat.ErrorCode',
          message: 'underlying error',
          userInfo: { readable_error_code: 'NETWORK_ERROR', NSLocalizedDescription: NETWORK_TEXT },
        },
      },
    });
  }

  it('reads the iOS shape, including the nested NSUnderlyingError map', () => {
    expect(describeRevenueCatError(iosWrappedNetworkError())).toEqual({
      code: '23',
      readableErrorCode: 'CONFIGURATION_ERROR',
      underlyingErrorMessage: NETWORK_TEXT,
      message: CONFIG_MESSAGE,
      underlying: {
        code: '10',
        readableErrorCode: 'NETWORK_ERROR',
        domain: 'RevenueCat.ErrorCode',
        message: NETWORK_TEXT,
      },
    });
  });

  it('reads an iOS error with no underlying error', () => {
    const error = Object.assign(new Error(CONFIG_MESSAGE), {
      code: '23',
      userInfo: { readableErrorCode: 'CONFIGURATION_ERROR', readable_error_code: 'CONFIGURATION_ERROR' },
    });
    expect(describeRevenueCatError(error)).toEqual({
      code: '23',
      readableErrorCode: 'CONFIGURATION_ERROR',
      underlyingErrorMessage: null,
      message: CONFIG_MESSAGE,
      underlying: null,
    });
  });

  it('reads the Android shape: an Error whose userInfo is the hybrid-common info map', () => {
    const error = Object.assign(new Error('Error performing request.'), {
      code: '10',
      userInfo: {
        code: 10,
        message: 'Error performing request.',
        readableErrorCode: 'NETWORK_ERROR',
        readable_error_code: 'NETWORK_ERROR',
        underlyingErrorMessage: 'Unable to resolve host "api.revenuecat.com"',
      },
    });
    expect(describeRevenueCatError(error)).toEqual({
      code: '10',
      readableErrorCode: 'NETWORK_ERROR',
      underlyingErrorMessage: 'Unable to resolve host "api.revenuecat.com"',
      message: 'Error performing request.',
      underlying: null,
    });
  });

  it('falls back to top-level fields and a numeric code on a plain object', () => {
    expect(
      describeRevenueCatError({
        code: 10,
        message: 'Error performing request.',
        readableErrorCode: 'NETWORK_ERROR',
        underlyingErrorMessage: 'Unable to resolve host "api.revenuecat.com"',
      }),
    ).toEqual({
      code: '10',
      readableErrorCode: 'NETWORK_ERROR',
      underlyingErrorMessage: 'Unable to resolve host "api.revenuecat.com"',
      message: 'Error performing request.',
      underlying: null,
    });
  });

  it('prefers userInfo.readableErrorCode over the snake-case and top-level copies', () => {
    const details = describeRevenueCatError({
      code: '2',
      readableErrorCode: 'STALE',
      userInfo: { readableErrorCode: 'STORE_PROBLEM', readable_error_code: 'OLDER' },
    });
    expect(details.readableErrorCode).toBe('STORE_PROBLEM');
    expect(details.underlyingErrorMessage).toBeNull();
    expect(details.message).toBeNull();
  });

  it('reads the snake-case readable code when the camelCase one is missing', () => {
    expect(describeRevenueCatError({ userInfo: { readable_error_code: 'STORE_PROBLEM' } }).readableErrorCode).toBe(
      'STORE_PROBLEM',
    );
  });

  it('reads a nested underlying error with a numeric code and no userInfo', () => {
    expect(
      describeRevenueCatError({ userInfo: { NSUnderlyingError: { code: -1009, domain: 'NSURLErrorDomain' } } }).underlying,
    ).toEqual({ code: '-1009', readableErrorCode: null, domain: 'NSURLErrorDomain', message: null });
  });

  it('keeps only the message of a thrown string', () => {
    expect(describeRevenueCatError('store unreachable')).toEqual({
      code: null,
      readableErrorCode: null,
      underlyingErrorMessage: null,
      message: 'store unreachable',
      underlying: null,
    });
  });

  it.each([
    null,
    undefined,
    42,
    {},
    { code: {}, userInfo: 'x', underlyingErrorMessage: 5, readableErrorCode: 7 },
    { code: '', userInfo: null },
    { userInfo: { NSUnderlyingError: 'not a map' } },
    { userInfo: { NSUnderlyingError: { message: 'underlying error', userInfo: 3 } } },
  ])('returns all-null details for %p', (value) => {
    expect(describeRevenueCatError(value)).toEqual({
      code: null,
      readableErrorCode: null,
      underlyingErrorMessage: null,
      message: null,
      underlying: null,
    });
  });
});

describe('isPurchaseUserCancelled', () => {
  it('returns true when userCancelled is true', () => {
    expect(isPurchaseUserCancelled({ userCancelled: true })).toBe(true);
  });

  it('returns false when userCancelled is false', () => {
    expect(isPurchaseUserCancelled({ userCancelled: false })).toBe(false);
  });

  it('returns false for non-objects', () => {
    expect(isPurchaseUserCancelled(null)).toBe(false);
    expect(isPurchaseUserCancelled(undefined)).toBe(false);
    expect(isPurchaseUserCancelled('string')).toBe(false);
    expect(isPurchaseUserCancelled(42)).toBe(false);
  });

  it('returns false for objects without userCancelled', () => {
    expect(isPurchaseUserCancelled({})).toBe(false);
    expect(isPurchaseUserCancelled({ message: 'error' })).toBe(false);
  });

  it('returns true for truthy non-boolean userCancelled (Boolean coercion)', () => {
    expect(isPurchaseUserCancelled({ userCancelled: 'yes' })).toBe(true);
    expect(isPurchaseUserCancelled({ userCancelled: 1 })).toBe(true);
  });

  it('returns false for falsy non-boolean userCancelled', () => {
    expect(isPurchaseUserCancelled({ userCancelled: '' })).toBe(false);
    expect(isPurchaseUserCancelled({ userCancelled: 0 })).toBe(false);
  });

  it('handles RevenueCat error shape with nested userCancelled', () => {
    expect(isPurchaseUserCancelled({
      code: 'PURCHASE_CANCELLED',
      userCancelled: true,
      message: 'User cancelled the purchase',
    })).toBe(true);
  });
});

describe('isBillingNotAllowedError', () => {
  it('matches a plain RevenueCat error object (the real crash shape)', () => {
    // A plain-object rejection reached this guard in GOODPARTS-IOS-V; the
    // original instanceof-only check always returned false for it.
    expect(
      isBillingNotAllowedError({
        code: 'PURCHASE_NOT_ALLOWED_ERROR',
        message: 'The device or user is not allowed to make the purchase.',
      }),
    ).toBe(true);
  });

  it('matches an Error instance with the signature message', () => {
    expect(
      isBillingNotAllowedError(new Error('The device or user is not allowed to make the purchase.')),
    ).toBe(true);
  });

  it('matches a raw string (case-insensitive)', () => {
    expect(isBillingNotAllowedError('NOT ALLOWED TO MAKE THE PURCHASE')).toBe(true);
  });

  it('returns false for an unrelated Error', () => {
    expect(isBillingNotAllowedError(new Error('Network error'))).toBe(false);
  });

  it('returns false for an unrelated string', () => {
    expect(isBillingNotAllowedError('some other failure')).toBe(false);
  });

  it('returns false for a plain object without the signature message', () => {
    expect(isBillingNotAllowedError({ code: 'X', message: 'purchase succeeded' })).toBe(false);
  });

  it('returns false for objects without a string message and non-objects', () => {
    expect(isBillingNotAllowedError({ code: 'X' })).toBe(false);
    expect(isBillingNotAllowedError({ message: 42 })).toBe(false);
    expect(isBillingNotAllowedError(null)).toBe(false);
    expect(isBillingNotAllowedError(undefined)).toBe(false);
    expect(isBillingNotAllowedError(42)).toBe(false);
  });
});

describe('isRevenueCatConfigurationError', () => {
  it('matches the RevenueCat ConfigurationError shape (GOODPARTS-IOS-Y / -K)', () => {
    expect(
      isRevenueCatConfigurationError({
        code: 'CONFIGURATION_ERROR',
        message: 'There is an issue with your configuration. Check the underlying error for more details.',
      }),
    ).toBe(true);
  });

  it('matches an Error instance and is case-insensitive', () => {
    expect(
      isRevenueCatConfigurationError(new Error('THERE IS AN ISSUE WITH YOUR CONFIGURATION.')),
    ).toBe(true);
  });

  it('matches a raw string', () => {
    expect(
      isRevenueCatConfigurationError('there is an issue with your configuration'),
    ).toBe(true);
  });

  it('returns false for an unrelated error and non-message values', () => {
    expect(isRevenueCatConfigurationError(new Error('Network error'))).toBe(false);
    expect(isRevenueCatConfigurationError('some other failure')).toBe(false);
    expect(isRevenueCatConfigurationError({ code: 'X' })).toBe(false);
    expect(isRevenueCatConfigurationError(null)).toBe(false);
    expect(isRevenueCatConfigurationError(42)).toBe(false);
  });
});

describe('isLogOutAnonymousUserError', () => {
  const MESSAGE = 'LogOut was called but the current user is anonymous.';

  it('recognises the SDK refusing to log out an anonymous customer', () => {
    expect(isLogOutAnonymousUserError(Object.assign(new Error(MESSAGE), { code: '22' }))).toBe(true);
    expect(isLogOutAnonymousUserError({ code: 22, message: MESSAGE })).toBe(true);
  });

  it('rejects every other failure', () => {
    expect(isLogOutAnonymousUserError(Object.assign(new Error('Error performing request.'), { code: '10' }))).toBe(false);
    expect(isLogOutAnonymousUserError(new Error(MESSAGE))).toBe(false);
    expect(isLogOutAnonymousUserError(null)).toBe(false);
  });
});
