/**
 * Every string the in-app security notice banner adds around the operator's notice (GOO-913).
 *
 * The notice's title and body are the operator's, published from the runbook's template
 * (context/compliance/breach-notice-templates.md, section 2). The chrome here reuses that
 * template's wording ("I’ve read this", "Read the full notice") and stays neutral and factual.
 * Nick reviews breach-notice wording: a change here goes in a PR's "Copy for Nick's review".
 *
 * There is deliberately no empty or error copy: no notice, an old server or a failed read shows
 * nothing at all.
 */
export const SECURITY_NOTICE_COPY = {
  /** A fixed label above the operator's title, so the banner reads as an alert and not app chrome. */
  label: 'Security notice',
  ackLabel: 'I’ve read this',
  ackHint: 'Records that you’ve read this notice and hides it.',
  /** Neutral on purpose: a failed ack is the network or the server, and the button stays enabled. */
  ackFailed:
    'We couldn’t record that you’ve read this. The notice stays here. Tap “I’ve read this” to try again, or we’ll try again later.',
  readFullNotice: 'Read the full notice',
} as const;

/**
 * The only links the banner opens: https on our own notice domains. The same rule as the table's
 * CHECK (security_notices_url_check), held again here because a link the app opens is the app's
 * responsibility, whatever the database accepted.
 */
const NOTICE_URL = /^https:\/\/(www\.)?(goodparts\.ai|feelingmindful\.com)(\/\S*)?$/;

/** The notice's link when it is one the banner may open, else null (no link is shown). */
export function safeNoticeUrl(url: string | null | undefined): string | null {
  return typeof url === 'string' && NOTICE_URL.test(url) ? url : null;
}
