/**
 * Opens a web page the app links to: Terms, Privacy, the support centre (GOO-587).
 *
 * Web links open in an in-app browser first (SFSafariViewController on iOS, Custom Tabs
 * on Android). `Linking.openURL` hands the URL to another app, and that hand-off is what
 * failed on Apple's review devices for the paywall's Terms and Privacy pages, which
 * Guideline 3.1.2 requires to work. The in-app browser does not depend on another app.
 *
 * Each step falls through to the next rather than throwing:
 *   1. the in-app browser, for http(s) only. It cannot show mailto:, store or settings URLs.
 *   2. `Linking.openURL`, the system handler. Android throws here when no installed
 *      browser supports Custom Tabs, and a plain browser may still take the URL.
 *   3. `'failed'`, so the caller shows its own message. Nothing here rejects.
 *
 * Store URLs (Google Play's subscriptions page) should not come through here: an in-app
 * browser would show the store's website where `Linking` lets the store app claim them.
 *
 * On iOS, `openBrowserAsync` resolves only when the browser is dismissed, and resolves
 * `{ type: 'locked' }` instead of throwing while another session is held. Both count as
 * opened, so a double tap does not open Safari as well. 'locked' is still reported: it is
 * also what every tap gets once a session's presentation never completed, and without the
 * report that stuck state would leave no trace.
 */
import * as WebBrowser from 'expo-web-browser';
import { Linking } from 'react-native';
import { addAppBreadcrumb } from './sentry';

export type LinkOpenOutcome = 'inApp' | 'system' | 'failed';
export type LinkOpenStage = Exclude<LinkOpenOutcome, 'failed'>;

export interface LinkOpeners {
  openInApp: (url: string) => Promise<unknown>;
  openInSystem: (url: string) => Promise<unknown>;
  /**
   * Called once per step that threw, so a fallback that rescued the tap is still visible,
   * and with `'locked'` when the in-app browser was already held.
   */
  report: (stage: LinkOpenStage, url: string, error: unknown) => void;
}

const WEB_URL = /^https?:\/\//i;
// Matches WebBrowserResultType.LOCKED. A literal, so mocks of expo-web-browser need no enum.
const LOCKED = 'locked';

export function isWebUrl(url: string): boolean {
  return WEB_URL.test(url);
}

function isLocked(result: unknown): boolean {
  return (result as { type?: unknown } | null | undefined)?.type === LOCKED;
}

// Arrow wrappers, not method references: `Linking.openURL` reads `this`, and looking the
// method up at call time lets tests spy on it after this module has loaded.
export const defaultLinkOpeners: LinkOpeners = {
  openInApp: (url) => WebBrowser.openBrowserAsync(url),
  openInSystem: (url) => Linking.openURL(url),
  report: (stage, url, error) =>
    addAppBreadcrumb('link', 'link failed to open', { stage, url, error: String(error) }, 'warning'),
};

export async function openExternalLink(
  url: string,
  openers: LinkOpeners = defaultLinkOpeners,
): Promise<LinkOpenOutcome> {
  if (isWebUrl(url)) {
    try {
      const result = await openers.openInApp(url);
      if (isLocked(result)) openers.report('inApp', url, LOCKED);
      return 'inApp';
    } catch (error) {
      openers.report('inApp', url, error);
    }
  }
  try {
    await openers.openInSystem(url);
    return 'system';
  } catch (error) {
    openers.report('system', url, error);
    return 'failed';
  }
}

/** A tap's outcome, or `'superseded'` once a later tap, or `cancel`, came after it. */
export type LinkTapOutcome = LinkOpenOutcome | 'superseded';

export interface LinkTaps {
  open: (url: string) => Promise<LinkTapOutcome>;
  /**
   * Supersedes every tap so far. For when the screen unmounts or loses focus; taps started
   * afterwards still report.
   */
  cancel: () => void;
}

/**
 * Tracks one screen's link taps so only the latest tap reports its outcome.
 *
 * A tap can settle after a later tap has started: its system fallback can reject after the
 * next tap's in-app browser has opened, and on iOS that browser's promise stays pending until
 * it is dismissed. Acting on whichever finishes shows a stale 'failed' over an open page, so
 * each tap takes a number and only the newest number counts, whichever link it opens.
 */
export function createLinkTaps(
  open: (url: string) => Promise<LinkOpenOutcome> = openExternalLink,
): LinkTaps {
  let latest = 0;
  return {
    open: async (url) => {
      latest += 1;
      const tap = latest;
      const outcome = await open(url);
      return tap === latest ? outcome : 'superseded';
    },
    cancel: () => {
      latest += 1;
    },
  };
}
