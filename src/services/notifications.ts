import * as Notifications from 'expo-notifications';
import * as Sentry from '@sentry/react-native';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { getReminders, buildWeeklyTriggers, type ReminderPrefs } from './reminderPreferences';
import {
  toError,
  isUnsupportedPushEnvironmentError,
  isTransientPushTokenServiceError,
} from '../utils/errors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireSupabaseSession, USE_SUPABASE } from '../supabase/config';
import { isNoSupabaseSession } from '../supabase/sessionRead';
import { registerPushToken } from '../supabase/journal';
import {
  pushPermissionAction,
  pushPlatform,
  type PushPermissionMode,
  type PushPermissionStatus,
  registrationToRemember,
  shouldRegisterPushToken,
  type LastRegistration,
} from './pushTokenRegistration';
import {
  ANDROID_NOTIFICATION_CHANNEL,
  REMINDER_KIND,
  buildNotificationHandler,
  buildReminderRequest,
  pluckEntryUpdateData,
} from './notificationConstants';
import { entryPushTapFromResponse, type EntryPushTap } from './entryPushTapRoute';

/**
 * Where this install records its last SUCCESSFUL registration.
 *
 * AsyncStorage rather than the keychain adapter: an Expo push token is an address, not a
 * credential. Anyone holding it can send this device a notification, which is a nuisance
 * and not an account compromise — quite unlike the refresh token that moved in GOO-356.
 */
const PUSH_REGISTRATION_KEY = 'goodparts.pushRegistration';

const SILENT_PUSH_TASK = 'SILENT_PUSH_TASK';
const ENTRY_PROCESSING_TASK = 'ENTRY_PROCESSING_TASK';


TaskManager.defineTask(SILENT_PUSH_TASK, async ({ data, error }) => {
  try {
    if (error) {
      Sentry.captureException(
        error instanceof Error ? error : new Error(String(error)),
        {
          tags: {
            module: 'notifications',
            phase: 'task',
            operation: 'silent_push_error',
            flow: 'silentPushTask',
          },
        }
      );
      return;
    }
    if (__DEV__) console.log('Silent push received:', data);
    // The cloud function sends { type: 'entry_updated', entryId: '...' }
    if (pluckEntryUpdateData(data)) {
      // Reload entries from Firestore to get updated analysis
      const { useJournalStore } = await import('../store/journalStore');
      await useJournalStore.getState().loadAll();
    }
  } catch (e) {
    Sentry.captureException(e, {
      tags: {
        module: 'notifications',
        phase: 'task',
        operation: 'silent_push_handler',
        flow: 'silentPushTask',
      },
    });
  }
});

TaskManager.defineTask(ENTRY_PROCESSING_TASK, async ({ data, error }) => {
  try {
    if (error) {
      Sentry.captureException(
        error instanceof Error ? error : new Error(String(error)),
        {
          tags: {
            module: 'notifications',
            phase: 'task',
            operation: 'entry_processing_error',
            flow: 'entryProcessingTask',
          },
        }
      );
      return;
    }
    if (__DEV__) console.log('Background entry processing triggered');
    const { useJournalStore } = await import('../store/journalStore');
    await useJournalStore.getState().loadAll();
  } catch (e) {
    Sentry.captureException(e, {
      tags: {
        module: 'notifications',
        phase: 'task',
        operation: 'entry_processing_handler',
        flow: 'entryProcessingTask',
      },
    });
  }
});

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
      const { status } = await Notifications.requestPermissionsAsync();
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

export async function setupNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: buildNotificationHandler,
  });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(ANDROID_NOTIFICATION_CHANNEL.id, {
      name: ANDROID_NOTIFICATION_CHANNEL.name,
      importance: Notifications.AndroidImportance.MAX,
    });
  }
}

/**
 * Route both a cold-start notification and later notification taps through one parser.
 * An entry push either names its entry (legacy) or, since GOO-866, only its outcome; see
 * `entryPushTapRoute.ts` for how the latter picks an entry.
 */
export function observeEntryNotificationResponses(onTap: (tap: EntryPushTap) => void): () => void {
  const handle = (response: Notifications.NotificationResponse | null) => {
    const tap = entryPushTapFromResponse(response);
    if (!tap) return;
    onTap(tap);
    Notifications.clearLastNotificationResponse();
  };
  handle(Notifications.getLastNotificationResponse());
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}

// expo-notifications has no native "these weekdays" trigger, so a recurring
// reminder is N weekly triggers (one per selected day). They all carry the same
// REMINDER_KIND so we can clear the whole set before rescheduling.
export async function cancelReminders(): Promise<void> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((n) => (n.content.data as { kind?: string } | undefined)?.kind === REMINDER_KIND)
        .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    );
  } catch (e) {
    Sentry.captureException(e, {
      tags: { module: 'notifications', phase: 'reminders', operation: 'cancel', flow: 'reminders' },
    });
  }
}

/**
 * Returns whether the requested schedule is now in force — true when the
 * triggers were registered, and true for disabled prefs, where "nothing
 * scheduled" IS the requested state.
 *
 * It reports rather than throws because callers here are fire-and-forget, but a
 * caller that paints a confirmation needs to know: this function captures its
 * own exceptions, so without a return value a total scheduling failure is
 * indistinguishable from success, and onboarding would show a green check over
 * notifications that will never arrive.
 */
export async function scheduleReminders(prefs: ReminderPrefs): Promise<boolean> {
  await cancelReminders();
  if (!prefs.enabled) return true;
  try {
    const triggers = buildWeeklyTriggers(prefs);
    await Promise.all(
      triggers.map((t) => Notifications.scheduleNotificationAsync(buildReminderRequest(t))),
    );
    return true;
  } catch (e) {
    Sentry.captureException(e, {
      tags: { module: 'notifications', phase: 'reminders', operation: 'schedule', flow: 'reminders' },
    });
    return false;
  }
}

// Called on app boot to re-apply the user's saved reminder schedule.
export async function restoreScheduledReminders(): Promise<void> {
  const prefs = await getReminders();
  if (prefs.enabled) await scheduleReminders(prefs);
  // Clear any schedule left over from a previous run where reminders were on.
  else await cancelReminders();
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
  if (!USE_SUPABASE) return;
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
