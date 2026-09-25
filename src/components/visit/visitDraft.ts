/**
 * A part Visit's draft, and the payload it sends to create_visit (GOO-609).
 *
 * ONCE SENT, THE PAYLOAD IS FROZEN. create_visit looks the client key up before it validates
 * anything, and answers a key it has seen with the stored id. A retry after a save that landed
 * but lost its response therefore gets the stored row, whatever else it sends, so an edited retry
 * would show a note the server never stored. A retry resends the payload unchanged.
 *
 * The one exception is a clock refusal (invalid_visit_times). A key that had landed would have
 * returned its id before the time check, so that refusal proves nothing is stored under the key,
 * and `retimedVisitInput` may give the same payload new times.
 *
 * Pure: the screen passes the clock in.
 */

import type { PartStance } from '../../data/partStances';
import type { CreatePartVisitInput, PartVisitRow } from '../../supabase/journal';

/**
 * The note column's limit (char_length, after the server's btrim). A TextInput's maxLength counts
 * UTF-16 units, never fewer than characters, so a note that fits the field fits the column.
 */
export const VISIT_NOTE_MAX = 2000;

/** Both are optional: the server requires neither a stance nor a note. */
export interface VisitDraft {
  readonly stance: PartStance | null;
  readonly note: string;
}

export const EMPTY_VISIT_DRAFT: VisitDraft = Object.freeze({ stance: null, note: '' });

/** Tapping the chosen word again clears it. */
export function withStanceTapped(draft: VisitDraft, tapped: PartStance): VisitDraft {
  return { ...draft, stance: draft.stance === tapped ? null : tapped };
}

export function withNote(draft: VisitDraft, note: string): VisitDraft {
  return { ...draft, note };
}

/**
 * The note as sent, or null for a blank one. The client trims every kind of whitespace; the
 * server's btrim only strips spaces, so it stores this string unchanged and the local row matches.
 */
export function visitNoteForSave(raw: string): string | null {
  return raw.trim() || null;
}

/**
 * Minted once per screen instance, and never again when a Visit is re-timed. Under 60 characters
 * for a uuid part id; the server allows 200.
 */
export function visitClientKey(partId: string, startedMs: number): string {
  return `visit:${partId}:${startedMs}`;
}

/**
 * From the screen opening to the save. A clock set back mid-Visit would put the start after the
 * end, which create_visit refuses, so the start is never later than now.
 */
export function visitTimes(startedMs: number, nowMs: number): { startedAt: string; completedAt: string } {
  return {
    startedAt: new Date(Math.min(startedMs, nowMs)).toISOString(),
    completedAt: new Date(nowMs).toISOString(),
  };
}

export function createPartVisitInput(args: {
  partId: string;
  promptId: string;
  clientKey: string;
  startedMs: number;
  nowMs: number;
  draft: VisitDraft;
}): CreatePartVisitInput {
  return {
    partId: args.partId,
    promptId: args.promptId,
    ...visitTimes(args.startedMs, args.nowMs),
    stance: args.draft.stance,
    note: visitNoteForSave(args.draft.note),
    clientKey: args.clientKey,
  };
}

/** New times for a sent payload; everything else, the key included, stays. Only after a clock refusal. */
export function retimedVisitInput(sent: CreatePartVisitInput, startedMs: number, nowMs: number): CreatePartVisitInput {
  return { ...sent, ...visitTimes(startedMs, nowMs) };
}

/** The row the server stored for `input`, for showing a saved Visit without reading it back. */
export function savedVisitRow(id: string, input: CreatePartVisitInput): PartVisitRow {
  return {
    id,
    partId: input.partId,
    promptId: input.promptId,
    stance: input.stance,
    note: input.note,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
  };
}
