/**
 * Latest-started load wins (GOO-523).
 *
 * `loadAll` has several callers that can overlap for the same session: bootstrap, a pipeline
 * completion, pull-to-refresh, the foreground load retry, and the reload that follows a merge
 * redeemed on resume. Each fans out six requests and writes the store when they resolve, so a
 * load that STARTED first can settle last and overwrite what a newer load wrote. After a merge
 * that is the reclaimed journal disappearing again: the refresh started just before the merge
 * committed lands after the one started just after it.
 *
 * The session scope (GOO-556) already keeps a load from writing into a different account. This
 * is the same idea within one account.
 *
 *   - Data: a load may write its data only if no load that started after it has already written
 *     data.
 *   - Errors: a load may write its error only if no load that started after it has written data.
 *     A failure never advances the data order, so an older load that succeeds afterwards still
 *     puts its journal on screen instead of leaving an error over an empty feed.
 *   - But that older success must not CLEAR the newer failure's error. The newer load may be the
 *     one that would have shown a merge the older one predates, and `error` is what tells the
 *     foreground load retry that the journal still needs reloading. So an older success writes
 *     its data and leaves the error standing.
 *
 * It governs data and error only, not `isLoading`. Every in-scope settle still clears the spinner
 * as before, so a newer load that hangs cannot pin it on.
 */

/**
 * What a successful load may write.
 *   - `apply`: its data, clearing any error.
 *   - `apply-keep-error`: its data, keeping the error written by a load that started after it.
 *   - `skip`: nothing; a load that started after it has already written data.
 */
export type SuccessWrite = 'apply' | 'apply-keep-error' | 'skip';

export interface LoadSequencer {
  /** Called when a load starts, before any await. Returns its ticket. */
  begin(): number;
  /** Called when a load succeeds. Advances the data order to it unless it is skipped. */
  claimSuccess(ticket: number): SuccessWrite;
  /**
   * Called when a load fails. True when it may write its error, meaning no load that started
   * later has written data. Remembered, so an older success cannot clear it; never advances the
   * data order.
   */
  mayWriteFailure(ticket: number): boolean;
  /**
   * The ticket whose data was written last. It moves whenever a load writes data, so a page
   * fetched before it moved was fetched against a feed that has since been replaced.
   */
  appliedMark(): number;
}

export function createLoadSequencer(): LoadSequencer {
  let started = 0;
  let lastApplied = 0;
  let lastFailed = 0;
  return {
    begin: () => {
      started += 1;
      return started;
    },
    claimSuccess: (ticket) => {
      if (ticket < lastApplied) return 'skip';
      lastApplied = ticket;
      return ticket < lastFailed ? 'apply-keep-error' : 'apply';
    },
    mayWriteFailure: (ticket) => {
      if (ticket < lastApplied) return false;
      if (ticket > lastFailed) lastFailed = ticket;
      return true;
    },
    appliedMark: () => lastApplied,
  };
}
