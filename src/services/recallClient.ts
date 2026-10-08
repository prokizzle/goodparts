/**
 * Asking the recall-answer edge function (GOO-788). The only I/O in grounded recall.
 *
 * The request carries the account the ask was started for (GOO-678's expected-caller header), so
 * a sign-in landing mid-ask cannot run it under another account's JWT. The call races a
 * RECALL_CLIENT_TIMEOUT_MS timer, longer than the function's own 22-second deadline, so the app
 * never gives up while the server is still composing (and billing); on timeout the request is
 * aborted.
 *
 * Every failure comes back as a failed fetch, never as an empty answer and never thrown. Nothing
 * here reports to Sentry or PostHog: the question and the answer stay out of both (decision 031).
 */

import { requireSupabaseSession, supabase } from '../supabase/config';
import { EXPECTED_CALLER_HEADER } from '../supabase/expectedCaller';
import type { RecallFetch } from './recallOutcome';
import { type RecallRequestBody, recallFetchFromInvoke } from './recallRequest';
import { requireCollectionGrant } from './collectionGrant';

/** How long the app waits for an answer: past the server's 22-second deadline. */
export const RECALL_CLIENT_TIMEOUT_MS = 30_000;

export class RecallTimeoutError extends Error {
  constructor() {
    super('recall-answer timed out');
    this.name = 'RecallTimeoutError';
  }
}

const TIMED_OUT = Symbol('timed out');

export async function askJournal(body: RecallRequestBody, expectedUid: string | null): Promise<RecallFetch> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // The question is journal text the server answers from the journal: never sent without the
    // collection grant (GOO-918). A refusal comes back as a failed fetch, like every other failure.
    await requireCollectionGrant(expectedUid);
    await requireSupabaseSession();
    const invoked = supabase.functions.invoke('recall-answer', {
      body,
      headers: expectedUid ? { [EXPECTED_CALLER_HEADER]: expectedUid } : {},
      signal: controller.signal,
    });
    const timedOut = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), RECALL_CLIENT_TIMEOUT_MS);
    });
    const result = await Promise.race([invoked, timedOut]);
    if (result === TIMED_OUT) {
      controller.abort();
      return { ok: false, error: new RecallTimeoutError() };
    }
    return recallFetchFromInvoke(result);
  } catch (error) {
    return { ok: false, error };
  } finally {
    clearTimeout(timer);
  }
}
