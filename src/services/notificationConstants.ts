import type {
  NotificationBehavior,
  NotificationRequestInput,
  SchedulableTriggerInputTypes,
} from 'expo-notifications';

// The string enum's value, without importing the enum: the package root pulls the native
// bridge (and, under Jest, expo-notifications' Expo Go push warning) into what is otherwise
// a pure, fully-covered constants file, and `expo-notifications/build/...` is an internal
// path. `SchedulableTriggerInputTypes.WEEKLY === 'weekly'` is pinned by the test.
const WEEKLY_TRIGGER = 'weekly' as SchedulableTriggerInputTypes.WEEKLY;

/**
 * The one Android notification channel this app uses. Created at setup with this name
 * and importance; every local reminder names it in its trigger and the worker names it
 * in the push payload, and app.json's expo-notifications `defaultChannel` points at it
 * too, so nothing falls through to the auto-created "Miscellaneous" channel that Android
 * settings would otherwise show (GOO-486).
 */
export const ANDROID_NOTIFICATION_CHANNEL = { id: 'default', name: 'GoodParts' } as const;

/**
 * Tags the local notifications this app schedules as daily-practice reminders so
 * cancelReminders can find and clear exactly those without touching push.
 */
export const REMINDER_KIND = 'goodparts-reminder';

/**
 * The data kind of the worker's security notice push (GOO-920, backend/worker/src/notice-push.ts).
 * It carries no `outcome`, `entryId` or `type`, so no tap route reads it, on this bundle or an
 * older one: a tap opens the app, which reads the live notice on every return to the foreground
 * (useSecurityNotice) and shows its banner. The foreground handler shows it like a reminder, and
 * since the push arrives or is tapped with the app already open there, useSecurityNotice also reads
 * the notice again on it (isSecurityNoticePush).
 */
export const SECURITY_NOTICE_PUSH_KIND = 'security_notice';

/** Whether a notification's data is the security notice push: the in-app banner reads it again. */
export function isSecurityNoticePush(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { kind?: unknown }).kind === SECURITY_NOTICE_PUSH_KIND;
}

export interface WeeklyReminderTrigger {
  weekday: number;
  hour: number;
  minute: number;
}

/** The reminder notification, copy and routing included, for one weekly slot. */
export function buildReminderRequest(trigger: WeeklyReminderTrigger): NotificationRequestInput {
  return {
    content: {
      title: 'A moment with your parts',
      body: 'Take a breath and check in with how you’re feeling.',
      data: { kind: REMINDER_KIND },
    },
    trigger: {
      type: WEEKLY_TRIGGER,
      weekday: trigger.weekday,
      hour: trigger.hour,
      minute: trigger.minute,
      channelId: ANDROID_NOTIFICATION_CHANNEL.id,
    },
  };
}

export const DEFAULT_NOTIFICATION_BEHAVIOR: NotificationBehavior = {
  shouldShowAlert: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
  shouldShowBanner: true,
  shouldShowList: true,
};

export const COMPLETION_NOTIFICATION_BEHAVIOR: NotificationBehavior = {
  shouldShowAlert: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
  shouldShowBanner: false,
  shouldShowList: false,
};

export function buildNotificationHandler(
  _notification: { request: { content: unknown }; date: number },
): Promise<NotificationBehavior> {
  const content = _notification.request.content;
  const data = content && typeof content === 'object' && 'data' in content
    ? (content as { data: unknown }).data
    : null;
  return Promise.resolve(
    isCompletionPush(data) ? COMPLETION_NOTIFICATION_BEHAVIOR : DEFAULT_NOTIFICATION_BEHAVIOR,
  );
}

/**
 * A worker completion push, with or without an entry id. Since GOO-866 the push names no
 * entry (Expo relays it and has no US-state processor terms), so the outcome alone decides.
 */
function isCompletionPush(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  return (data as Record<string, unknown>).outcome === 'completed';
}

export function entryNotificationId(data: unknown): string | null {
  const legacy = pluckEntryUpdateData(data);
  if (legacy?.entryId) return legacy.entryId;
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  const validOutcome = payload.outcome === 'completed' || payload.outcome === 'failed';
  return validOutcome && typeof payload.entryId === 'string' && payload.entryId
    ? payload.entryId
    : null;
}

/**
 * Shape-match a silent-push data payload for entry-update notifications.
 * Returns the parsed payload or null for unrecognised shapes.
 */
export function pluckEntryUpdateData(
  data: unknown,
): { type: 'entry_updated'; entryId: string } | null {
  if (data && typeof data === 'object' && 'type' in data) {
    const d = data as Record<string, unknown>;
    if (d.type === 'entry_updated') {
      return { type: 'entry_updated', entryId: String(d.entryId ?? '') };
    }
  }
  return null;
}
