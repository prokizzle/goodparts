/**
 * Opens a crisis resource without leaving a trace (GOO-649).
 *
 * openExternalLink already routes correctly: tel: and sms: straight to Linking, https to
 * the in-app browser first. Its default `report` is the problem. On a failed step it
 * writes a Sentry breadcrumb carrying the URL, and a `tel:988` breadcrumb records that this
 * user reached for a crisis line. These openers keep the default routing and report nothing.
 */
import {
  defaultLinkOpeners,
  openExternalLink,
  type LinkOpenOutcome,
  type LinkOpeners,
} from './openExternalLink';

export const silentLinkOpeners: LinkOpeners = Object.freeze({
  ...defaultLinkOpeners,
  report: () => {},
});

export function openCrisisResource(
  url: string,
  open: typeof openExternalLink = openExternalLink,
): Promise<LinkOpenOutcome> {
  return open(url, silentLinkOpeners);
}
