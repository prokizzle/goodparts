import { Platform } from 'react-native';
import EntryProgressActivity from '../widgets/EntryProgressActivity';
import type { LiveActivityContent } from './liveActivityState';
import { addAppBreadcrumb } from './sentry';

/** What the widget renders. Deliberately narrow: no user-derived content reaches a Lock Screen. */
interface ActivityProps {
  label: string;
  progress: number;
}

/** Inferred from the factory rather than imported, so this does not depend on a type export name. */
type Activity = ReturnType<typeof EntryProgressActivity.start>;

/** The single running activity, or null. The one-activity rule is enforced HERE, not by callers. */
let activity: Activity | null = null;
let pushToken: string | null = null;
let tokenSubscription: { remove: () => void } | null = null;

/**
 * Whether a cold-start adoption has already been attempted in this JS context.
 *
 * `getInstances()[0]` can return an activity that is already in the `.ended` state:
 * ActivityKit keeps ended activities around for up to four hours under the
 * `'default'` dismissal policy. Adoption exists solely to recover a handle across a
 * JS context boundary (an app relaunch mid-pipeline), so it must run at most once
 * per context. Without this guard, ending activity 1 and then starting activity 2
 * would re-adopt activity 1's now-ended native handle, `update()` would silently
 * succeed against it, and entry 2 would never get a visible activity at all.
 */
let adoptionAttempted = false;

/**
 * Live Activities are iOS-only. The check lives here once so that call sites never
 * branch on Platform.OS, which is how a platform check ends up duplicated and then
 * inconsistent.
 */
const SUPPORTED = Platform.OS === 'ios';

/** The per-activity APNs update token. Null until an activity has started. Part 2 consumes this. */
export function currentPushToken(): string | null {
  return pushToken;
}

function propsFor(content: LiveActivityContent): ActivityProps {
  return { label: content.label, progress: content.progress };
}

/**
 * Adopt an activity left running by a previous app session.
 *
 * Module state dies with the JS context, but an OS Live Activity outlives it. Without
 * this, relaunching mid-pipeline would start a SECOND activity alongside the one still
 * on the Lock Screen, breaking the single-activity rule the whole design rests on.
 *
 * Runs at most once per JS context (see `adoptionAttempted`), so a later call in the
 * same context that finds no in-memory handle is trusted to mean "nothing is running"
 * rather than re-scanning native state that may include an already-ended activity.
 */
function adoptExisting(): Activity | null {
  if (adoptionAttempted) return null;
  adoptionAttempted = true;
  return EntryProgressActivity.getInstances()[0] ?? null;
}

/**
 * Attach the push-token listener for a freshly obtained activity handle.
 *
 * Both call sites below only reach this function when `activity` was null on entry,
 * which only happens right after `end()` or the catch block cleared `activity` and
 * `tokenSubscription` together. So a handle never gets a second subscription: there
 * is nothing left to guard against here without duplicating that invariant.
 */
function attachTokenListener(target: Activity): void {
  tokenSubscription = target.addPushTokenListener((event) => {
    pushToken = event.pushToken;
  });
}

/**
 * Start the activity, or update the one already running.
 *
 * Every failure here is swallowed. Submitting a journal entry must never fail because
 * a cosmetic Lock Screen surface could not start, and this throws for entirely normal
 * reasons: the user disabled Live Activities in Settings, or the system activity limit
 * is reached.
 */
export async function startOrUpdate(content: LiveActivityContent): Promise<void> {
  if (!SUPPORTED) return;
  const props = propsFor(content);
  try {
    if (!activity) {
      const adopted = adoptExisting();
      activity = adopted;
      if (adopted) {
        // An adopted activity already has a push token; recover it too, or a cold
        // start would leave currentPushToken() reporting null for an activity that
        // has one. ActivityKit populates the token asynchronously, so this one-shot
        // read is a fast path only: the listener attached below is what actually
        // keeps `pushToken` current once the real token arrives.
        //
        // Read through the local, not the module slot, for the same reason as the
        // start path below: `end()` can null the slot during this await.
        pushToken = await adopted.getPushToken();
        attachTokenListener(adopted);
      }
    }
    if (activity) {
      await activity.update(props);
      return;
    }
    // Synchronous by design in expo-widgets. Do not await.
    //
    // Held in a local as well as the module slot: `end()` can run during the await
    // below and its `finally` nulls the module slot, so reading it afterwards would
    // pass null into attachTokenListener. The resulting TypeError is caught, but the
    // catch then clears state for an activity that is still live on the Lock Screen,
    // and adoption is already spent, so nothing could ever end it again.
    const started = EntryProgressActivity.start(props, 'goodparts://activity');
    activity = started;
    pushToken = await started.getPushToken();
    attachTokenListener(started);
  } catch (e) {
    addAppBreadcrumb('live-activity', 'Live Activity could not start or update', {
      reason: e instanceof Error ? e.message : 'unknown',
    }, 'warning');
    tokenSubscription?.remove();
    tokenSubscription = null;
    activity = null;
    pushToken = null;
  }
}

/** End the running activity, if any. Safe to call when none is running. */
export async function end(content: LiveActivityContent): Promise<void> {
  if (!SUPPORTED) return;
  try {
    if (!activity) activity = adoptExisting();
    if (!activity) return;
    await activity.end('default', propsFor(content));
  } catch (e) {
    addAppBreadcrumb('live-activity', 'Live Activity could not end cleanly', {
      reason: e instanceof Error ? e.message : 'unknown',
    }, 'warning');
  } finally {
    // Drop the handle either way. A stuck reference would make every later
    // startOrUpdate take the update path against a dead activity.
    tokenSubscription?.remove();
    tokenSubscription = null;
    activity = null;
    pushToken = null;
  }
}
