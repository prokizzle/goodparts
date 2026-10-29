import {
  ANDROID_NOTIFICATION_CHANNEL,
  COMPLETION_NOTIFICATION_BEHAVIOR,
  DEFAULT_NOTIFICATION_BEHAVIOR,
  REMINDER_KIND,
  SECURITY_NOTICE_PUSH_KIND,
  isSecurityNoticePush,
  buildNotificationHandler,
  buildReminderRequest,
  entryNotificationId,
  pluckEntryUpdateData,
} from '../notificationConstants';

describe('ANDROID_NOTIFICATION_CHANNEL', () => {
  // The channel is created at setup but, before GOO-486, nothing referenced it: reminders
  // were scheduled without a channelId and the worker's push payload carried none, so every
  // notification landed in expo-notifications' auto-created "Miscellaneous" channel — the
  // name users saw in Android settings. The id is shared with app.json's
  // expo-notifications `defaultChannel` (pinned in expoConfigContract) and the worker.
  it('is the channel the app, the plugin default and the worker all name', () => {
    expect(ANDROID_NOTIFICATION_CHANNEL.id).toBe('default');
    expect(ANDROID_NOTIFICATION_CHANNEL.name).toBe('GoodParts');
  });
});

describe('SECURITY_NOTICE_PUSH_KIND', () => {
  it('is the kind the worker sends (backend/worker/src/notice-push.ts NOTICE_PUSH_DATA)', () => {
    expect(SECURITY_NOTICE_PUSH_KIND).toBe('security_notice');
    expect(SECURITY_NOTICE_PUSH_KIND).not.toBe(REMINDER_KIND);
  });

  it('names no entry', () => {
    expect(entryNotificationId({ kind: SECURITY_NOTICE_PUSH_KIND })).toBeNull();
    expect(pluckEntryUpdateData({ kind: SECURITY_NOTICE_PUSH_KIND })).toBeNull();
  });
});

describe('buildReminderRequest', () => {
  const trigger = { weekday: 2, hour: 9, minute: 30 };

  it('routes the reminder to the GoodParts channel on Android', () => {
    const request = buildReminderRequest(trigger);
    // 'weekly' is SchedulableTriggerInputTypes.WEEKLY's value (a public, stable string
    // enum); the constants file spells the literal rather than importing the enum so it
    // stays bridge-free — see the comment there.
    expect(request.trigger).toMatchObject({
      type: 'weekly',
      weekday: 2,
      hour: 9,
      minute: 30,
      channelId: ANDROID_NOTIFICATION_CHANNEL.id,
    });
  });

  it('tags the content so cancelReminders can find exactly these', () => {
    expect(buildReminderRequest(trigger).content.data).toEqual({ kind: REMINDER_KIND });
    expect(REMINDER_KIND).toBe('goodparts-reminder');
  });

  it('carries fixed, non-clinical copy with no user content', () => {
    const { content } = buildReminderRequest(trigger);
    expect(content.title).toBe('A moment with your parts');
    expect(content.body).toMatch(/check in with how you.re feeling/i);
  });
});

describe('DEFAULT_NOTIFICATION_BEHAVIOR', () => {
  it('shows alerts and sounds, but not badges', () => {
    expect(DEFAULT_NOTIFICATION_BEHAVIOR.shouldShowAlert).toBe(true);
    expect(DEFAULT_NOTIFICATION_BEHAVIOR.shouldPlaySound).toBe(true);
    expect(DEFAULT_NOTIFICATION_BEHAVIOR.shouldSetBadge).toBe(false);
  });

  it('shows banners and list items', () => {
    expect(DEFAULT_NOTIFICATION_BEHAVIOR.shouldShowBanner).toBe(true);
    expect(DEFAULT_NOTIFICATION_BEHAVIOR.shouldShowList).toBe(true);
  });
});

// SDK 58 (GOO-466): expo-notifications shows a notification that arrives while the app is open
// unless the handler says otherwise. Pin both answers by value, so the upgrade changes neither.
describe('foreground presentation', () => {
  it('shows a reminder or a failure as a banner, in the list, with sound', () => {
    expect(DEFAULT_NOTIFICATION_BEHAVIOR).toEqual({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    });
  });

  it('shows nothing for a completion push', () => {
    expect(COMPLETION_NOTIFICATION_BEHAVIOR).toEqual({
      shouldShowAlert: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: false,
      shouldShowList: false,
    });
  });
});

describe('buildNotificationHandler', () => {
  it('resolves with the default behavior for any notification', async () => {
    const result = await buildNotificationHandler({
      request: { content: { title: 'Test' }, trigger: null, identifier: '1' },
      date: Date.now(),
    } as any);
    expect(result).toEqual(DEFAULT_NOTIFICATION_BEHAVIOR);
  });

  it('shows a security notice push in the foreground like any other (GOO-920)', async () => {
    const result = await buildNotificationHandler({
      request: { content: { data: { kind: SECURITY_NOTICE_PUSH_KIND } } },
      date: Date.now(),
    });
    expect(result).toEqual(DEFAULT_NOTIFICATION_BEHAVIOR);
  });

  it('suppresses the foreground banner for a completed entry', async () => {
    const result = await buildNotificationHandler({
      request: { content: { data: { entryId: 'entry-1', outcome: 'completed' } } },
      date: Date.now(),
    });
    expect(result).toEqual(COMPLETION_NOTIFICATION_BEHAVIOR);
  });

  it('suppresses the foreground banner for a completion push that names no entry (GOO-866)', async () => {
    const result = await buildNotificationHandler({
      request: { content: { data: { outcome: 'completed' } } },
      date: Date.now(),
    });
    expect(result).toEqual(COMPLETION_NOTIFICATION_BEHAVIOR);
  });

  it('keeps failed entry and reminder notifications visible', async () => {
    await expect(buildNotificationHandler({
      request: { content: { data: { entryId: 'entry-1', outcome: 'failed' } } },
      date: Date.now(),
    })).resolves.toEqual(DEFAULT_NOTIFICATION_BEHAVIOR);
    await expect(buildNotificationHandler({
      request: { content: { data: { kind: 'goodparts-reminder' } } },
      date: Date.now(),
    })).resolves.toEqual(DEFAULT_NOTIFICATION_BEHAVIOR);
    await expect(buildNotificationHandler({
      request: { content: { data: { outcome: 'failed' } } },
      date: Date.now(),
    })).resolves.toEqual(DEFAULT_NOTIFICATION_BEHAVIOR);
  });
});

describe('entryNotificationId', () => {
  it('accepts completed, failed, and legacy entry payloads', () => {
    expect(entryNotificationId({ entryId: 'one', outcome: 'completed' })).toBe('one');
    expect(entryNotificationId({ entryId: 'two', outcome: 'failed' })).toBe('two');
    expect(entryNotificationId({ type: 'entry_updated', entryId: 'three' })).toBe('three');
  });

  it('rejects missing ids and unrelated payloads', () => {
    expect(entryNotificationId({ outcome: 'completed' })).toBe(null);
    expect(entryNotificationId({ entryId: '', outcome: 'completed' })).toBe(null);
    expect(entryNotificationId({ entryId: 'one', outcome: 'other' })).toBe(null);
    expect(entryNotificationId(null)).toBe(null);
  });
});

describe('pluckEntryUpdateData', () => {
  it('returns the parsed payload for entry_updated type', () => {
    expect(pluckEntryUpdateData({ type: 'entry_updated', entryId: 'abc123' }))
      .toEqual({ type: 'entry_updated', entryId: 'abc123' });
  });

  it('casts numeric entryId to string', () => {
    expect(pluckEntryUpdateData({ type: 'entry_updated', entryId: 42 }))
      .toEqual({ type: 'entry_updated', entryId: '42' });
  });

  it('defaults missing entryId to empty string', () => {
    expect(pluckEntryUpdateData({ type: 'entry_updated' }))
      .toEqual({ type: 'entry_updated', entryId: '' });
  });

  it('returns null for non-entry_updated types', () => {
    expect(pluckEntryUpdateData({ type: 'digest' })).toBe(null);
  });

  it('returns null for non-objects', () => {
    expect(pluckEntryUpdateData(null)).toBe(null);
    expect(pluckEntryUpdateData(undefined)).toBe(null);
    expect(pluckEntryUpdateData('string')).toBe(null);
    expect(pluckEntryUpdateData(42)).toBe(null);
  });

  it('returns null for objects without type', () => {
    expect(pluckEntryUpdateData({ entryId: 'abc' })).toBe(null);
  });
});

describe('isSecurityNoticePush (GOO-920)', () => {
  it('knows the notice push by its kind, and nothing else', () => {
    expect(isSecurityNoticePush({ kind: SECURITY_NOTICE_PUSH_KIND })).toBe(true);
    expect(isSecurityNoticePush({ kind: REMINDER_KIND })).toBe(false);
    expect(isSecurityNoticePush({ outcome: 'completed' })).toBe(false);
    expect(isSecurityNoticePush(null)).toBe(false);
    expect(isSecurityNoticePush('security_notice')).toBe(false);
  });
});
