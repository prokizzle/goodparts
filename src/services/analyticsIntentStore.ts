/**
 * Where the device keeps its unsent analytics consent answers (GOO-969): one AsyncStorage record,
 * read-modify-written one change at a time. The rules are pure, in analyticsIntentState.ts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  EMPTY_ANALYTICS_INTENTS,
  parseAnalyticsIntents,
  serializeAnalyticsIntents,
  type AnalyticsIntents,
} from './analyticsIntentState';

const ANALYTICS_INTENT_KEY = 'goodparts:analyticsConsentIntent';

/** What storage holds; rejects when storage cannot be read. */
export async function readAnalyticsIntents(): Promise<AnalyticsIntents> {
  return parseAnalyticsIntents(await AsyncStorage.getItem(ANALYTICS_INTENT_KEY));
}

/** What storage holds; an unreadable store is no intents, never a grant nobody gave. */
export async function loadAnalyticsIntents(): Promise<AnalyticsIntents> {
  try {
    return await readAnalyticsIntents();
  } catch {
    return EMPTY_ANALYTICS_INTENTS;
  }
}

let chain: Promise<unknown> = Promise.resolve();

/**
 * Applies `change` to what storage holds, after every change queued before it. Writes only when
 * the change returned a different state. Resolves with the state now stored; rejects only when
 * storage does, and a rejection never stops the next change. A read that fails rejects before
 * `change` runs: writing a change made to no intents would erase the ones storage holds.
 */
export function updateAnalyticsIntents(
  change: (state: AnalyticsIntents) => AnalyticsIntents,
): Promise<AnalyticsIntents> {
  const run = chain.then(async () => {
    const current = await readAnalyticsIntents();
    const next = change(current);
    if (next !== current) await AsyncStorage.setItem(ANALYTICS_INTENT_KEY, serializeAnalyticsIntents(next));
    return next;
  });
  chain = run.catch(() => undefined);
  return run;
}

/** Test seam. */
export function resetAnalyticsIntentStoreForTests(): void {
  chain = Promise.resolve();
}
