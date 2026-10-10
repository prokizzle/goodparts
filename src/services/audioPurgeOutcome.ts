// What the account-deletion audio purge actually achieved, as a value.
//
// The purge itself stays best-effort — a user who asked to be deleted must not be blocked
// because a storage call failed. What changes is that "it failed" stops being invisible.
// Previously a list error, a failed remove and a thrown exception were all indistinguishable
// from "the bucket was empty", and the UI reported the deletion as complete in every case.
//
// Complete here means one specific thing: every page we listed, we then removed without the
// provider objecting. It does NOT mean the bucket is provably empty — only a re-read could
// say that, and after delete_account the caller no longer holds a credential that could do
// the reading. So the honest vocabulary is "confirmed removed" versus "not confirmed", never
// "gone" versus "not gone".
//
// Anything not confirmed is not lost: delete_account registers the residue server-side
// (deletion_register) inside the same transaction as the cascade, so a drain can finish the
// job. This type exists so the UI can say which of the two happened.

export type AudioPurgeUnconfirmedReason =
  /** Listing the prefix failed, so we do not know what was there. */
  | 'list-failed'
  /** The provider rejected a removal, so at least one object is still present. */
  | 'remove-failed'
  /** The storage call threw (offline, native module, auth). */
  | 'threw'
  /** We hit the page ceiling with objects still listed — more remain than we walked. */
  | 'page-limit';

export type AudioPurgeOutcome =
  | { readonly kind: 'confirmed' }
  | { readonly kind: 'unconfirmed'; readonly reason: AudioPurgeUnconfirmedReason };

export const AUDIO_PURGE_CONFIRMED: AudioPurgeOutcome = { kind: 'confirmed' };

export function audioPurgeUnconfirmed(reason: AudioPurgeUnconfirmedReason): AudioPurgeOutcome {
  return { kind: 'unconfirmed', reason };
}

/** Everything one account deletion managed to confirm, client side and server side. */
export interface DeletionOutcome {
  /** What the client's own storage purge achieved. */
  readonly audio: AudioPurgeOutcome;
  /**
   * Artifacts delete_account registered for the drain and has not erased yet.
   *
   * Independent of `audio`: the RPC also registers `entries.transcript_provider_id` values,
   * which the client's bucket purge never touches. An account can therefore have a perfectly
   * confirmed audio purge while an AssemblyAI transcript is still outstanding.
   */
  readonly outstandingArtifacts: number;
  /**
   * Whether `outstandingArtifacts` is an ANSWER or merely the absence of one.
   *
   * The count is assembled from two calls, and the claim-erasure one is best-effort: a
   * dropped connection, a busy claim gate or an unreadable claim store all leave the client
   * unable to say what the server registered for the anonymous sources. It used to report 0
   * in every one of those cases, which reads identically to "nothing outstanding" — so a
   * deletion whose residue was simply never learned announced itself as fully confirmed.
   *
   * False means "we do not know", which is not the same as "there is residue" and is exactly
   * why it cannot be folded into the number.
   */
  readonly residueKnown: boolean;
  /**
   * The server reported a transcription-provider copy whose erase is not confirmed yet
   * (GOO-1046: delete_account(p_with_providers), status 'requested_unconfirmed'). False when it
   * reported none, and when a server before GOO-1046 could not say: the partial copy's
   * "recordings or transcripts" still covers that case.
   */
  readonly providerCopiesUnconfirmed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Whether delete_account(p_with_providers)'s answer names a provider copy not yet confirmed erased. */
function providerCopiesUnconfirmed(answer: unknown): boolean {
  if (!isRecord(answer) || !isRecord(answer.providers)) return false;
  return Object.values(answer.providers).some((copy) => isRecord(copy) && copy.status === 'requested_unconfirmed');
}

/**
 * True when the deletion can be described to the user as fully carried out.
 *
 * Deliberately not `outcome.audio.kind === 'confirmed'` at the call sites: the question the UI
 * asks is "may I claim this is done", and naming it that way makes the wrong answer harder to
 * write by accident. All three have to agree — reporting complete deletion on the strength of
 * the audio alone contradicted the copy the user had just been shown, and reporting it on an
 * artifact count nobody managed to fetch is the same mistake one layer down.
 */
export function deletionFullyConfirmed(
  outcome: Pick<DeletionOutcome, 'audio' | 'outstandingArtifacts' | 'residueKnown'>,
): boolean {
  return (
    outcome.audio.kind === 'confirmed' &&
    outcome.residueKnown &&
    outcome.outstandingArtifacts === 0
  );
}

/** What the claim erasure learned about the anonymous accounts owed to this one. */
export interface ClaimedErasure {
  readonly artifacts: number;
  /** False when the erasure could not find out; see DeletionOutcome.residueKnown. */
  readonly known: boolean;
}

/**
 * Folds the three halves of one deletion into what the UI reports (GOO-550). This used to be a
 * nested ternary inside deleteAccount, in a file outside the coverage gate, and a defect in
 * exactly this math shipped there once (#481).
 *
 * `residue` is delete_account's return value: a count, or GOO-1046's {residue, providers}, whose
 * residue is that same count. A server whose delete_account still returns void
 * sends null, and null is UNKNOWN, not zero: that server has no deletion_register and nothing
 * sweeps its residue. When it does return a count, that count already includes every
 * outstanding register row under the uid, the anonymous-source ones included, so the claim
 * artifacts are never added on top.
 */
export function summarizeDeletion(parts: {
  audio: AudioPurgeOutcome;
  residue: unknown;
  claimed: ClaimedErasure;
}): DeletionOutcome {
  const { audio, claimed } = parts;
  const residue = isRecord(parts.residue) ? parts.residue.residue : parts.residue;
  const residueCounted = typeof residue === 'number';
  let outstandingArtifacts = 0;
  if (residueCounted) outstandingArtifacts = residue;
  else if (claimed.known) outstandingArtifacts = claimed.artifacts;
  return {
    audio,
    outstandingArtifacts,
    residueKnown: residueCounted && claimed.known,
    providerCopiesUnconfirmed: providerCopiesUnconfirmed(parts.residue),
  };
}
