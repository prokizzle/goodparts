import { isPurchaseUserCancelled } from '../errors';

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
