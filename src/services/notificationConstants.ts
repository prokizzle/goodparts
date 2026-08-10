import type { NotificationBehavior } from 'expo-notifications';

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
    completedEntryId(data) ? COMPLETION_NOTIFICATION_BEHAVIOR : DEFAULT_NOTIFICATION_BEHAVIOR,
  );
}

function completedEntryId(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  return payload.outcome === 'completed' && typeof payload.entryId === 'string' && payload.entryId
    ? payload.entryId
    : null;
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
