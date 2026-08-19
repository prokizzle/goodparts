/**
 * Whether the push token needs sending to the server, and what to call this platform.
 *
 * `registerForPushNotifications()` mints a token on every launch and, until now, threw
 * it away — so nothing server-side could reach a device and a pipeline finishing minutes
 * after the user closed the app finished silently (GOO-355).
 *
 * Keeping it means an RPC, and an RPC on every launch is the wrong default: the token is
 * stable across launches, so almost every one of those calls would write the row it just
 * read. This decides when the call is actually worth making. Pure, so the conditions are
 * testable without a device — the I/O lives in `notifications.ts`.
 */

/** Platforms the server accepts. Anything else has no push story and is not an error. */
export type PushPlatform = 'ios' | 'android';

/**
 * Normalize `Platform.OS`, or null when this platform has no push delivery.
 *
 * Null rather than a throw or a default. Expo runs on web and there are other values in
 * the union; none of them can receive one of these notifications, and the caller's
 * contract is already "degrade silently when push is unavailable" — the same contract
 * that covers a user who declined permission, or an Android build without FCM config.
 */
export function pushPlatform(os: string): PushPlatform | null {
  return os === 'ios' || os === 'android' ? os : null;
}

export type PushPermissionMode = 'if-granted' | 'request';
export type PushPermissionAction = 'mint' | 'request' | 'skip';
/** expo-notifications' PermissionStatus values, as strings so the helper stays import-free. */
export type PushPermissionStatus = 'granted' | 'denied' | 'undetermined';

/**
 * Whether the token path may mint, must first ask, or has nothing to do.
 *
 * `syncPushTokenToServer` runs on every launch from the root layout. On Android 13+ a
 * permission request there is the POST_NOTIFICATIONS runtime dialog, so on a fresh
 * install it appeared over the splash before onboarding explained anything and
 * pre-empted onboarding's own "Reminders / Allow" row — and Android only lets the app
 * ask once more (GOO-489). So the launch path runs in `'if-granted'` mode and may never
 * prompt; only a user-initiated surface (onboarding, a Settings toggle) passes
 * `'request'`, and even then only an undecided permission is worth asking for — a denial
 * is final from the app's side on Android and a Settings round-trip on iOS.
 */
export function pushPermissionAction(
  existingStatus: PushPermissionStatus,
  mode: PushPermissionMode,
): PushPermissionAction {
  if (existingStatus === 'granted') return 'mint';
  if (mode === 'request' && existingStatus === 'undetermined') return 'request';
  return 'skip';
}

/** What the last successful registration recorded, or nulls if there has never been one. */
export interface LastRegistration {
  token: string | null;
  uid: string | null;
}

/**
 * Whether to send this token to the server now.
 *
 * Registers when the token is new OR the account is — the second is the case that would
 * otherwise be missed. A device signed out of one account and into another keeps its push
 * token, so a token-only comparison would skip the call and leave the row pointing at the
 * previous user. The server re-points on conflict, but only if it is told.
 *
 * A null token is never an error to report: it is what `registerForPushNotifications()
 * returns when permission was declined or the platform cannot mint one (an Android build
 * with no FCM config, GOODPARTS-IOS-M). There is nothing to send and nothing to fix.
 */
export function shouldRegisterPushToken(
  token: string | null,
  uid: string | null,
  last: LastRegistration,
): boolean {
  if (token === null || token === '') return false;
  // No uid means no session to attach the token to; the RPC derives the owner from
  // auth.uid() and would reject. The next launch with a session picks it up.
  if (uid === null || uid === '') return false;
  return token !== last.token || uid !== last.uid;
}

/**
 * What to remember after a SUCCESSFUL registration.
 *
 * Separate from the decision so a failed call cannot record itself as done. Recording
 * optimistically would skip every future attempt for a token the server never received,
 * and the symptom — no completion notifications, ever, on that install — is invisible
 * from the client.
 */
export function registrationToRemember(token: string, uid: string): LastRegistration {
  return { token, uid };
}
