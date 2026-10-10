import {
  AUDIO_PURGE_CONFIRMED,
  audioPurgeUnconfirmed,
  deletionFullyConfirmed,
  summarizeDeletion,
  type AudioPurgeUnconfirmedReason,
} from '../audioPurgeOutcome';

it('treats a clean walk with no server residue as confirmed', () => {
  expect(
    deletionFullyConfirmed({ audio: AUDIO_PURGE_CONFIRMED, outstandingArtifacts: 0, residueKnown: true }),
  ).toBe(true);
});

it('refuses to claim completion when the residue count was never learned', () => {
  // A failed claim-erasure call used to report 0, which reads exactly like "nothing
  // outstanding" — so a deletion whose residue was simply never fetched announced itself as
  // fully confirmed. Unknown is not zero.
  expect(
    deletionFullyConfirmed({
      audio: AUDIO_PURGE_CONFIRMED,
      outstandingArtifacts: 0,
      residueKnown: false,
    }),
  ).toBe(false);
});

it('refuses to claim completion while the server still holds registered artifacts', () => {
  // The audio half is spotless here. The RPC also registers AssemblyAI transcripts, which the
  // client's bucket purge never touches — deciding on the audio alone told the user the
  // deletion was complete while a transcript was still outstanding.
  expect(
    deletionFullyConfirmed({ audio: AUDIO_PURGE_CONFIRMED, outstandingArtifacts: 1, residueKnown: true }),
  ).toBe(false);
});

it.each<AudioPurgeUnconfirmedReason>(['list-failed', 'remove-failed', 'threw', 'page-limit'])(
  'never claims completion after %s',
  (reason) => {
    // Every one of these was previously indistinguishable from an empty bucket, and each
    // reported the deletion as complete.
    expect(
      deletionFullyConfirmed({ audio: audioPurgeUnconfirmed(reason), outstandingArtifacts: 0, residueKnown: true }),
    ).toBe(false);
  },
);

it('carries the reason so a failure can be diagnosed rather than merely counted', () => {
  expect(audioPurgeUnconfirmed('remove-failed')).toEqual({
    kind: 'unconfirmed',
    reason: 'remove-failed',
  });
});

describe('summarizeDeletion', () => {
  const audio = AUDIO_PURGE_CONFIRMED;

  it('takes the count from delete_account when it returns one, and never adds the claim artifacts on top', () => {
    // delete_account's count already includes anonymous-source rows registered by an earlier
    // attempt, so adding them again made a retry look fully confirmed (#481).
    expect(summarizeDeletion({ audio, residue: 2, claimed: { artifacts: 3, known: true } })).toEqual({
      audio,
      outstandingArtifacts: 2,
      residueKnown: true,      providerCopiesUnconfirmed: false,
    });
  });

  it('falls back to the claim artifacts against a server whose delete_account returns nothing', () => {
    expect(summarizeDeletion({ audio, residue: null, claimed: { artifacts: 3, known: true } })).toEqual({
      audio,
      outstandingArtifacts: 3,
      residueKnown: false,      providerCopiesUnconfirmed: false,
    });
  });

  it('reports zero, as unknown, when neither side could say', () => {
    expect(summarizeDeletion({ audio, residue: undefined, claimed: { artifacts: 5, known: false } })).toEqual({
      audio,
      outstandingArtifacts: 0,
      residueKnown: false,      providerCopiesUnconfirmed: false,
    });
  });

  it('is unknown whenever the claim erasure could not find out, even with a count from the server', () => {
    const outcome = summarizeDeletion({ audio, residue: 0, claimed: { artifacts: 0, known: false } });
    expect(outcome.residueKnown).toBe(false);
    expect(deletionFullyConfirmed(outcome)).toBe(false);
  });

  // GOO-1046: delete_account(p_with_providers) answers {residue, providers}.
  it('reads the count from the new form and whether a provider copy is unconfirmed', () => {
    const residue = {
      residue: 2,
      providers: {
        provider_transcript: { status: 'requested_unconfirmed', count: 2 },
        provider_upload: { status: 'removed', count: 1 },
      },
    };
    expect(summarizeDeletion({ audio, residue, claimed: { artifacts: 0, known: true } })).toEqual({
      audio,
      outstandingArtifacts: 2,
      residueKnown: true,
      providerCopiesUnconfirmed: true,
    });
  });

  it.each([
    ['every provider copy removed', { residue: 0, providers: { provider_upload: { status: 'removed', count: 1 } } }],
    ['no provider copies', { residue: 0, providers: {} }],
    ['no providers field', { residue: 0 }],
    ['a malformed status', { residue: 0, providers: { provider_upload: 'requested_unconfirmed' } }],
    ['a count from the old form', 0],
  ])('reports no unconfirmed provider copy for %s', (_label, residue) => {
    const outcome = summarizeDeletion({ audio, residue, claimed: { artifacts: 0, known: true } });
    expect(outcome.providerCopiesUnconfirmed).toBe(false);
    expect(outcome.outstandingArtifacts).toBe(0);
    expect(outcome.residueKnown).toBe(true);
  });

  it('treats a new-form answer without a numeric residue as unknown', () => {
    const outcome = summarizeDeletion({ audio, residue: { providers: {} }, claimed: { artifacts: 4, known: true } });
    expect(outcome).toMatchObject({ outstandingArtifacts: 4, residueKnown: false });
  });

  it('is fully confirmed only when both sides know and nothing is outstanding', () => {
    expect(deletionFullyConfirmed(summarizeDeletion({ audio, residue: 0, claimed: { artifacts: 0, known: true } }))).toBe(true);
  });
});
