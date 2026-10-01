import { PostHogCore, PostHogPersistedProperty } from '@posthog/core';
import type { PostHogFetchOptions, PostHogFetchResponse } from '@posthog/core';
import { dropPostHogQueues, POSTHOG_PERSISTED_QUEUES } from '../posthogQueues';

/** The real PostHogCore over an in-memory store: what reset() keeps is the SDK's, not a mock's. */
class MemoryPostHog extends PostHogCore {
  readonly store = new Map<string, unknown>();

  constructor() {
    super('test-key', { host: 'https://example.invalid', flushAt: 1000, disableRemoteFeatureFlags: true, preloadFeatureFlags: false });
  }

  fetch(_url: string, _options: PostHogFetchOptions): Promise<PostHogFetchResponse> {
    return new Promise(() => {});
  }
  getLibraryId(): string {
    return 'test';
  }
  getLibraryVersion(): string {
    return '0.0.0';
  }
  getCustomUserAgent(): string {
    return 'test';
  }
  getPersistedProperty<T>(key: PostHogPersistedProperty): T | undefined {
    return this.store.get(key) as T | undefined;
  }
  setPersistedProperty<T>(key: PostHogPersistedProperty, value: T | null): void {
    if (value === null) this.store.delete(key);
    else this.store.set(key, value);
  }
}

function queuedEvents(client: MemoryPostHog): unknown[] {
  return (client.getPersistedProperty<unknown[]>(PostHogPersistedProperty.Queue) ?? []) as unknown[];
}

describe('dropPostHogQueues', () => {
  it('names exactly the queues the SDK keeps across reset()', () => {
    expect([...POSTHOG_PERSISTED_QUEUES].sort()).toEqual(
      [
        PostHogPersistedProperty.Queue,
        PostHogPersistedProperty.AiQueue,
        PostHogPersistedProperty.AiCaptureQueue,
        PostHogPersistedProperty.LogsQueue,
      ].sort(),
    );
  });

  it('empties the event queue that the real reset() leaves behind', () => {
    const client = new MemoryPostHog();
    client.identify('analytics-id-of-the-deleted-account');
    client.capture('app opened');
    expect(queuedEvents(client).length).toBeGreaterThan(0);

    client.reset();
    expect(queuedEvents(client).length).toBeGreaterThan(0);

    expect(dropPostHogQueues(client)).toBe(true);
    expect(queuedEvents(client)).toEqual([]);
    for (const queue of POSTHOG_PERSISTED_QUEUES) expect(client.store.has(queue)).toBe(false);
  });

  it('keeps going and reports false when the store throws', () => {
    const setPersistedProperty = jest.fn((key: string) => {
      if (key === 'queue') throw new Error('storage full');
    });

    expect(dropPostHogQueues({ setPersistedProperty })).toBe(false);
    expect(setPersistedProperty).toHaveBeenCalledTimes(POSTHOG_PERSISTED_QUEUES.length);
  });
});
