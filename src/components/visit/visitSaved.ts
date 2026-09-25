/**
 * Tells part detail's recent Visits about a Visit the Visit screen just saved (GOO-609), so the
 * section shows it without a reload that would blink it back to loading. Nothing goes into the
 * store; the server stays the source of truth on the next load.
 *
 * A module-level listener set, as readPromptsAloudMode.ts keeps one, so it outlives an account
 * switch. The screen notifies only while the session that saved is still current, and RecentVisits
 * takes only its own part's rows and drops what it merged when the account changes.
 */

import type { PartVisitRow } from '../../supabase/journal';

type VisitSavedListener = (row: PartVisitRow) => void;

const listeners = new Set<VisitSavedListener>();

export function subscribeVisitSaved(listener: VisitSavedListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifyVisitSaved(row: PartVisitRow): void {
  listeners.forEach((listener) => listener(row));
}
