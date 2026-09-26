/**
 * A self-finding practice's draft, its prompt, and the payload it sends to create_visit (GOO-706).
 *
 * The save rules are a part Visit's (visitDraft.ts, visitPhase.ts): once sent, the payload is
 * frozen and a retry resends it under the same key, because create_visit answers a key it has seen
 * before it checks anything else. Only a clock refusal, which proves nothing is stored under the
 * key, re-times it. The times and the note's trim are the Visit's own helpers.
 *
 * Pure: the screen passes the clock in.
 */

import { selectSelfFindingPrompts, type SelfFindingPrompt } from '../../services/selfFindingPrompts';
import type { CreateSelfFindingVisitInput } from '../../supabase/journal';
import { visitNoteForSave, visitTimes } from '../visit/visitDraft';
import type { VisitPhase } from '../visit/visitPhase';
import { SELF_FINDING_LABEL_WORDS } from './selfFindingCopy';

export type SelfFindingLabel = (typeof SELF_FINDING_LABEL_WORDS)[number];

/** Both are optional: the server requires neither a label nor a note. */
export interface SelfFindingDraft {
  readonly label: SelfFindingLabel | null;
  readonly note: string;
}

export const EMPTY_SELF_FINDING_DRAFT: SelfFindingDraft = Object.freeze({ label: null, note: '' });

/** Tapping the chosen word again clears it. */
export function withLabelTapped(draft: SelfFindingDraft, tapped: SelfFindingLabel): SelfFindingDraft {
  return { ...draft, label: draft.label === tapped ? null : tapped };
}

export function withSelfFindingNote(draft: SelfFindingDraft, note: string): SelfFindingDraft {
  return { ...draft, note };
}

/** One of the three words, or null for anything else: a stored label the app no longer offers. */
export function selfFindingLabelWord(raw: string | null): SelfFindingLabel | null {
  return SELF_FINDING_LABEL_WORDS.find((word) => word === raw) ?? null;
}

const HOUR_MS = 3_600_000;

/**
 * Where the prompts start for a practice opened at `startedMs`: the hours since the epoch. It
 * needs no read, so the first prompt is on screen at once and never swaps under the user when a
 * list arrives. Practices opened in different hours start on different prompts, and one opened at
 * the same time each day moves on by three (24 mod 7), which visits all seven.
 */
export function selfFindingStartOffset(startedMs: number): number {
  return Math.floor(startedMs / HOUR_MS);
}

/** The prompt shown after `turns` taps of "Another prompt", wrapping round the seven. */
export function selfFindingPromptAt(offset: number, turns: number): SelfFindingPrompt {
  const [prompt] = selectSelfFindingPrompts(offset + turns, 1);
  return prompt;
}

/** Minted once per screen instance, and never again when a practice is re-timed. */
export function selfFindingClientKey(startedMs: number): string {
  return `self-finding:${startedMs}`;
}

export interface SelfFindingStart {
  readonly startedMs: number;
  readonly clientKey: string;
  readonly offset: number;
}

/** When the practice started, the key its saves carry and where its prompts begin. */
export function selfFindingStart(nowMs: number): SelfFindingStart {
  return { startedMs: nowMs, clientKey: selfFindingClientKey(nowMs), offset: selfFindingStartOffset(nowMs) };
}

export function createSelfFindingVisitInput(args: {
  promptId: string;
  clientKey: string;
  startedMs: number;
  nowMs: number;
  draft: SelfFindingDraft;
}): CreateSelfFindingVisitInput {
  return {
    promptId: args.promptId,
    ...visitTimes(args.startedMs, args.nowMs),
    label: args.draft.label,
    note: visitNoteForSave(args.draft.note),
    clientKey: args.clientKey,
  };
}

/**
 * What Save sends. The first send builds the payload from the draft; after that the sent payload
 * goes again unchanged, and after a clock refusal it goes with new times and the same key.
 */
export function selfFindingPayloadToSend(
  sent: CreateSelfFindingVisitInput | null,
  phase: VisitPhase,
  fresh: Parameters<typeof createSelfFindingVisitInput>[0],
): CreateSelfFindingVisitInput {
  if (sent === null) return createSelfFindingVisitInput(fresh);
  return phase.kind === 'failed' && phase.refusal === 'clock'
    ? { ...sent, ...visitTimes(fresh.startedMs, fresh.nowMs) }
    : sent;
}
