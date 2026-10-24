// Sending a reviewed import (GOO-784, GOO-621): the collection grant first, then `import_entries`.
// The network and the consent gate are passed in, so the order is tested without either.

import { importRefusal, type ImportRefusal } from './importRefusal';
import type { ImportEntryPayload } from './importCaps';
import type { ImportReviewReady } from './importReview';
import type { ImportSourceKind } from './importSourceKind';
import { isCollectionGrantRequiredError, serverGrantRefusalOr, type CollectionGrantStatus } from '../collectionGrant';

export interface ImportEntriesRequest {
  readonly sourceKind: ImportSourceKind;
  readonly entries: readonly ImportEntryPayload[];
  readonly clientKey: string;
  /** The account the key was minted for, sent as the expected caller. */
  readonly expectedUid: string;
}

export interface SubmitImportDeps {
  /** GOO-918's `requireCollectionGrant`: resolves only with the grant held. */
  readonly requireGrant: (uid: string) => Promise<void>;
  /** Resolves the batch id. */
  readonly importEntries: (request: ImportEntriesRequest) => Promise<string>;
}

export type SubmitImportOutcome =
  | { readonly kind: 'consent_required'; readonly status: Exclude<CollectionGrantStatus, 'granted'> }
  | { readonly kind: 'admitted'; readonly batchId: string }
  | { readonly kind: 'refused'; readonly refusal: ImportRefusal; readonly error: unknown };

/** Null with the grant held; otherwise why not. Any other failure reads as 'unknown': fail closed. */
async function grantRefusal(deps: SubmitImportDeps, uid: string): Promise<Exclude<CollectionGrantStatus, 'granted'> | null> {
  try {
    await deps.requireGrant(uid);
    return null;
  } catch (error) {
    return isCollectionGrantRequiredError(error) ? error.status : 'unknown';
  }
}

/** Never uploads without the grant, and never rejects. */
export async function submitJournalImport(
  input: { readonly uid: string; readonly review: ImportReviewReady; readonly clientKey: string },
  deps: SubmitImportDeps,
): Promise<SubmitImportOutcome> {
  const refused = await grantRefusal(deps, input.uid);
  if (refused) return { kind: 'consent_required', status: refused };
  try {
    const batchId = await deps.importEntries({
      sourceKind: input.review.sourceKind,
      entries: input.review.payload,
      clientKey: input.clientKey,
      expectedUid: input.uid,
    });
    return { kind: 'admitted', batchId };
  } catch (raw) {
    // GOO-1020: the server refusing for want of a recorded grant is the gate's `unknown`, so the
    // reviewed import is kept and offered again, as when the grant cannot be checked.
    const error = serverGrantRefusalOr(raw);
    if (isCollectionGrantRequiredError(error)) return { kind: 'consent_required', status: error.status };
    return { kind: 'refused', refusal: importRefusal(error), error };
  }
}
