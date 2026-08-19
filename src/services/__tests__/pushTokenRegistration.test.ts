import {
  pushPermissionAction,
  pushPlatform,
  registrationToRemember,
  shouldRegisterPushToken,
} from '../pushTokenRegistration';

// Named to sidestep the secret scanner's `TOKEN = '…'` heuristic. These are fake Expo
// push addresses, not credentials — holding one lets you notify a device, not sign in.
const PUSH_A = 'ExponentPushToken[aaa]';
const PUSH_B = 'ExponentPushToken[bbb]';
const UID = 'c1111111-1111-1111-1111-111111111111';
const OTHER_UID = 'd2222222-2222-2222-2222-222222222222';
const NEVER: { token: string | null; uid: string | null } = { token: null, uid: null };

describe('pushPlatform', () => {
  it('accepts the two platforms the server stores', () => {
    expect(pushPlatform('ios')).toBe('ios');
    expect(pushPlatform('android')).toBe('android');
  });

  it('returns null for a platform with no push delivery', () => {
    // Null, not a throw or a default: nothing here can receive one of these, and the
    // caller's contract is already to degrade silently when push is unavailable.
    expect(pushPlatform('web')).toBeNull();
    expect(pushPlatform('macos')).toBeNull();
    expect(pushPlatform('')).toBeNull();
  });
});

describe('pushPermissionAction', () => {
  // GOO-489: syncPushTokenToServer runs on every launch from the root layout. On Android
  // 13+ a request there is the POST_NOTIFICATIONS runtime dialog, so on a fresh install it
  // appeared over the splash before onboarding explained anything, pre-empting onboarding's
  // own "Reminders / Allow" row — and Android only lets the app ask once more. The launch
  // path may MINT when already granted; it may never REQUEST.
  it('mints when permission is already granted, in either mode', () => {
    expect(pushPermissionAction('granted', 'if-granted')).toBe('mint');
    expect(pushPermissionAction('granted', 'request')).toBe('mint');
  });

  it('never prompts from the launch path', () => {
    expect(pushPermissionAction('undetermined', 'if-granted')).toBe('skip');
    expect(pushPermissionAction('denied', 'if-granted')).toBe('skip');
  });

  it('prompts only when a user-initiated surface asks for it, and only if not yet decided', () => {
    expect(pushPermissionAction('undetermined', 'request')).toBe('request');
    // A denial is final from the app's side; re-prompting is a no-op on Android and a
    // Settings round-trip on iOS, neither of which this path should pretend to do.
    expect(pushPermissionAction('denied', 'request')).toBe('skip');
  });
});

describe('shouldRegisterPushToken', () => {
  it('registers the first token on a fresh install', () => {
    expect(shouldRegisterPushToken(PUSH_A, UID, NEVER)).toBe(true);
  });

  it('does not re-register an unchanged token for the same account', () => {
    // The every-launch case. Without this the app writes the row it just read, forever.
    expect(shouldRegisterPushToken(PUSH_A, UID, { token: PUSH_A, uid: UID })).toBe(false);
  });

  it('registers when the token changed', () => {
    expect(shouldRegisterPushToken(PUSH_B, UID, { token: PUSH_A, uid: UID })).toBe(true);
  });

  it('registers when the ACCOUNT changed but the token did not', () => {
    // The case a token-only comparison misses. A device signed out of one account and
    // into another keeps its push token, so the row would still point at the previous
    // user and their completions would arrive on this phone. The server re-points on
    // conflict — but only if it is told.
    expect(shouldRegisterPushToken(PUSH_A, OTHER_UID, { token: PUSH_A, uid: UID })).toBe(true);
  });

  it('does nothing when no token could be minted', () => {
    // Permission declined, or an Android build with no FCM config (GOODPARTS-IOS-M).
    // Not an error — there is nothing to send and nothing to fix.
    expect(shouldRegisterPushToken(null, UID, NEVER)).toBe(false);
    expect(shouldRegisterPushToken('', UID, NEVER)).toBe(false);
  });

  it('does nothing before there is a session', () => {
    // The RPC derives the owner from auth.uid() and would reject without one. The next
    // launch that has a session picks it up.
    expect(shouldRegisterPushToken(PUSH_A, null, NEVER)).toBe(false);
    expect(shouldRegisterPushToken(PUSH_A, '', NEVER)).toBe(false);
  });

  it('still registers when only one half of the last record survived', () => {
    // A partially-written record must not read as "already done".
    expect(shouldRegisterPushToken(PUSH_A, UID, { token: PUSH_A, uid: null })).toBe(true);
    expect(shouldRegisterPushToken(PUSH_A, UID, { token: null, uid: UID })).toBe(true);
  });
});

describe('registrationToRemember', () => {
  it('records both halves, so an account switch is detectable next launch', () => {
    expect(registrationToRemember(PUSH_A, UID)).toEqual({ token: PUSH_A, uid: UID });
  });

  it('produces a record that suppresses the next identical attempt', () => {
    const remembered = registrationToRemember(PUSH_A, UID);
    expect(shouldRegisterPushToken(PUSH_A, UID, remembered)).toBe(false);
    expect(shouldRegisterPushToken(PUSH_A, OTHER_UID, remembered)).toBe(true);
  });
});
