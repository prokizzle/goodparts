/**
 * Whether Supabase is answering this device at all (GOO-1160, GOO-1162).
 *
 * A launch from a Russian network on 2026-10-21 timed out its bootstrap and its session bind
 * although every request it sent reached Supabase and was answered in under half a second: the
 * answers never came back. Russian ISPs have throttled Cloudflare-fronted hosts since June 2025,
 * freezing each connection after about 16 KB, and supabase.co is behind Cloudflare. A longer
 * deadline cannot fix that; what the app can do is say so. Two timeouts with one cause filed as two
 * issues, under messages that read like a slow server, is what this module ends.
 *
 * The supabase client's fetch goes through `wrapFetch` (config.ts), so every request it makes
 * (auth, PostgREST, Functions, Storage) is counted. Realtime is a websocket and is not. React
 * Native's fetch is whatwg-fetch over XMLHttpRequest, which resolves on `onload`, once the whole
 * body is in, so a response counts only when it has fully arrived, never on its headers alone.
 *
 * "Requests sent, no response" means: a request sent after the last response arrived has waited
 * NO_RESPONSE_MIN_WAIT_MS or more, and nothing has answered since. A slow network keeps answering
 * something; an offline one fails its requests fast, so none stay waiting; a request that hung
 * before some later answer (a dropped socket the platform never times out) is behind that answer
 * and is not counted. What reads this way is a connection that takes requests and gives nothing
 * back, or a server that holds every request open: the client cannot tell those two apart, so the
 * copy that follows says "may".
 *
 * Module state, per process: nothing here is worth keeping across a launch.
 */

/** The Sentry tag key and the value both timeouts carry when nothing came back. */
export const NETWORK_REACHABILITY_TAG = 'network_reachability';
export const REQUESTS_SENT_NO_RESPONSE = 'requests_sent_no_response';

/**
 * One fingerprint for every event this cause produces, the bootstrap's and the bind's, so one cause
 * makes one Sentry issue whichever deadline fires first.
 */
export const SUPABASE_UNREACHABLE_FINGERPRINT: readonly string[] = ['supabase-unreachable', REQUESTS_SENT_NO_RESPONSE];

/** Consecutive no-response bootstraps after which home says the network may be the problem. */
export const UNREACHABLE_COPY_STREAK = 2;

/**
 * How long a request must wait unanswered to count. Short of both deadlines (15 s, 20 s), and long
 * enough that requests a bootstrap sent a moment before its deadline do not count on their own.
 */
export const NO_RESPONSE_MIN_WAIT_MS = 5_000;

/**
 * What the feed says then, in place of "Couldn't reach your journal". True to what the app can
 * know: the requests left and nothing came back. That is most often a network blocking the way,
 * but a server holding requests open looks the same from here, so it says "may" and blames no one.
 * It still ends in the retry the prompt's tap offers, since networks change.
 */
export const SUPABASE_UNREACHABLE_ERROR_TEXT =
  "We can't reach GoodParts right now. Your network may be blocking it. Tap to try again.";

/**
 * How a bootstrap ended, for the streak: 'unreachable' is a deadline with requests sent and no
 * response; 'failed' is any other failure; 'loaded' is a bootstrap whose load landed.
 */
export type BootstrapOutcome = 'loaded' | 'failed' | 'unreachable';

type Fetch = typeof fetch;

export interface SupabaseReachability {
  /** `inner` is read at call time, so a fetch swapped in later (a test's) is the one used. */
  wrapFetch(inner: () => Fetch): Fetch;
  /** True while a request sent after the last response has waited NO_RESPONSE_MIN_WAIT_MS unanswered. */
  requestsSentNoResponse(): boolean;
  /**
   * Records a bootstrap's end, or a journal load that landed ('loaded'), and returns how many
   * no-response bootstraps ran in a row.
   */
  recordBootstrap(outcome: BootstrapOutcome): number;
  /** Whether the latest bootstrap to end was a no-response deadline. */
  lastBootstrapUnreachable(): boolean;
}

export function createSupabaseReachability(now: () => number = () => Date.now()): SupabaseReachability {
  /**
   * Requests and responses take numbers from one counter, in the order they happen, so "sent after
   * the last response" is exact. The clock cannot say it: a response and the request sent straight
   * after it can share a millisecond, and that request would then never count however long it hung.
   * Timestamps are kept only for the minimum wait.
   */
  let order = 0;
  /** Each waiting request's start time, keyed by its number in `order`. */
  const waiting = new Map<number, number>();
  let lastResponseOrder = 0;
  let streak = 0;

  return {
    wrapFetch: (inner) => async (input, init) => {
      const request = ++order;
      waiting.set(request, now());
      try {
        const response = await inner()(input, init);
        // Any status counts: a 500 still proves the bytes come back.
        lastResponseOrder = ++order;
        return response;
      } finally {
        waiting.delete(request);
      }
    },
    requestsSentNoResponse: () => {
      const at = now();
      for (const [request, sentAt] of waiting) {
        if (request > lastResponseOrder && at - sentAt >= NO_RESPONSE_MIN_WAIT_MS) return true;
      }
      return false;
    },
    recordBootstrap: (outcome) => {
      streak = outcome === 'unreachable' ? streak + 1 : 0;
      return streak;
    },
    lastBootstrapUnreachable: () => streak > 0,
  };
}

/** The one tracker the supabase client's fetch reports to (config.ts). */
export const supabaseReachability = createSupabaseReachability();
