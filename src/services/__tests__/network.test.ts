import { isOnline } from '../network';

describe('isOnline', () => {
  it('is online when connected and internet is reachable', () => {
    expect(isOnline({ isConnected: true, isInternetReachable: true })).toBe(true);
  });

  it('is offline when explicitly disconnected', () => {
    expect(isOnline({ isConnected: false, isInternetReachable: false })).toBe(false);
  });

  it('is offline when connected but internet is not reachable', () => {
    expect(isOnline({ isConnected: true, isInternetReachable: false })).toBe(false);
  });

  it('treats unknown (null/undefined) reachability as online (avoid false offline)', () => {
    expect(isOnline({ isConnected: true, isInternetReachable: null })).toBe(true);
    expect(isOnline({ isConnected: true })).toBe(true);
    expect(isOnline({})).toBe(true);
  });

  it('is offline when disconnected even if reachability is unknown', () => {
    expect(isOnline({ isConnected: false })).toBe(false);
  });
});
