import {
  AUDIO_PURGE_CONFIRMED,
  audioPurgeUnconfirmed,
  deletionFullyConfirmed,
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
