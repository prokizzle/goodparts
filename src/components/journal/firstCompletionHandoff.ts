/**
 * Which entry, if any, to hand the user to the first time the pipeline finishes (GOO-381).
 *
 * A user's first recording ends and nothing visibly happens. GOO-355 pushes a notification
 * when the app is CLOSED, and the feed card is quietly replaced by the real entry — but with
 * the app open there is no moment at all, so someone who spoke into a box has no idea it just
 * read what they said and found their parts.
 *
 * ## Why this is not a general "done" state
 *
 * `context/intent/feature-pipeline-visibility.md` says, deliberately:
 *
 *   > There is deliberately no "done" state on this card — when the work succeeds the card is
 *   > replaced by the real entry, so success is shown by the entry existing rather than by a
 *   > badge claiming it does.
 *
 * That is a good decision and this does not overturn it. It holds for every entry after the
 * first, because by then the user knows what enrichment produces. On entry #1 they do not:
 * the design assumes a mental model that has not been built yet, and this builds it once.
 *
 * ## The flag burns on first COMPLETION, not first attempt
 *
 * If someone's first entry fails and their second succeeds, this fires on the second. A
 * failure teaches them nothing about what the app does, so treating it as their moment would
 * spend the one-time event on the one occasion it conveys nothing. It does not read as an
 * apology because the copy is about what was found, not about the pipeline recovering.
 *
 * Lives in a `.ts` because `collectCoverageFrom` holds `src/**\/*.ts` at 100% and excludes
 * `.tsx`. A one-time event that misfires is very hard to notice and impossible to re-test by
 * hand without clearing storage, so the rules do not belong inside a component.
 */

export interface HandoffEntry {
  id: string;
  status?: string;
  createdAt?: Date;
}

export interface HandoffInput {
  entries: HandoffEntry[];
  /** Live pipeline statuses, which lead `entry.status` (only refreshed by loadAll). */
  liveStatuses: Record<string, { status?: string } | undefined>;
  /** Persisted flag — true once this has fired, ever, on this device. */
  alreadySeen: boolean;
  /**
   * Whether the user is somewhere this may interrupt.
   *
   * False while recording: navigating someone off a live take to show them a finished one
   * would lose the take they are in the middle of, which is a spectacularly bad way to
   * introduce a feature.
   *
   * Also false when the journal tab is not FOCUSED, which is the less obvious half. A tab
   * navigator keeps every tab mounted, so the effect that calls this keeps running while the
   * user is on Mentions, Parts or Settings. Living in the journal screen's file is not the
   * same as only happening on the journal screen, and without the focus check an entry
   * finishing would yank someone out of whatever they were doing.
   */
  canInterrupt: boolean;
}

/** The live status if there is one, else the entry's own. Mirrors the entry screen. */
function effectiveStatus(entry: HandoffEntry, live: HandoffInput['liveStatuses']): string {
  return live[entry.id]?.status ?? entry.status ?? 'unknown';
}

/**
 * The entry to open, or null to do nothing.
 *
 * Returns the OLDEST enriched entry rather than the most recently finished one. On the run
 * this fires there is almost always exactly one, so the distinction rarely bites — but when
 * someone records three in a burst and the second finishes first, "your first entry" is the
 * one they made first, and picking by completion order would open a different entry than the
 * one they are thinking about. Sorting by `createdAt` also makes the choice deterministic,
 * which matters for something that happens once and cannot be replayed.
 */
export function firstCompletionHandoff(input: HandoffInput): string | null {
  if (input.alreadySeen || !input.canInterrupt) return null;

  const enriched = input.entries.filter((e) => effectiveStatus(e, input.liveStatuses) === 'enriched');
  if (enriched.length === 0) return null;

  // Undated rows sort last rather than throwing: an optimistic placeholder can briefly lack
  // createdAt, and it is never the entry we mean.
  const oldest = enriched.reduce((best, e) => {
    const a = e.createdAt?.getTime() ?? Number.POSITIVE_INFINITY;
    const b = best.createdAt?.getTime() ?? Number.POSITIVE_INFINITY;
    return a < b ? e : best;
  });
  return oldest.id;
}
