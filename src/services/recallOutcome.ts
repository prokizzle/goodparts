/**
 * What one recall ask comes to (GOO-789, under GOO-650), from the gates and the fetch.
 *
 * Every way an ask can end has its own kind, so a screen never has to guess:
 *
 *   - `support` comes first, for a question that carries crisis language (decision 019). No
 *     answer is composed from the journal; the copy points to people instead. An answer that
 *     passed the gate but itself carries crisis language (composed from entries that hold it)
 *     is also `support`, never a plain answer.
 *   - `thin` and `failed` never merge. Thin is an honest refusal about what the journal holds;
 *     failed means nothing was answered. A missing or broken result is always `failed`, never an
 *     empty answer.
 *   - `failed.canRetry` is false only when an answer arrived and did not hold up against the
 *     evidence (recallAnswerGate.ts). Asking again would compose from the same evidence. A reply
 *     that is not an answer at all (a null body, an unknown refusal reason) is `malformed` and
 *     retryable: nothing was answered, so the "didn't hold up" copy would be false.
 *   - `recallPreflight` says, before any network call, whether to fetch at all. A crisis
 *     question, an empty question, the cooldown and thin evidence never reach the model.
 *   - `cooldown` carries no remaining time, because recall shows no numbers (decision 018).
 *
 * No outcome carries a share, export or persist field: recall Q&A is private and never stored
 * (decision 031).
 *
 * Pure: no I/O, no clock, no mutation of its inputs.
 */

import { isProcessingWithdrawnRefusal } from './consentGate';
import { detectCrisisSignal } from './crisisSignal';
import type { GroundedRecallResult, RecallSelection } from './groundedRecall';
import {
  type RecallAnswerRejection,
  type RecallRosterItem,
  gateRecallAnswer,
} from './recallAnswerGate';

export type RecallOutcome =
  | { readonly kind: 'answered'; readonly text: string; readonly citeIds: readonly string[] }
  | { readonly kind: 'thin' }
  | { readonly kind: 'cooldown' }
  | { readonly kind: 'empty_question' }
  | { readonly kind: 'withdrawn' }
  | { readonly kind: 'support' }
  | { readonly kind: 'failed'; readonly canRetry: boolean };

/** What the caller's request for an answer came back with: a reply, or what it threw. */
/** What a caller does before any network call: show an outcome, or fetch an answer for this selection. */
export type RecallPreflight =
  | RecallOutcome
  | { readonly kind: 'fetch'; readonly selection: Extract<RecallSelection, { verdict: 'enough' }> };

export type RecallFetch =
  | { readonly ok: true; readonly answer: unknown }
  | { readonly ok: false; readonly error: unknown };

const THIN: RecallOutcome = Object.freeze({ kind: 'thin' });
const COOLDOWN: RecallOutcome = Object.freeze({ kind: 'cooldown' });
const EMPTY_QUESTION: RecallOutcome = Object.freeze({ kind: 'empty_question' });
const WITHDRAWN: RecallOutcome = Object.freeze({ kind: 'withdrawn' });
const SUPPORT: RecallOutcome = Object.freeze({ kind: 'support' });
const FAILED_RETRY: RecallOutcome = Object.freeze({ kind: 'failed', canRetry: true });
const FAILED_FINAL: RecallOutcome = Object.freeze({ kind: 'failed', canRetry: false });

/** The server's refusal replies (the worker's `RecallEvidenceRead` reasons), by reason. */
const SERVER_REPLIES: Readonly<Record<string, RecallOutcome>> = Object.freeze({
  thin: THIN,
  withdrawn: WITHDRAWN,
  lookup_failed: FAILED_RETRY,
  invalid_input: FAILED_RETRY,
});

/**
 * A gate rejection's outcome. Thin stays thin; a reply that was not an answer may be retried;
 * everything else is an answer that did not hold up.
 */
const REJECTIONS: Readonly<Record<RecallAnswerRejection, RecallOutcome>> = Object.freeze({
  thin: THIN,
  malformed: FAILED_RETRY,
  uncited: FAILED_FINAL,
  foreign_cite: FAILED_FINAL,
  no_entry_cite: FAILED_FINAL,
  unlisted_mention: FAILED_FINAL,
});

/** The outcome for a known server refusal reply, else null. */
function serverReply(answer: unknown): RecallOutcome | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const { reason } = answer as { readonly reason?: unknown };
  if (typeof reason !== 'string' || !Object.hasOwn(SERVER_REPLIES, reason)) return null;
  return SERVER_REPLIES[reason];
}

function failedFetch(error: unknown): RecallOutcome {
  return isProcessingWithdrawnRefusal(error) ? WITHDRAWN : FAILED_RETRY;
}

/** Whether to fetch an answer at all, decided before any network call. */
export function recallPreflight(input: {
  readonly question: string;
  readonly gate: GroundedRecallResult;
}): RecallPreflight {
  const { question, gate } = input;
  if (detectCrisisSignal([question]).detected) return SUPPORT;

  if (!gate.ok) {
    if (gate.error === 'empty_question') return EMPTY_QUESTION;
    if (gate.error === 'cooldown') return COOLDOWN;
    return FAILED_RETRY;
  }
  if (gate.verdict === 'thin') return THIN;
  return { kind: 'fetch', selection: gate };
}

export function recallOutcome(input: {
  readonly question: string;
  readonly gate: GroundedRecallResult;
  readonly fetch?: RecallFetch;
  readonly roster: readonly RecallRosterItem[];
  /** Each selected entry's text by id; see gateRecallAnswer. */
  readonly entryTexts?: Readonly<Record<string, string>>;
}): RecallOutcome {
  const { question, gate, fetch, roster, entryTexts } = input;
  const preflight = recallPreflight({ question, gate });
  if (preflight.kind !== 'fetch') return preflight;

  if (fetch === undefined) return FAILED_RETRY;
  if (!fetch.ok) return failedFetch(fetch.error);

  const reply = serverReply(fetch.answer);
  if (reply !== null) return reply;

  const verdict = gateRecallAnswer({ selection: preflight.selection, answer: fetch.answer, roster, entryTexts });
  if (!verdict.ok) return REJECTIONS[verdict.reason];
  if (detectCrisisSignal([verdict.text]).detected) return SUPPORT;
  return { kind: 'answered', text: verdict.text, citeIds: verdict.citeIds };
}
