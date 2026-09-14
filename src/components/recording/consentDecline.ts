/** Shown on the record surface when "Keep it on my device" did not reach storage. */
export const DECLINE_SAVE_FAILED_MESSAGE = 'Couldn’t save your choice to keep recordings on this device. Please try again.';

export interface ConsentDeclineDeps {
  /** Write the on-device choice. Resolves false when the write did not land. */
  save: () => Promise<boolean>;
  /**
   * Close the consent modal and drop the take it held. `error` is null when the choice was
   * stored, and otherwise the line to show in the modal's place.
   */
  settle: (error: string | null) => void;
}

/**
 * Decline cloud transcription from the just-in-time consent modal.
 *
 * `declining` is held for the whole write, and RecordingProvider keeps the modal up and ignores
 * Accept while it is: the service puts the on-device choice in its cache before writing it and
 * rolls the cache back to the cloud engine, with no consent, when the write fails. The worker
 * picks the engine when it drains a take, so a take started before that rollback could be
 * uploaded after the user said no.
 *
 * Once the write settles the modal closes and the held take is dropped, whether or not the
 * choice was stored. Keeping the modal up on a failure left "Continue with cloud" as the only way
 * out while storage kept failing. Nothing is recorded here; after a failure the next record tap
 * asks again, because the stored preference is still cloud without consent. A save that rejects
 * counts as not stored.
 */
export async function declineCloudConsent(
  declining: { current: boolean },
  deps: ConsentDeclineDeps,
): Promise<void> {
  if (declining.current) return;
  declining.current = true;
  let saved = false;
  try {
    saved = await deps.save();
  } catch {
    saved = false;
  } finally {
    declining.current = false;
  }
  deps.settle(saved ? null : DECLINE_SAVE_FAILED_MESSAGE);
}
