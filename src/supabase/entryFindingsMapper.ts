/**
 * What one entry found, read in one round trip for Home's entry completion card (GOO-911,
 * decision 033). Pure, so the row shapes PostgREST can return are covered here; the query itself
 * is `loadEntryFindings` in journalLibrary.ts.
 */

/** PostgREST returns an embedded to-one relation as an object, but some generation paths type it
 *  as an array; accept both, as loadEntryPersons does. */
type Embed<T> = T | T[] | null;

export interface EntryFindingsRow {
  id: string;
  created_at: string | null;
  occurred_at?: string | null;
  /** 'take' | 'import' (GOO-620). Absent on a row read before the column: a take. */
  source?: string | null;
  reflection: string | null;
  subject_kind: string | null;
  subject_id: string | null;
  entry_parts?: { part_id: string | null; parts: Embed<{ name: string | null; first_seen: string | null }> }[] | null;
  entry_persons?:
    | { person_id: string | null; persons: Embed<{ name: string | null; first_mentioned: string | null }> }[]
    | null;
  insight_entries?: { insights: Embed<{ id: string; expires_at: string | null }> }[] | null;
}

/** A part or person the entry named, with when the user's journal first saw it. */
export interface EntryFinding {
  id: string;
  name: string;
  /** `parts.first_seen` / `persons.first_mentioned`. Since GOO-620 a part or person this entry
   *  created carries this entry's effective date here; null when the column is unset. */
  firstSeenMs: number | null;
}

export interface EntryFindings {
  entryId: string;
  /** coalesce(occurred_at, created_at): the date reconcile stamps on what the entry created. */
  effectiveAtMs: number | null;
  reflection: string | null;
  subject: { kind: string; id: string } | null;
  parts: EntryFinding[];
  people: EntryFinding[];
  /** Active insights that cite this entry. */
  insightIds: string[];
  /** Admitted as a take and undated. An import, or any entry dated by `occurred_at`, is not one:
   *  Home's completion card is for what was just recorded, and a backdated entry's part dates
   *  cannot say what is new (decision 033). */
  fromTake: boolean;
}

/** Milliseconds for a Postgres or ISO timestamp, truncating microseconds so every engine parses
 *  it the same way. Null when absent or unreadable. */
export function timestampMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const ms = Date.parse(value.replace(/(\.\d{3})\d+/, '$1'));
  return Number.isNaN(ms) ? null : ms;
}

function joined<T>(embed: Embed<T>): T | null {
  return (Array.isArray(embed) ? embed[0] : embed) ?? null;
}

function uniqueById<T extends { id: string }>(items: readonly T[]): T[] {
  const byId = new Map<string, T>();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()];
}

function finding(id: string | null, name: string | null | undefined, seen: string | null | undefined): EntryFinding[] {
  // A link whose part or person never resolved, or was since deleted, names nothing to count.
  if (!id || !name) return [];
  return [{ id, name, firstSeenMs: timestampMs(seen) }];
}

export function rowToEntryFindings(r: EntryFindingsRow, now: Date = new Date()): EntryFindings {
  const parts = (r.entry_parts ?? []).flatMap((link) => {
    const part = joined(link.parts);
    return finding(link.part_id, part?.name, part?.first_seen);
  });
  const people = (r.entry_persons ?? []).flatMap((link) => {
    const person = joined(link.persons);
    return finding(link.person_id, person?.name, person?.first_mentioned);
  });
  const insightIds = (r.insight_entries ?? []).flatMap((link) => {
    const insight = joined(link.insights);
    if (insight === null) return [];
    const expiresMs = timestampMs(insight.expires_at);
    return expiresMs === null || expiresMs > now.getTime() ? [insight.id] : [];
  });
  return {
    entryId: r.id,
    effectiveAtMs: timestampMs(r.occurred_at) ?? timestampMs(r.created_at),
    reflection: r.reflection?.trim() ? r.reflection : null,
    subject: r.subject_kind && r.subject_id ? { kind: r.subject_kind, id: r.subject_id } : null,
    parts: uniqueById(parts),
    people: uniqueById(people),
    insightIds: [...new Set(insightIds)],
    fromTake: r.source !== 'import' && !r.occurred_at,
  };
}
