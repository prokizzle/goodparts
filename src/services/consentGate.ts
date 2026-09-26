/**
 * Telling a consent refusal apart from a fault, and saying it in words.
 *
 * The four admit RPCs refuse new collection once the account has withdrawn consent (GOO-684),
 * raising `processing_withdrawn`. That refusal arrives at the client as a thrown Error like any
 * transport fault, and the surfaces that catch one currently show `error.message` verbatim —
 * so without this the user would be shown the bare token `processing_withdrawn [code=P0001]`.
 * That is the same complaint JobErrorPanel records about the raw reanalyze quota code, and the
 * same answer: a policy working correctly is not an error, and its refusal is not a stack trace.
 *
 * Why the enforcement is server-side at all is worth restating here, because it is what makes
 * this module necessary rather than redundant: `app.json` sets runtimeVersion.policy =
 * fingerprint, so a store build on an older runtime never receives an OTA. Builds that predate
 * any client-side gate keep submitting, and the database refusal is the only one that reaches
 * them. This module handles the refusal for builds that DO update; it does not replace it.
 *
 * Pure: no I/O, no clock, no mutation. Mirrors `reanalyzeGate.ts`, which answers the same
 * question for the daily reanalysis allowance.
 */

/**
 * The server's marker for a withdrawn account.
 *
 * Matched as a substring, not for equality. Both admit paths throw supabase-js's error through
 * `fromPostgrestError`, which renders `${message} [code=P0001]`, so the thrown message carries the
 * marker rather than equalling it. An equality check would recognise only a bare string — the
 * identical mistake `audioCleanupPolicy` had to correct for the `_no_entry` codes, and
 * `data/trial.ts` for `trial_exhausted` (GOO-764).
 */
export const CONSENT_WITHDRAWN_MARKER = 'processing_withdrawn';

/**
 * What the user is told.
 *
 * Says the existing entries are unaffected on purpose. GOO-669 forbids silently converting a
 * withdrawal into a deletion, and a message that only said "can't save" would leave someone who
 * had just withdrawn reasonably believing their journal was gone.
 *
 * Deliberately does NOT tell the user where to turn processing back on. The in-app control is
 * GOO-687 and does not exist yet; naming a screen that is not there would be worse than saying
 * nothing.
 */
export const CONSENT_WITHDRAWN_MESSAGE =
  'Processing is turned off for this account, so new entries cannot be saved. Your existing entries are unaffected.';

/** True when the thrown value is the consent refusal rather than a fault. */
export function isProcessingWithdrawnRefusal(value: unknown): boolean {
  const message =
    value instanceof Error ? value.message : typeof value === 'string' ? value : '';
  return message.includes(CONSENT_WITHDRAWN_MARKER);
}

/**
 * The consent copy when this is the refusal, and the caller's own copy otherwise.
 *
 * Takes a `fallback` rather than owning one, for the reason `retryOutcome` does: the surfaces
 * differ, and each already has copy that fits where it renders.
 */
export function consentRefusalMessage(value: unknown, fallback: string): string {
  return isProcessingWithdrawnRefusal(value) ? CONSENT_WITHDRAWN_MESSAGE : fallback;
}
