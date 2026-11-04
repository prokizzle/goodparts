/**
 * Where an unsent letter stands (GOO-787), and what the screen offers for it. Pure: every string
 * comes from LETTER_COPY or the journal's own gate lines.
 *
 * Nothing is written before Save, or before a recorded take stops, so leaving at any step saves
 * nothing.
 *
 * ONCE A TYPED LETTER IS SENT, ITS WORDS AND ADDRESSEE STAY LOCKED while a retry could still land
 * on it: submit_entry answers a client key it has seen with the entry it stored, so a retry resends
 * the frozen payload, and words edited after a send would show a letter the server may never have
 * stored. Only a refusal that proves nothing was stored (too few words, an addressee the door
 * refused) unlocks them.
 */

import { gateRejectionMessage, isTrialExhaustedError } from '../../data/trial';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import { shouldDropLetterAddressee } from '../../services/transcriptionQueue';
import type { UnsentLetterAddressee } from '../../services/unsentLetterAddressee';
import { withoutPostgrestDetail } from '../../utils/errors';
import type { TakeOutcome } from '../recording/takeOutcomes';
import { LETTER_COPY } from './letterCopy';
import { isSelfKind, meetsMinimumWords, type LetterDraft } from './letterDraft';
import { rosterAddressee, type LetterRoster } from './letterRoster';

/** The screen's steps: who the letter is to (the kind, then the part or person), then the words. */
export type LetterStep = 'kind' | 'addressee' | 'compose';

/** The step a draft opens on: as far as it already reaches. */
export function initialLetterStep(draft: LetterDraft, roster: LetterRoster): LetterStep {
  if (draft.kind === null) return 'kind';
  return rosterAddressee(draft, roster) === null ? 'addressee' : 'compose';
}

/** After a kind is chosen: a letter to oneself names no one, so it goes straight to the words. */
export function stepAfterKind(draft: LetterDraft): LetterStep {
  return isSelfKind(draft.kind) ? 'compose' : 'addressee';
}

export type LetterSaveRefusal = 'too_short' | 'gate' | 'addressee' | 'account_changed' | 'retry';

export type LetterSavePhase =
  | { kind: 'draft' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'failed'; refusal: LetterSaveRefusal; message: string };

export interface LetterSaveFailure {
  refusal: LetterSaveRefusal;
  message: string;
}

/**
 * Why a typed letter's save failed. `sessionCurrent` is false when the account moved while it was
 * in flight: whatever the server said, it no longer speaks for this screen.
 */
export function letterSaveFailure(error: unknown, sessionCurrent: boolean): LetterSaveFailure {
  if (!sessionCurrent || isSessionMismatch(error)) return { refusal: 'account_changed', message: LETTER_COPY.failedAccount };
  // The journal's free-entries line says "tap Retry", its card's button. This screen's button reads
  // Try again, so a letter refused for the free entries gets its own line (goodparts-zqph).
  if (isTrialExhaustedError(error)) return { refusal: 'gate', message: LETTER_COPY.failedTrial };
  const gate = gateRejectionMessage(error);
  if (gate !== null) return { refusal: 'gate', message: gate };
  const message = typeof (error as { message?: unknown } | null)?.message === 'string'
    ? withoutPostgrestDetail((error as { message: string }).message)
    : '';
  if (message === 'transcript_too_short') return { refusal: 'too_short', message: LETTER_COPY.failedTooShort };
  if (shouldDropLetterAddressee(error)) return { refusal: 'addressee', message: LETTER_COPY.failedAddressee };
  return { refusal: 'retry', message: LETTER_COPY.failedRetry };
}

/** Refused before anything was stored, so the words and the addressee can change before a retry. */
export function refusalUnlocks(refusal: LetterSaveRefusal): boolean {
  return refusal === 'too_short' || refusal === 'addressee';
}

function unlocked(phase: LetterSavePhase): boolean {
  return phase.kind === 'failed' && refusalUnlocks(phase.refusal);
}

export interface LetterFooter {
  saveLabel: string;
  saveDisabled: boolean;
  /** A save is in flight. */
  busy: boolean;
  /** The words and the addressee are read-only. */
  inputsLocked: boolean;
  /** Why the last save failed, or null. */
  message: string | null;
  /** A quiet line while the words are still under the minimum, or null. */
  hint: string | null;
  /** The account changed under the save, so the way back replaces the way forward. */
  showBackHome: boolean;
}

/** `sent` is whether a payload has gone out from this screen instance. */
export function letterFooter(phase: LetterSavePhase, sent: boolean, text: string): LetterFooter {
  const refusal = phase.kind === 'failed' ? phase.refusal : null;
  const stuck = refusal === 'account_changed';
  const saving = phase.kind === 'saving';
  const locked = sent && !unlocked(phase);
  const enough = meetsMinimumWords(text);
  return {
    saveLabel: saving ? LETTER_COPY.saving : refusal !== null && !stuck && locked ? LETTER_COPY.tryAgain : LETTER_COPY.save,
    saveDisabled: saving || stuck || phase.kind === 'saved' || !enough,
    busy: saving,
    inputsLocked: locked,
    message: phase.kind === 'failed' ? phase.message : null,
    hint: !enough && text.trim() !== '' ? LETTER_COPY.fewWords : null,
    showBackHome: stuck,
  };
}

export interface LetterPayload {
  readonly text: string;
  readonly addressee: UnsentLetterAddressee;
}

/**
 * What Save sends. The first send, and a send after a refusal that stored nothing, takes the draft
 * as it stands; any other retry resends the frozen payload.
 */
export function letterPayloadToSend(
  sent: LetterPayload | null,
  phase: LetterSavePhase,
  fresh: LetterPayload,
): LetterPayload {
  return sent === null || unlocked(phase) ? fresh : sent;
}

/** A recorded letter's take, as the screen reads it from the recording flow. */
export type LetterTakeState = 'idle' | 'recording' | 'settling' | 'saved' | 'failed';

export interface LetterTakeInputs {
  /** takeOutcomes[promptKey]: this letter's last stopped take, saved or not. */
  outcome: TakeOutcome | undefined;
  /** A take for this letter's key is in flight. */
  inFlight: boolean;
  /** A take for this letter's key was seen recording, so its save outcome is on its way. */
  recorded: boolean;
}

export function letterTakeState({ outcome, inFlight, recorded }: LetterTakeInputs): LetterTakeState {
  if (inFlight) return 'recording';
  if (outcome === 'saved') return 'saved';
  if (outcome === 'failed') return 'failed';
  return recorded ? 'settling' : 'idle';
}

/** A recorded letter's line under Record: only a failed save has one. */
export function letterTakeMessage(state: LetterTakeState): string | null {
  return state === 'failed' ? LETTER_COPY.failedRecording : null;
}

/** Record's words: a failed take is recorded again. */
export function letterRecordLabel(state: LetterTakeState): string {
  return state === 'failed' ? LETTER_COPY.recordAgain : LETTER_COPY.record;
}

/** While a take records or settles, who the letter is to and how it is written stay put. */
export function letterTakeLocks(state: LetterTakeState): boolean {
  return state === 'recording' || state === 'settling';
}
