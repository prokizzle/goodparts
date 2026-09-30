/**
 * The recall-answer request and its reply (GOO-788), as pure shapes.
 *
 * The app's keyword selection is the evidence: the request carries exactly the ids and kinds
 * `recallPreflight` selected, so the server can re-check them and compose only from them, and the
 * answer gate's `foreign_cite` rule holds the answer to the same set.
 *
 * Any error from the function call, a 404 for a function that is not deployed and a 503 among
 * them, is a failed fetch. It is never read as an empty answer.
 *
 * Pure: no I/O, no clock, no mutation of its inputs.
 */

import type { RecallCandidateKind, RecallSelection } from './groundedRecall';
import type { RecallFetch } from './recallOutcome';

/** Longest question the function accepts; the input's maxLength. recall-contract.json holds it too. */
export const RECALL_MAX_QUESTION_LENGTH = 500;

export interface RecallRequestBody {
  readonly question: string;
  readonly evidence: readonly { readonly id: string; readonly kind: RecallCandidateKind }[];
}

export function recallRequestBody(
  question: string,
  selection: Extract<RecallSelection, { verdict: 'enough' }>,
): RecallRequestBody {
  return {
    question: question.trim(),
    evidence: selection.evidence.map(({ id, kind }) => ({ id, kind })),
  };
}

/** A supabase-js `functions.invoke` result as a recall fetch. */
export function recallFetchFromInvoke(result: { readonly data: unknown; readonly error: unknown }): RecallFetch {
  if (result.error !== null && result.error !== undefined) return { ok: false, error: result.error };
  return { ok: true, answer: result.data };
}
