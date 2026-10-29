import { Platform } from 'react-native';
import { after, type LiveActivityDismissalPolicy } from 'expo-widgets';
import type EntryProgressActivityFactory from '../widgets/EntryProgressActivity';
import type { LiveActivityContent } from './liveActivityState';
import { registerLiveActivityToken } from '../supabase/journal';
import { toError } from '../utils/errors';
import { addAppBreadcrumb } from './sentry';

/** What the widget renders. Deliberately narrow: no user-derived content reaches a Lock Screen. */
interface ActivityProps {
  label: string;
  progress: number;
}

/** Inferred from the factory rather than imported, so this does not depend on a type export name. */
type Activity = ReturnType<typeof EntryProgressActivityFactory.start>;

/** The single running activity, or null. The one-activity rule is enforced HERE, not by callers. */
let activity: Activity | null = null;
let pushToken: string | null = null;
let tokenSubscription: { remove: () => void } | null = null;

/**
 * Whether this JS context has already reconciled with activities left behind by a
 * previous one.
 *
 * Module state dies with the JS context; an OS Live Activity outlives it. So a
 * relaunch mid-pipeline can find an activity still on the Lock Screen that this
 * context has no handle for, and starting a second one beside it would break the
 * single-activity rule the whole design rests on.
 *
 * Leftovers are ended and replaced rather than reused, because a leftover CANNOT BE
 * INSPECTED. `getInstances()` maps `Activity<LiveActivityAttributes>.activities` with
 * no state filter (`LiveActivityFactory.swift:45`), ActivityKit keeps ENDED activities
 * in that list for up to four hours under the `'default'` dismissal policy, and the JS
 * API exposes no activity-state accessor — `LiveActivity` is `update` / `end` /
 * `getPushToken` / `addPushTokenListener` and nothing else. Reusing a handle therefore
 * means gambling on whether it is live, and losing that bet is silent: `update()`
 * resolves normally against an ended activity (`LiveActivity.swift:18-23` finds it by
 * id, then ActivityKit ignores the update), so real work would show no activity at all.
 *
 * Ending is the safe move in both directions — a no-op on a corpse, and correct on a
 * live leftover, which is being replaced anyway.
 */
let reclaimed = false;

/**
 * Live Activities are iOS-only. The check lives here once so that call sites never
 * branch on Platform.OS, which is how a platform check ends up duplicated and then
 * inconsistent.
 */
const SUPPORTED = Platform.OS === 'ios';

/**
 * The widget module, required on first use rather than imported, and only ever reached
 * behind `SUPPORTED` (GOODPARTS-ANDROID-10).
 *
 * Evaluating it runs `createLiveActivity`, which constructs the native
 * `LiveActivityFactory`. Up to SDK 57 Android got a JS stub for that; SDK 58 gives Android
 * a real ExpoWidgets module with no `LiveActivityFactory`, so evaluating it there throws
 * "undefined cannot be used as a constructor". This module sits on `(tabs)/_layout`'s
 * import chain, so a throw at load time took the whole tab layout down with it. The same
 * lazy require keeps `curiosityWidgetNative` off Android.
 */
function entryProgressActivity(): typeof EntryProgressActivityFactory {
  return (require('../widgets/EntryProgressActivity') as { default: typeof EntryProgressActivityFactory }).default;
}

/**
 * The token this module has already handed to the server, so it is not sent repeatedly.
 *
 * Separate from `pushToken` because they answer different questions: `pushToken` is what
 * ActivityKit currently says, and this is what the server has been told. They differ for
 * the whole window between a token arriving and the round trip completing, and they
 * differ permanently if that round trip fails.
 */
let publishedToken: string | null = null;

/** The per-activity APNs update token. Null until an activity has started. */
export function currentPushToken(): string | null {
  return pushToken;
}

/**
 * Hand the token to the server, which is the only thing that makes the card endable
 * while the app is closed (GOO-355).
 *
 * That closed-app case is the entire point. `LiveActivityBridge` reconciles the card
 * against the in-flight queue perfectly — as long as there is a JS context to run it.
 * The pipeline routinely finishes minutes after the user pockets the phone, and without
 * this the card sits at "Working on your entry" until ActivityKit's eight-hour ceiling.
 *
 * Fire-and-forget, and failures are swallowed to a breadcrumb. A journal entry must not
 * fail because a Lock Screen row could not be registered, and this runs on a path that
 * submitting an entry goes through.
 *
 * On failure the memo is cleared rather than left set, so the next token event or the
 * next pipeline update retries instead of the card being silently unendable for the rest
 * of the run. That is why the update path calls this too: deduplication makes it a no-op
 * once the token has landed, and a fresh attempt while it has not.
 */
function publishToken(token: string | null): void {
  // Null before an activity has one, and empty if the native side ever hands back a
  // blank. The RPC rejects an empty token anyway; not sending it keeps that from
  // arriving as a breadcrumb about a failure nothing can act on.
  if (token === null || token.length === 0 || token === publishedToken) return;
  publishedToken = token;
  void registerLiveActivityToken(token).catch((e: unknown) => {
    // Only if this is still the token in flight. A rotation can land while this request
    // is open, and clearing unconditionally would discard the memo for a NEWER token
    // that may already have registered successfully — costing a redundant round trip on
    // every later tick.
    if (publishedToken === token) publishedToken = null;
    addAppBreadcrumb('live-activity', 'Live Activity token could not be registered', {
      // toError rather than an `instanceof Error` check: the thing this actually catches
      // is a Supabase PostgrestError, which is a plain object with a `message` — the one
      // case a bare instanceof test would reduce to "unknown" and throw away.
      reason: toError(e).message,
    }, 'warning');
  });
}

function propsFor(content: LiveActivityContent): ActivityProps {
  return { label: content.label, progress: content.progress };
}

/**
 * End every activity left behind by a previous JS context. See `reclaimed`.
 *
 * Runs at most once per context: afterwards this module owns the only activity that
 * can exist, so a later call finding no in-memory handle means nothing is running,
 * without re-scanning native state that may list corpses.
 *
 * Failures are swallowed per activity. A leftover that will not end is not a reason
 * to abandon the ones that will, nor to fail the caller. Each one leaves a breadcrumb,
 * because the symptom it produces — a duplicate or stuck row on the Lock Screen — is
 * otherwise indistinguishable in the field from the feature simply misbehaving.
 */
async function reclaimLeftovers(
  // Widened from `'default' | 'immediate'`: the library's third policy, `after(date)`,
  // is what lets a finished activity clear itself, and the old narrowing hid it.
  dismissalPolicy: LiveActivityDismissalPolicy,
  props?: ActivityProps,
): Promise<void> {
  if (reclaimed) return;
  // Latch only AFTER the listing succeeds. Marking it before would mean one transient
  // native failure disables reclamation for the entire JS context, and every later
  // start would add an activity beside the leftovers it never got to clear.
  const leftovers = entryProgressActivity().getInstances();
  reclaimed = true;
  for (const leftover of leftovers) {
    await leftover.end(dismissalPolicy, props).catch((e: unknown) => {
      addAppBreadcrumb('live-activity', 'Leftover Live Activity could not be cleared', {
        reason: e instanceof Error ? e.message : 'unknown',
      }, 'warning');
    });
  }
}

/**
 * Attach the push-token listener for a freshly started activity.
 *
 * The one call site below only reaches this function when `activity` was null on
 * entry, which only happens right after `end()` or the catch block cleared `activity`
 * and `tokenSubscription` together. So a handle never gets a second subscription:
 * there is nothing left to guard against here without duplicating that invariant.
 */
function attachTokenListener(target: Activity): void {
  tokenSubscription = target.addPushTokenListener((event) => {
    pushToken = event.pushToken;
    publishToken(event.pushToken);
  });
}

/** Release the module-owned activity state after either terminal path. */
function clearActivityState(): void {
  tokenSubscription?.remove();
  tokenSubscription = null;
  activity = null;
  pushToken = null;
  // The token dies with its activity, so a later activity must publish even if it receives
  // the same token.
  publishedToken = null;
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
    if (activity) {
      await activity.update(props);
      // The retry point. Deduplicated, so this costs nothing once the token has landed.
      publishToken(pushToken);
      return;
    }
    // 'immediate' rather than 'default': a leftover is being replaced right now, so
    // letting it linger next to the activity started below is exactly the duplicate
    // this call exists to prevent.
    await reclaimLeftovers('immediate');
    // Synchronous by design in expo-widgets. Do not await.
    //
    // Held in a local as well as the module slot: `end()` can run during the await
    // below and its `finally` nulls the module slot, so reading it afterwards would
    // pass null into attachTokenListener. The resulting TypeError is caught, but the
    // catch then clears state for an activity that is still live on the Lock Screen,
    // and reclamation is already spent, so nothing could ever end it again.
    const started = entryProgressActivity().start(props, 'goodparts://activity');
    activity = started;
    const token = await started.getPushToken();
    // `end()` can run to completion during that await, and its `finally` clears
    // `activity`, `pushToken` and `tokenSubscription`. Committing anyway would
    // resurrect state for an activity that is already ended: `currentPushToken()`
    // would report a token while `activity` is null, and the listener attached below
    // would never be removed, because the only thing that removes it is the `end()`
    // that already ran.
    //
    // The module slot is the authority on which activity is current. If it no longer
    // points at the one this call started, this call has been superseded — drop its
    // results rather than writing them over a newer decision.
    if (activity !== started) return;
    pushToken = token;
    publishToken(token);
    attachTokenListener(started);
  } catch (e) {
    addAppBreadcrumb('live-activity', 'Live Activity could not start or update', {
      reason: e instanceof Error ? e.message : 'unknown',
    }, 'warning');
    clearActivityState();
  }
}

/**
 * Clear the finished card on a timer rather than at either extreme.
 *
 * `'default'` leaves an ended activity on the Lock Screen for up to four hours, and
 * `'immediate'` removes it before the user can read what happened. `after(date)` is
 * the third policy the library offers, and ActivityKit applies it without needing
 * this process to still be alive — which is the whole point, since nothing of ours
 * runs later to tidy up. See `terminalDismissAt` for the windows (GOO-350).
 */
function dismissAfter(content: LiveActivityContent) {
  return after(new Date(content.dismissAt));
}

/** End the running activity, if any. Safe to call when none is running. */
export async function end(content: LiveActivityContent): Promise<void> {
  if (!SUPPORTED) return;
  try {
    if (!activity) {
      // Nothing in memory, so anything running belongs to a previous JS context —
      // the cold-start-after-completion case. The terminal content is still shown so
      // the user learns the outcome rather than watching the row vanish unexplained;
      // the timed policy is what stops that report becoming litter.
      await reclaimLeftovers(dismissAfter(content), propsFor(content));
      return;
    }
    await activity.end(dismissAfter(content), propsFor(content));
  } catch (e) {
    addAppBreadcrumb('live-activity', 'Live Activity could not end cleanly', {
      reason: e instanceof Error ? e.message : 'unknown',
    }, 'warning');
  } finally {
    // Drop the handle either way. A stuck reference would make every later
    // startOrUpdate take the update path against a dead activity.
    clearActivityState();
  }
}
