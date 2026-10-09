/**
 * Entry detail's words for a read by id that failed (GOO-1047). The entry is outside the feed's
 * page and the server could not be reached, so it is neither shown nor known to be gone.
 *
 * REVIEWED: Nick, 2026-10-09 (owner session). The sentence follows the part and insight screens'
 * own. A change to it needs that review again: set ENTRY_LOAD_ERROR_REVIEWED back to false, and a
 * failed read shows the not-found wording the screen already had ("It may still be loading, or it
 * has been removed.") beside Retry, so no unreviewed sentence ships.
 */
export const ENTRY_LOAD_ERROR_REVIEWED = true;

export const ENTRY_DETAIL_COPY = {
  notFoundTitle: 'Entry not found',
  notFoundBody: 'It may still be loading, or it has been removed.',
  loadError: 'Couldn’t load this entry. Check your connection.',
} as const;

/** What a failed read says beside Retry: the reviewed sentence, or the existing wording until then. */
export function entryLoadErrorMessage(reviewed: boolean = ENTRY_LOAD_ERROR_REVIEWED): string {
  return reviewed ? ENTRY_DETAIL_COPY.loadError : ENTRY_DETAIL_COPY.notFoundBody;
}
