/**
 * Whether "Ask your journal" (GOO-788) is reachable: the journal row and the /ask route both read
 * this, so a deep link cannot get past it either.
 *
 * Off because the merge ships to existing installs as an OTA straight away, while the
 * recall-answer edge function is deployed by hand. With this on and the function missing, every
 * ask would fail. Flip it in a one-line follow-up only after the owner has deployed recall-answer,
 * and before store build 100 is cut (GOO-816).
 */
export const ASK_JOURNAL_ENABLED = false;
