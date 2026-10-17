import { promptTargetSubject } from '../../data/reflectSubject';
import type { ReflectSubjectRef } from '../../data/reflectSubject';

export interface PromptOption {
  /** The server-prompt id, or null for a locally-generated prompt (the daily
   *  fallback, or the first-session prompt of GOO-379 when it is built here rather
   *  than by the server). A server-prompt id is attached to the take so the server
   *  marks it answered + feeds it to analysis. */
  id: string | null;
  text: string;
  /**
   * What a take started from this option is ABOUT — stored on the entry as
   * subject_kind/subject_id (GOO-375's plumbing, reused here).
   *
   * The id above says which prompt was answered; this says which of the user's
   * things the answer is about. They are not the same fact and neither implies the
   * other: a prompt row is deleted once answered, while the part it named is the
   * thing every later surface groups the entry under. Null when the prompt names
   * nothing — a general or seed daily fallback, or a server prompt with no target.
   */
  subject: ReflectSubjectRef | null;
  /** Quote-back source, if this server prompt was built from earlier writing (GOO-757). */
  quoteBack?: { quotedSnippet: string; sourceEntryId: string };
}

/**
 * The fields of a server prompt this module reads. Structural rather than
 * `ServerPrompt` so `supabase/journal` (coverage-excluded, and the store's
 * dependency) is not pulled into this pure module — and so a caller can pass the three
 * fields that matter without minting the other four.
 */
export interface PromptOptionSource {
  id: string;
  text: string;
  /** `prompts.target_kind` — 'part' | 'person', or null for an untargeted prompt. */
  targetKind?: string | null;
  targetId?: string | null;
  payload?: {
    source?: string;
    quotedSnippet?: string;
    sourceEntryId?: string;
  } | null;
}

/**
 * The ordered prompt options for the home tab's prompt list, one card each (the
 * order GOO-316 set for the swipe pager the list replaced): the
 * record-answerable server prompts (callers pass them priority-ordered) followed
 * by the daily reflective fallback. The fallback is always included, so there is
 * at least one option, and options[0] is the top-ranked prompt, listed first.
 * The fallback arrives whole, text and subject together, because the daily prompt can
 * name a part or person and a take answering it belongs to that record (GOO-716).
 *
 * `lead`, when present, is promoted to options[0] — the first-session prompt of
 * GOO-379, which has to outrank priority because priority ranks prompts against
 * each other and knows nothing about it being someone's first day. A lead that IS one
 * of the server prompts is moved rather than duplicated (matched by id); a
 * locally-built lead carries a null id, which no server prompt has, so nothing is
 * dropped in that case. Absent (the overwhelmingly common case, and every case after
 * the first entry) the result is exactly what it was before — the list simply starts
 * with the top-ranked prompt, with no gap where a lead would have been.
 */
export function buildPromptOptions(
  serverPrompts: readonly PromptOptionSource[],
  fallback: { text: string; subject: ReflectSubjectRef | null },
  lead?: PromptOption | null,
): PromptOption[] {
  const rest = serverPrompts
    .filter((p) => !lead || p.id !== lead.id)
    .map((p) => ({
      id: p.id,
      text: p.text,
      // Every option carries its own subject, not just the lead: a targeted prompt
      // is a targeted prompt whenever it is answered, and attaching the reference
      // only to the promoted one would make the same prompt save differently
      // depending on which day it was tapped.
      subject: promptTargetSubject(p.targetKind, p.targetId),
      ...(p.payload?.source === 'quote_back' && p.payload.quotedSnippet && p.payload.sourceEntryId
        ? { quoteBack: { quotedSnippet: p.payload.quotedSnippet, sourceEntryId: p.payload.sourceEntryId } }
        : {}),
    }));
  return [
    ...(lead ? [lead] : []),
    ...rest,
    { id: null, text: fallback.text, subject: fallback.subject },
  ];
}

/**
 * Prompt `type` values a *recording* answers — `reflect` / `gap_fill` / `enrich`.
 * The home tab's prompt list must surface ONLY these. `disambiguate` (merge duplicate
 * parts) and `rename` (GOO-296) prompts are acted on from the Parts screen, not
 * by recording an entry, so they must never reach a prompt card. An ALLOWLIST (rather
 * than the old `!== 'disambiguate'` denylist) keeps any current or future
 * non-record-answerable type out even when its priority outranks a reflect prompt.
 */
export const RECORD_ANSWERABLE_PROMPT_TYPES = ['reflect', 'gap_fill', 'enrich'] as const;

const RECORD_ANSWERABLE_SET = new Set<string>(RECORD_ANSWERABLE_PROMPT_TYPES);

/**
 * Keep only the prompts a recording can answer (see
 * RECORD_ANSWERABLE_PROMPT_TYPES), preserving input order. Total — tolerates
 * unknown `type` values (dropped) and an empty list.
 */
export function filterRecordAnswerablePrompts<T extends { type: string }>(
  prompts: readonly T[],
): T[] {
  return prompts.filter((p) => RECORD_ANSWERABLE_SET.has(p.type));
}

/**
 * Drop the prompts a pending take has answered. The server keeps a prompt open until
 * submit_entry or submit_audio_entry runs, after the take's background transcription or upload,
 * so every prompts reload in that window still returns it, and offering it would invite a second
 * Record and a duplicate answer (GOO-730). Keyed to the pending cards: a card lives exactly as
 * long as its take is unsubmitted and is replayed on relaunch, and removing it (saved, discarded,
 * dismissed) is what offers the prompt again.
 */
export function withoutPendingTakePrompts<T extends { id: string }>(
  prompts: readonly T[],
  pending: readonly { promptId: string | null }[],
): T[] {
  const answered = new Set(pending.map((p) => p.promptId));
  return prompts.filter((p) => !answered.has(p.id));
}
