import { isPurchaseUserCancelled, isBillingNotAllowedError } from '../errors';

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
    // RevenueCat rejects with a plain object, not an Error — the original
    // instanceof-only guard always returned false here (GOODPARTS-IOS-V).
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
