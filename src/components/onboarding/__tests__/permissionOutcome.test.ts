import {
  appLockState,
  grantState,
  isNotificationGranted,
  permissionFeedback,
  OPEN_SETTINGS_LABEL,
  PERMISSION_DENIED_MESSAGE,
  PERMISSION_FAILED_MESSAGE,
  RETRY_LABEL,
} from '../permissionOutcome';

describe('permissionFeedback', () => {
  it('points a denial at Settings', () => {
    expect(permissionFeedback('denied')).toEqual({
      message: PERMISSION_DENIED_MESSAGE,
      actionLabel: OPEN_SETTINGS_LABEL,
      action: 'openSettings',
    });
  });

  it('offers Retry after a failure', () => {
    expect(permissionFeedback('failed')).toEqual({
      message: PERMISSION_FAILED_MESSAGE,
      actionLabel: RETRY_LABEL,
      action: 'retry',
    });
  });

  it.each(['idle', 'granted', 'unavailable', undefined] as const)('says nothing for %s', (state) => {
    expect(permissionFeedback(state)).toBeNull();
  });
});

describe('grantState', () => {
  it('maps a grant and a denial', () => {
    expect(grantState(true)).toBe('granted');
    expect(grantState(false)).toBe('denied');
  });
});

describe('isNotificationGranted', () => {
  it('prefers the explicit granted flag', () => {
    expect(isNotificationGranted({ granted: false, status: 'granted' })).toBe(false);
    expect(isNotificationGranted({ granted: true })).toBe(true);
  });

  it('falls back to status when granted is absent', () => {
    expect(isNotificationGranted({ status: 'granted' })).toBe(true);
    expect(isNotificationGranted({ status: 'undetermined' })).toBe(false);
  });
});

describe('appLockState', () => {
  it('maps every biometric result', () => {
    expect(appLockState({ ok: true })).toBe('granted');
    expect(appLockState({ ok: false, reason: 'unavailable' })).toBe('unavailable');
    expect(appLockState({ ok: false, reason: 'declined' })).toBe('idle');
    expect(appLockState({ ok: false, reason: 'error', error: new Error('x') })).toBe('failed');
  });
});
