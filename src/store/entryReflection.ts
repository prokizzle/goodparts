/**
 * The entry reflection arrives after the entry is done (GOO-763). The worker marks an entry
 * `enriched`, and only then does its post-enrichment `reflect-entry` stage write
 * `entries.reflection`. Every pipeline watcher stops at `enriched`, and the journal reload it
 * triggers usually reads the row before the reflection lands, so an entry screen open at that
 * moment would keep showing the Summary. These helpers decide when the screen waits for the
 * reflection and how a late one lands in the store.
 */
import type { FSEntry } from './journalStoreTypes';

/**
 * How long after an entry finishes the screen keeps listening for its reflection. The stage runs
 * straight after enrichment; the window only has to outlast queue delay. Past it, an entry with
 * no reflection is taken to have none: an older entry, a crisis entry, or one with no part.
 */
export const REFLECTION_WAIT_MS = 10 * 60_000;

/** The reflection a row carries, or undefined when it carries none worth showing. */
export function rowReflection(row: { readonly reflection?: string | null }): string | undefined {
  const reflection = row.reflection;
  return reflection && reflection.trim() ? reflection : undefined;
}

/**
 * Until when an entry screen should listen for this entry's reflection, or undefined when it
 * should not listen at all. It listens whether or not a reflection is already there: a reanalysis
 * can rewrite the reflection, or clear it when the new analysis finds a crisis or no part.
 */
export function reflectionWatchDeadline(
  entry: { readonly status: string; readonly finishedAtMs?: number },
  nowMs: number,
): number | undefined {
  if (entry.status !== 'enriched' || entry.finishedAtMs === undefined) return undefined;
  const untilMs = entry.finishedAtMs + REFLECTION_WAIT_MS;
  return nowMs < untilMs ? untilMs : undefined;
}

/**
 * `entries` with `reflection` set on `entryId`, or cleared when it is undefined, or null when
 * nothing would change: no such entry, or it already holds exactly this reflection (or none).
 * Null lets the caller skip the store write, so a row Realtime repeats notifies nobody.
 */
export function withEntryReflection(
  entries: readonly FSEntry[],
  entryId: string,
  reflection: string | undefined,
): FSEntry[] | null {
  const index = entries.findIndex((e) => e.id === entryId);
  if (index < 0) return null;
  const entry = entries[index];
  if (entry.analysis?.reflection === reflection) return null;
  const { reflection: _previous, ...rest } = entry.analysis ?? {};
  const analysis = reflection === undefined ? rest : { ...rest, reflection };
  return entries.map((e, i) => (i === index ? { ...e, analysis } : e));
}
