/**
 * Rows from the import and part-suggestion reads (GOO-784; decision 020), checked before use: a
 * malformed row is dropped rather than rendered, and an unknown run state reads as pending.
 */
import type { ImportedEntryState, SuggestionRunState } from '../services/journalImport/importProgress';

/** One open suggestion from `part_suggestions`. Nothing here is a part until it is confirmed. */
export interface PartSuggestion {
  readonly id: string;
  readonly runId: string;
  readonly name: string;
  /** Lower-cased, like a part's. */
  readonly roleCategory: string;
  readonly description: string | null;
  /** How many imported entries named it. */
  readonly evidenceCount: number;
  /** The person's own words that named it, when the worker kept a quote. */
  readonly firstQuote: string | null;
  /** Set when it matched a part the person already has: "adds to", not "new". */
  readonly existingPartId: string | null;
}

type Row = Record<string, unknown>;

const RUN_STATES: ReadonlySet<string> = new Set(['pending', 'ready', 'unparseable', 'empty']);

function rows(data: unknown): Row[] {
  return Array.isArray(data) ? data.filter((r): r is Row => typeof r === 'object' && r !== null) : [];
}

const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

function epochMs(value: unknown): number | null {
  const ms = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(ms) ? null : ms;
}

export function mapImportedEntries(data: unknown): ImportedEntryState[] {
  return rows(data).flatMap((r) => {
    const id = str(r.id);
    const status = str(r.status);
    return id && status ? [{ id, status, createdAtMs: epochMs(r.created_at) }] : [];
  });
}

/** The newest run, from a read ordered newest first, or null when there is none. */
export function mapSuggestionRun(data: unknown): SuggestionRunState | null {
  const [r] = rows(data);
  const runId = r ? str(r.run_id) : null;
  if (!r || !runId) return null;
  const state = str(r.state);
  return {
    runId,
    state: state !== null && RUN_STATES.has(state) ? (state as SuggestionRunState['state']) : 'pending',
    entryCount: count(r.entry_count),
    openCount: count(r.open_count),
    createdAtMs: epochMs(r.created_at),
    dismissed: r.dismissed_at != null,
  };
}

function firstQuote(evidence: unknown[]): string | null {
  for (const item of evidence) {
    const quote = typeof item === 'object' && item !== null ? str((item as Row).quote) : null;
    if (quote) return quote;
  }
  return null;
}

/** Kept suggestions are read only to be counted; a row with no status is an open one. */
const isKept = (r: Row): boolean => r.status === 'confirmed';

/** How many of the batch's suggestions the person kept, so the screen never claims a kept part. */
export function countKeptSuggestions(data: unknown): number {
  return rows(data).filter(isKept).length;
}

/** The open suggestions, waiting for the person. */
export function mapPartSuggestions(data: unknown): PartSuggestion[] {
  return rows(data).flatMap((r) => {
    if (isKept(r)) return [];
    const id = str(r.id);
    const runId = str(r.run_id);
    const name = str(r.name);
    if (!id || !runId || !name) return [];
    const evidence = Array.isArray(r.evidence) ? r.evidence : [];
    return [{
      id,
      runId,
      name,
      roleCategory: (str(r.role_category) ?? 'unknown').toLowerCase(),
      description: str(r.description),
      evidenceCount: evidence.length,
      firstQuote: firstQuote(evidence),
      existingPartId: str(r.existing_part_id),
    }];
  });
}
