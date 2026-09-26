/**
 * Where a part Visit's save stands, and what the screen offers for it (GOO-609).
 *
 * ONCE A PAYLOAD IS SENT, THE INPUTS STAY LOCKED, whatever comes back. create_visit answers a key
 * it has seen with the stored id before it checks anything else, so a retry resends the frozen
 * payload (visitDraft.ts), and an input edited after a send would show words the server may never
 * have stored. Only a clock refusal, which proves nothing is stored under the key, re-times it.
 *
 * Pure: the screen passes the clock in, and every string comes from VISIT_COPY.
 */

import type { DepthConsentStatus } from '../../data/depthConsent';
import type { UnblendingPrompt } from '../../data/unblendingPrompts';
import type { CreatePartVisitInput } from '../../supabase/journal';
import { VISIT_COPY } from './visitCopy';
import { createPartVisitInput, retimedVisitInput, visitClientKey } from './visitDraft';
import { visitSaveCanRetry, type VisitSaveRefusal } from './visitErrors';
import type { VisitPromptChoice } from './visitPrompt';

export type VisitPhase =
  | { kind: 'draft' }
  | { kind: 'saving' }
  | { kind: 'saved'; visitId: string }
  | { kind: 'failed'; refusal: VisitSaveRefusal };

export interface VisitFooter {
  /** False once saved: the saved panel replaces the Save button and carries its own way back. */
  showSave: boolean;
  saveLabel: string;
  saveDisabled: boolean;
  /** A save is in flight. */
  busy: boolean;
  /** The stance picker and the note are read-only. */
  inputsLocked: boolean;
  /** Why the last save failed, or null. */
  message: string | null;
  /** After a refusal a retry cannot clear, the way back replaces the way forward. */
  showBackToPart: boolean;
}

/**
 * The footer's words. A self-finding practice (GOO-706) saves through the same states with its own
 * copy, so the state machine is shared and only the words differ.
 */
export interface VisitFooterCopy {
  readonly save: string;
  readonly saving: string;
  readonly tryAgain: string;
  /** Why a save failed, one line per refusal. */
  readonly failed: Readonly<Record<VisitSaveRefusal, string>>;
}

export const VISIT_FOOTER_COPY: VisitFooterCopy = {
  save: VISIT_COPY.save,
  saving: VISIT_COPY.saving,
  tryAgain: VISIT_COPY.tryAgain,
  failed: {
    withdrawn: VISIT_COPY.failedWithdrawn,
    account_changed: VISIT_COPY.failedAccount,
    part_gone: VISIT_COPY.failedPartGone,
    clock: VISIT_COPY.failedClock,
    rejected: VISIT_COPY.failedRejected,
    retry: VISIT_COPY.failedRetry,
  },
};

/** `sent` is whether a payload has gone out from this screen instance. */
export function visitFooter(
  phase: VisitPhase,
  promptReady: boolean,
  sent: boolean,
  copy: VisitFooterCopy = VISIT_FOOTER_COPY,
): VisitFooter {
  const refusal = phase.kind === 'failed' ? phase.refusal : null;
  const canRetry = refusal !== null && visitSaveCanRetry(refusal);
  const stuck = refusal !== null && !canRetry;
  const saving = phase.kind === 'saving';
  return {
    showSave: phase.kind !== 'saved',
    saveLabel: saving ? copy.saving : canRetry ? copy.tryAgain : copy.save,
    saveDisabled: !promptReady || saving || phase.kind === 'saved' || stuck,
    busy: saving,
    inputsLocked: sent,
    message: refusal === null ? null : copy.failed[refusal],
    showBackToPart: stuck,
  };
}

/**
 * What Save sends. The first send builds the payload from the draft; after that the sent payload
 * goes again unchanged, and after a clock refusal it goes with new times and the same key.
 */
export function visitPayloadToSend(
  sent: CreatePartVisitInput | null,
  phase: VisitPhase,
  fresh: Parameters<typeof createPartVisitInput>[0],
): CreatePartVisitInput {
  if (sent === null) return createPartVisitInput(fresh);
  return phase.kind === 'failed' && phase.refusal === 'clock'
    ? retimedVisitInput(sent, fresh.startedMs, fresh.nowMs)
    : sent;
}

export interface VisitStart {
  readonly startedMs: number;
  readonly clientKey: string;
}

/**
 * When a Visit started and the key its saves carry: minted when the screen opens, and again on
 * every account switch that restarts it. A claimed account keeps the Visits it took over, so the
 * old key could answer a new note with an earlier Visit's id.
 */
export function visitStart(partId: string, nowMs: number): VisitStart {
  return { startedMs: nowMs, clientKey: visitClientKey(partId, nowMs) };
}

/**
 * The prompt the screen asks. The first ready choice is frozen for the screen's life, so a consent
 * read again or a role change while it is open never swaps the question under an answer or takes
 * it away. The unavailable state shows only while no prompt is frozen: before one was, or after
 * the go-deeper row withdrew it (frozenAfterConsentChange).
 */
export function shownVisitPrompt(frozen: UnblendingPrompt | null, choice: VisitPromptChoice): VisitPromptChoice {
  return frozen === null ? choice : { kind: 'ready', prompt: frozen };
}

/**
 * The frozen prompt after the part's go-deeper row wrote a change (depthConsentChanged). Anything
 * but a grant takes an exile-forward prompt away while nothing has been sent, so a revoke stops the
 * exile prompt. Once a payload went out the prompt stays: a retry resends that payload, and the
 * server may already hold it.
 */
export function frozenAfterConsentChange(
  frozen: UnblendingPrompt | null,
  status: DepthConsentStatus,
  sent: boolean,
): UnblendingPrompt | null {
  return frozen !== null && frozen.exileForward && status !== 'granted' && !sent ? null : frozen;
}
