import * as Notifications from 'expo-notifications';
import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { toError, isUnsupportedPushEnvironmentError, isTransientPushTokenServiceError } from '../utils/errors';
import { requireSupabaseSession } from '../supabase/config';
import { isNoSupabaseSession } from '../supabase/sessionRead';
import { registerPushToken } from '../supabase/journal';
import { duringPermissionPrompt } from './permissionPromptState';
import {
  pushPermissionAction,
  pushPlatform,
  type PushPermissionMode,
  type PushPermissionStatus,
  registrationToRemember,
  shouldRegisterPushToken,
  type LastRegistration,
} from './pushTokenRegistration';

/**
 * Where this install records its last SUCCESSFUL registration.
 *
 * AsyncStorage rather than the keychain adapter: an Expo push token is an address, not a
 * credential. Anyone holding it can send this device a notification, which is a nuisance
 * and not an account compromise — quite unlike the refresh token that moved in GOO-356.
 */
const PUSH_REGISTRATION_KEY = 'goodparts.pushRegistration';

/**
 * Mint this device's Expo push token, or null when it cannot or should not.
 *
 * `mode` defaults to `'if-granted'`: the launch path never shows the system permission
 * dialog (on Android 13+ that dialog used to appear over the splash on first launch,
 * ahead of onboarding's own ask — GOO-489). Pass `'request'` only from a surface the
 * user is looking at, and prefer letting that surface request the permission itself and
 * then call {@link syncPushTokenToServer}, which will find it granted.
 */
export async function registerForPushNotifications(
  mode: PushPermissionMode = 'if-granted',
): Promise<string | null> {
  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    const action = pushPermissionAction(existing as PushPermissionStatus, mode);
    if (action === 'skip') return null;
    if (action === 'request') {
      // Marked open so AppLockGate does not read Android's pause for the dialog as a leave (goodparts-81y).
      const { status } = await duringPermissionPrompt(() => Notifications.requestPermissionsAsync());
      if (status !== 'granted') return null;
    }

    const tokenData = await Notifications.getExpoPushTokenAsync();
    if (__DEV__) console.log('Expo push token:', tokenData.data);
    return tokenData.data;
  } catch (e) {
    // Android builds without an FCM `googleServicesFile` can't mint a push
    // token — `getExpoPushTokenAsync` throws "Default FirebaseApp is not
    // initialized". That's an expected config gap (local reminders still work),
    // not an actionable crash, so record it at warning level rather than
    // spamming the error stream on every launch (GOODPARTS-IOS-M).
    if (isUnsupportedPushEnvironmentError(e)) {
      Sentry.captureMessage('Push token unavailable: FCM not configured for this platform', {
        level: 'warning',
        tags: {
          module: 'notifications',
          phase: 'register',
          operation: 'push_token',
          flow: 'notifications',
        },
        // Keep the original message so a misclassification (or an upstream
        // wording change) is still diagnosable without re-raising to error.
        extra: { originalMessage: toError(e).message },
      });
      return null;
    }
    // A 5xx from Expo's token endpoint is their outage, not our bug (GOO-509
    // was a Gateway Timeout): warn, don't error — the next launch retries.
    if (isTransientPushTokenServiceError(e)) {
      Sentry.captureMessage('Push token unavailable: Expo token service transient failure', {
        level: 'warning',
        tags: {
          module: 'notifications',
          phase: 'register',
          operation: 'push_token',
          flow: 'notifications',
        },
        extra: { originalMessage: toError(e).message },
      });
      return null;
    }
    Sentry.captureException(toError(e), {
      tags: {
        module: 'notifications',
        phase: 'register',
        operation: 'push_token',
        flow: 'notifications',
      },
    });
    console.error('Failed to get push token:', e);
    return null;
  }
}

/**
 * Send this launch's push token to the server, if it is worth sending.
 *
 * Split from {@link registerForPushNotifications}, which only mints the token, because
 * the two fail for different reasons and only one of them is worth reporting: minting
 * fails on a config gap (no FCM) or a declined permission, both expected; sending fails
 * on a network or auth problem, which is not.
 *
 * Best-effort by contract. Every failure here costs a completion notification and
 * nothing else — the entry still processes, the in-app surfaces still update — so
 * nothing in this path may propagate into app startup.
 */
export async function syncPushTokenToServer(): Promise<void> {
  const platform = pushPlatform(Platform.OS);
  // Web and anything else cannot receive these. Not an error, and not worth a round trip.
  if (!platform) return;

  try {
    const token = await registerForPushNotifications();
    // No token means permission was declined or the platform cannot mint one. Return
    // before touching auth: there is nothing to send, so there is no reason to make the
    // session do any work on its account.
    if (!token) return;

    // requireSupabaseSession, not ensureSupabaseAuth: this runs on every return to the
    // foreground, including right after a sign-out, and must never be the thing that signs a
    // new anonymous user up (GOO-559). On a fresh install it still gets a uid, because it
    // waits for the bootstrap sign-in already in flight rather than skipping. When there is
    // genuinely no session it returns quietly, and the next foreground retries.
    let uid: string;
    try {
      uid = await requireSupabaseSession();
    } catch (e) {
      if (isNoSupabaseSession(e)) return;
      throw e;
    }
    const last = await readLastRegistration();
    if (!shouldRegisterPushToken(token, uid, last)) return;

    await registerPushToken(token, platform);
    // Written only after the call succeeds. Recording it optimistically would skip every
    // future attempt for a token the server never received, and the symptom — no
    // completion notifications, ever, on this install — is invisible from the client.
    await AsyncStorage.setItem(
      PUSH_REGISTRATION_KEY,
      JSON.stringify(registrationToRemember(token, uid)),
    );
  } catch (e) {
    // registerPushToken reads the session again after the awaits above, so a sign-out landing
    // in between surfaces here rather than at the first read. It is the same quiet no-op: the
    // next foreground retries (GOO-559).
    if (isNoSupabaseSession(e)) return;
    Sentry.captureException(toError(e), {
      tags: { module: 'notifications', flow: 'syncPushTokenToServer' },
    });
  }
}

/** The last registration this install completed, or nulls if there has never been one. */
async function readLastRegistration(): Promise<LastRegistration> {
  try {
    const raw = await AsyncStorage.getItem(PUSH_REGISTRATION_KEY);
    if (!raw) return { token: null, uid: null };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { token: null, uid: null };
    const { token, uid } = parsed as { token?: unknown; uid?: unknown };
    return {
      token: typeof token === 'string' ? token : null,
      uid: typeof uid === 'string' ? uid : null,
    };
  } catch {
    // Unreadable is indistinguishable from never-registered, and the safe reading is
    // "never" — a redundant RPC costs one round trip, a skipped one costs the feature.
    return { token: null, uid: null };
  }
}
