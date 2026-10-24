import * as Sentry from '@sentry/react-native';
import { isExpectedGateRejection } from '../data/trial';
import { serverGrantRefusalOr } from '../services/collectionGrant';
import { isSessionMismatch } from '../supabase/expectedCaller';
import { asServerGrantRefusal } from '../services/collectionGrant';
import type { SubmitEntryOptions } from '../supabase/journalEntries';
import type { EntryLetter } from '../data/model';
import type { UnsentLetterAddressee } from '../services/unsentLetterAddressee';
import { toError } from '../utils/errors';
import { sortByCreatedAtDesc } from './dateHelpers';
import type { EntrySubmitOptions, FSEntry } from './journalStoreTypes';
import {
  RELOAD_TIMEOUT_MS,
  SUBMIT_HOOK_TIMEOUT_MS,
  SUBMIT_TIMEOUT_MESSAGE,
  SUBMIT_TIMEOUT_MS,
  withStoreTimeout,
} from './journalStoreHelpers';
import type { SessionScope } from './sessionScope';

export interface SubmitEntryDeps {
  uid: string;
  session: SessionScope;
  loadAll: () => Promise<void>;
  getEntries: () => FSEntry[];
  setEntries: (updater: (entries: FSEntry[]) => FSEntry[]) => void;
}

export interface SubmitEntryRequest {
  submit: () => Promise<string>;
  flowTag: 'submitEntry' | 'submitAudioEntry';
}

export interface EntryPlaceholder {
  transcript: string;
  status: string;
  /** The unsent letter the entry was submitted as (GOO-787), so the placeholder reads as one. */
  letter?: EntryLetter;
}

/**
 * Captures unexpected submit failures to Sentry; expected gate/session rejections are skipped, as
 * is the server's collection_grant_missing (GOO-1020), which the caller keeps and retries.
 */
export function captureSubmitFailure(error: unknown, flowTag: SubmitEntryRequest['flowTag']): void {
  if (isExpectedGateRejection(error) || isSessionMismatch(error) || asServerGrantRefusal(error)) return;
  const pgErr = error as { message?: string; code?: string; details?: string; hint?: string };
  if (__DEV__) {
    console.error(`[goodparts] ${flowTag} failed:`, {
      message: pgErr?.message,
      code: pgErr?.code,
      details: pgErr?.details,
      hint: pgErr?.hint,
    });
  }
  Sentry.captureException(toError(error), {
    tags: { flow: flowTag, code: pgErr?.code },
    extra: { message: pgErr?.message, details: pgErr?.details, hint: pgErr?.hint },
  });
}

/** Bounded submit with shared timeout and error handling. */
export async function submitEntryWithTimeout(request: SubmitEntryRequest): Promise<string> {
  try {
    return await withStoreTimeout(request.submit(), SUBMIT_TIMEOUT_MS, SUBMIT_TIMEOUT_MESSAGE);
  } catch (e) {
    // GOO-1020: the server's collection-grant refusal comes out as the client gate's own `unknown`
    // refusal, which every caller keeps and retries. A gate working, so captureSubmitFailure skips it.
    captureSubmitFailure(e, request.flowTag);
    throw serverGrantRefusalOr(e);
  }
}

/**
 * Post-submit bookkeeping shared by addEntry and submitAudioEntry: hook, reload, and
 * kill-safe placeholder insertion so the pending card resolves against a visible row.
 */
export async function finalizeSubmittedEntry(
  deps: SubmitEntryDeps,
  entryId: string,
  hooks: EntrySubmitOptions | undefined,
  placeholder: EntryPlaceholder,
): Promise<string> {
  if (hooks?.onEntrySubmitted) {
    await withStoreTimeout(
      Promise.resolve(hooks.onEntrySubmitted(entryId)),
      SUBMIT_HOOK_TIMEOUT_MS,
      'Submit hook timed out',
    ).catch(() => {});
  }
  await withStoreTimeout(deps.loadAll(), RELOAD_TIMEOUT_MS, 'Reload timed out').catch(() => {});
  if (deps.session.isCurrent() && !deps.getEntries().some((e) => e.id === entryId)) {
    deps.setEntries((entries) => [
      {
        id: entryId,
        transcript: placeholder.transcript,
        status: placeholder.status,
        createdAt: new Date(),
        ...(placeholder.letter ? { letter: placeholder.letter } : {}),
        // The pending card is dropped once this returns, so the placeholder has to keep the
        // subject the take answered, or home offers that day's card again (GOO-910).
        ...(hooks?.subject ? { subject: hooks.subject } : {}),
      },
      ...entries,
    ].sort(sortByCreatedAtDesc));
  }
  return entryId;
}

/**
 * The letter a submitted entry was stored as, for its placeholder (GOO-787): the kind, the roster id
 * it named, or the typed name as the server's name snapshot. Undefined for a plain take. Without
 * it, a letter whose reload timed out would lose its tag in the feed and offer the share sheet on
 * entry detail.
 */
export function placeholderLetter(
  addressee: UnsentLetterAddressee | null | undefined,
): EntryLetter | undefined {
  if (!addressee) return undefined;
  const { partId, pendingPartName, personId, personName } = addressee as {
    partId?: string;
    pendingPartName?: string;
    personId?: string;
    personName?: string;
  };
  const name = pendingPartName ?? personName;
  return {
    kind: addressee.kind,
    ...(name !== undefined ? { name } : {}),
    ...(partId !== undefined ? { partId } : {}),
    ...(personId !== undefined ? { personId } : {}),
  };
}

/**
 * The options half of a Supabase submit: the letter addressee when the take is an unsent letter
 * (GOO-786), otherwise nothing, so the call is exactly what it was before letters existed.
 */
export function supabaseSubmitOptions(
  hooks?: Pick<EntrySubmitOptions, 'addressee'>,
): SubmitEntryOptions | undefined {
  return hooks?.addressee ? { addressee: hooks.addressee } : undefined;
}
