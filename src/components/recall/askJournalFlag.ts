/**
 * Whether "Ask your journal" (GOO-788) is reachable: the journal row and the /ask route both read
 * this, so a deep link cannot get past it either.
 *
 * On since recall-answer was deployed to prod (2026-09-30). It stayed off until then because the
 * merge shipped to installs as an OTA while the function is deployed by hand, and every ask would
 * have failed without it. If recall-answer is ever withdrawn, turn this off first (GOO-816).
 */
export const ASK_JOURNAL_ENABLED = true;
