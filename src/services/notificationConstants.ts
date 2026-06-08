import type { NotificationBehavior } from 'expo-notifications';

export const DEFAULT_NOTIFICATION_BEHAVIOR: NotificationBehavior = {
  shouldShowAlert: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
  shouldShowBanner: true,
  shouldShowList: true,
};

export function buildNotificationHandler(
  _notification: { request: { content: unknown }; date: number },
): Promise<NotificationBehavior> {
  return Promise.resolve(DEFAULT_NOTIFICATION_BEHAVIOR);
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
