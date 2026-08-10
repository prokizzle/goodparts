import {
  COMPLETION_NOTIFICATION_BEHAVIOR,
  DEFAULT_NOTIFICATION_BEHAVIOR,
  buildNotificationHandler,
  entryNotificationId,
  pluckEntryUpdateData,
} from '../notificationConstants';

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

describe('buildNotificationHandler', () => {
  it('resolves with the default behavior for any notification', async () => {
    const result = await buildNotificationHandler({
      request: { content: { title: 'Test' }, trigger: null, identifier: '1' },
      date: Date.now(),
    } as any);
    expect(result).toEqual(DEFAULT_NOTIFICATION_BEHAVIOR);
  });

  it('suppresses the foreground banner for a completed entry', async () => {
    const result = await buildNotificationHandler({
      request: { content: { data: { entryId: 'entry-1', outcome: 'completed' } } },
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
