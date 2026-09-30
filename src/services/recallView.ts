/**
 * What the ask screen shows for one recall outcome (GOO-788): the line, whether a retry control
 * appears, whether the crisis resources render, and the citation chips.
 *
 * An answer is shown only with at least one tappable ENTRY citation. The gates already require an
 * entry cite, but a chip also has to resolve against the records on this device; when none does
 * (the entry was deleted while the answer was composed, say), the answer is not shown, and the line
 * says its entries are gone from the device rather than that it did not hold up.
 *
 * A refusal decided before any fetch (the cooldown, an empty question) does not wipe an answer on
 * screen: `viewAfterPreflight` keeps the answer and its chips and puts the refusal under them as
 * a `notice`.
 *
 * Nothing here counts or dates anything, and no view carries a share or persist field.
 *
 * Pure: no I/O, no clock, no mutation of its inputs.
 */

import { RECALL_COPY } from '../components/recall/recallCopy';
import type { RecallOutcome } from './recallOutcome';

export type RecallCitationKind = 'entry' | 'part' | 'person' | 'situation';

export type RecallCitationHref =
  | { readonly pathname: '/entry/[id]'; readonly params: { readonly id: string } }
  | { readonly pathname: '/part/[id]'; readonly params: { readonly id: string } }
  | { readonly pathname: '/mention/[id]'; readonly params: { readonly id: string } };

/** One chip under an answer: a record the answer cites, and where it opens. */
export interface RecallCitation {
  readonly id: string;
  readonly kind: RecallCitationKind;
  readonly label: string;
  readonly a11yLabel: string;
  readonly href: RecallCitationHref;
}

export type RecallViewTone = 'answer' | 'thin' | 'failed' | 'notice' | 'support';

export interface RecallView {
  readonly tone: RecallViewTone;
  readonly body: string;
  readonly hint?: string;
  /** A refusal shown under an answer that stays on screen (viewAfterPreflight). */
  readonly notice?: string;
  readonly showRetry: boolean;
  readonly showSupportResources: boolean;
  readonly citations: readonly RecallCitation[];
}

const NONE: readonly RecallCitation[] = Object.freeze([]);

function notice(body: string): RecallView {
  return { tone: 'notice', body, showRetry: false, showSupportResources: false, citations: NONE };
}

function failed(body: string, showRetry: boolean): RecallView {
  return { tone: 'failed', body, showRetry, showSupportResources: false, citations: NONE };
}

function answered(text: string, citations: readonly RecallCitation[]): RecallView {
  if (!citations.some((citation) => citation.kind === 'entry')) return failed(RECALL_COPY.sourceGone, false);
  return { tone: 'answer', body: text, showRetry: false, showSupportResources: false, citations };
}

export function recallView(outcome: RecallOutcome, citations: readonly RecallCitation[]): RecallView {
  switch (outcome.kind) {
    case 'answered':
      return answered(outcome.text, citations);
    case 'thin':
      return {
        tone: 'thin',
        body: RECALL_COPY.thin,
        hint: RECALL_COPY.thinHint,
        showRetry: false,
        showSupportResources: false,
        citations: NONE,
      };
    case 'failed':
      return outcome.canRetry ? failed(RECALL_COPY.failed, true) : failed(RECALL_COPY.failedFinal, false);
    case 'invalid_question':
      return notice(RECALL_COPY.invalidQuestion);
    case 'rate_limited':
      return notice(RECALL_COPY.rateLimited);
    case 'cooldown':
      return notice(RECALL_COPY.cooldown);
    case 'empty_question':
      return notice(RECALL_COPY.emptyQuestion);
    case 'withdrawn':
      return notice(RECALL_COPY.withdrawn);
    case 'support':
      return { tone: 'support', body: RECALL_COPY.support, showRetry: false, showSupportResources: true, citations: NONE };
    default:
      return unreachable(outcome);
  }
}

/**
 * What shows after a refusal decided before any fetch, given what is on screen. An answer stays,
 * with the refusal's line under it, so a stray second send never hides the answer it is about.
 * Anything else, or a refusal that is not a notice (support, thin), replaces the view.
 */
export function viewAfterPreflight(current: RecallView | null, next: RecallView): RecallView {
  if (current?.tone === 'answer' && next.tone === 'notice') return { ...current, notice: next.body };
  return next;
}

/** The switch above is exhaustive; this makes the compiler say so, and throws if a new kind slips by. */
function unreachable(outcome: never): never {
  throw new Error(`Unknown recall outcome: ${JSON.stringify(outcome)}`);
}
