import { isAuthAlreadyInitialized } from '../authHelpers';

describe('isAuthAlreadyInitialized', () => {
  it('returns true for the exact Firebase error', () => {
    expect(isAuthAlreadyInitialized({ code: 'auth/already-initialized' })).toBe(true);
  });

  it('returns false for other Firebase errors', () => {
    expect(isAuthAlreadyInitialized({ code: 'auth/network-request-failed' })).toBe(false);
  });

  it('returns false for non-objects', () => {
    expect(isAuthAlreadyInitialized(null)).toBe(false);
    expect(isAuthAlreadyInitialized(undefined)).toBe(false);
    expect(isAuthAlreadyInitialized(42)).toBe(false);
    expect(isAuthAlreadyInitialized('error')).toBe(false);
    expect(isAuthAlreadyInitialized(true)).toBe(false);
  });

  it('returns false for objects without code', () => {
    expect(isAuthAlreadyInitialized({})).toBe(false);
    expect(isAuthAlreadyInitialized({ message: 'failed' })).toBe(false);
  });

  it('returns false for objects where code is not a string', () => {
    expect(isAuthAlreadyInitialized({ code: 42 })).toBe(false);
    expect(isAuthAlreadyInitialized({ code: null })).toBe(false);
  });

  it('handles Error instances', () => {
    expect(isAuthAlreadyInitialized(new Error('any'))).toBe(false);
  });
});
