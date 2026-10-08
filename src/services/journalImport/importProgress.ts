// How far an admitted import has got (GOO-784, GOO-621). Imports send no pushes and drain about one
// entry every 30 seconds (decision 017), so the screen shows this rather than looking stuck.

export interface ImportedEntryState {
  readonly id: string;
  readonly status: string;
  readonly createdAtMs: number | null;
}

/** One row of `part_suggestion_run_status` (decision 020). */
export interface SuggestionRunState {
  readonly runId: string;
  readonly state: 'pending' | 'ready' | 'unparseable' | 'empty';
  readonly entryCount: number;
  readonly openCount: number;
  readonly createdAtMs: number | null;
  readonly dismissed: boolean;
}

export type SuggestionPhase =
  /** The worker is still reading the writing for parts. */
  | 'reading'
  /** Suggestions are waiting for the person. */
  | 'ready'
  /** Every suggestion has been handled, and at least one was kept. */
  | 'done'
  /** Every suggestion was let go (one by one, or the whole batch): none was kept. */
  | 'let_go'
  /** The writing was read and suggested no part (or the batch never settled). */
  | 'none'
  /** No answer could be read. */
  | 'unreadable';

export interface ImportProgress {
  readonly total: number;
  /** Entries the pipeline has finished with, failed ones included. */
  readonly settled: number;
  readonly failed: number;
  /**
   * Entries the drain is no longer expected to finish: still unsettled once the import is overdue
   * (decision 020's rule, applied to the entries as well as the batch). Zero until then.
   */
  readonly stalled: number;
  /** Every entry settled, or the import is overdue: the screen stops waiting either way. */
  readonly entriesDone: boolean;
  readonly suggestions: SuggestionPhase;
  readonly openCount: number;
  /** The batch is still being read, so more suggestions may arrive. */
  readonly stillReading: boolean;
}

/** The server's stagger between imported entries (20260926000012). */
export const IMPORT_STAGGER_MS = 30_000;
/**
 * How long past the expected drain a pending batch is read as settled. Decision 020: a batch stays
 * pending while any entry never reached the stage (a superseded delivery, a withdrawal), and the
 * app must not wait on it forever.
 */
export const IMPORT_SETTLE_GRACE_MS = 30 * 60_000;

const SETTLED_STATUSES: ReadonlySet<string> = new Set(['enriched', 'failed']);

function isOverdue(entries: readonly ImportedEntryState[], nowMs: number): boolean {
  const stamps = entries.map((e) => e.createdAtMs).filter((ms): ms is number => ms !== null);
  if (stamps.length === 0) return false;
  return nowMs > Math.min(...stamps) + entries.length * IMPORT_STAGGER_MS + IMPORT_SETTLE_GRACE_MS;
}

function isStillReading(run: SuggestionRunState | null, overdue: boolean): boolean {
  return !run?.dismissed && (run?.state ?? 'pending') === 'pending' && !overdue;
}

function suggestionPhase(run: SuggestionRunState | null, overdue: boolean, keptCount: number): SuggestionPhase {
  const handled: SuggestionPhase = keptCount > 0 ? 'done' : 'let_go';
  if (run?.dismissed) return handled;
  if ((run?.openCount ?? 0) > 0) return 'ready';
  const state = run?.state ?? 'pending';
  if (state === 'pending') return overdue ? 'none' : 'reading';
  if (state === 'ready') return handled;
  return state === 'unparseable' ? 'unreadable' : 'none';
}

export function importProgress(input: {
  readonly entries: readonly ImportedEntryState[];
  readonly run: SuggestionRunState | null;
  /** Suggestions in the batch the person kept. Absent reads as none. */
  readonly keptCount?: number;
  readonly nowMs: number;
}): ImportProgress {
  const settled = input.entries.filter((e) => SETTLED_STATUSES.has(e.status)).length;
  const failed = input.entries.filter((e) => e.status === 'failed').length;
  const overdue = isOverdue(input.entries, input.nowMs);
  const stalled = overdue ? input.entries.length - settled : 0;
  return {
    total: input.entries.length,
    settled,
    failed,
    stalled,
    entriesDone: settled === input.entries.length || overdue,
    suggestions: suggestionPhase(input.run, overdue, input.keptCount ?? 0),
    openCount: input.run?.dismissed ? 0 : (input.run?.openCount ?? 0),
    stillReading: isStillReading(input.run, overdue),
  };
}
