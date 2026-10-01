/**
 * The PostHog SDK's persisted send queues, and how to empty them.
 *
 * `reset()` does NOT empty them: @posthog/core keeps Queue, AiQueue, AiCaptureQueue and LogsQueue
 * on its keep list (PostHogCore.reset, 1.55.x), so events captured under the old distinct id stay
 * in AsyncStorage and go out on the next flush, however much later that is. Before an account
 * deletion that would recreate the PostHog person the deletion drain erases, long after the
 * settle window, with nothing left to register it again (GOO-867). The values are the SDK's
 * `PostHogPersistedProperty` strings; posthogQueues.test.ts pins them against the real enum.
 */
export const POSTHOG_PERSISTED_QUEUES = ['queue', 'ai_queue', 'ai_capture_queue', 'logs_queue'] as const;

export type PostHogPersistedQueue = (typeof POSTHOG_PERSISTED_QUEUES)[number];

export interface PostHogQueueStore {
  setPersistedProperty: (key: never, value: null) => void;
}

/** Empty every persisted send queue. Returns false if the SDK threw; never throws itself. */
export function dropPostHogQueues(client: PostHogQueueStore): boolean {
  let ok = true;
  for (const queue of POSTHOG_PERSISTED_QUEUES) {
    try {
      client.setPersistedProperty(queue as never, null);
    } catch {
      ok = false;
    }
  }
  return ok;
}
