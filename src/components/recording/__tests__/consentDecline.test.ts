import { DECLINE_SAVE_FAILED_MESSAGE, declineCloudConsent } from '../consentDecline';

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

/** A save the test settles, so it can look at the gate while the write is in flight. */
function heldSave(): { save: jest.Mock<Promise<boolean>, []>; land: (stored: boolean) => void } {
  let land: (stored: boolean) => void = () => {};
  const save = jest.fn(
    () =>
      new Promise<boolean>((resolve) => {
        land = resolve;
      }),
  );
  return { save, land: (stored) => land(stored) };
}

describe('declineCloudConsent', () => {
  // Copilot on PR #382: the decline used to close the modal before its write landed. A failed write
  // rolls the cache back to cloud, so a take started in that window could be uploaded after the
  // user declined. RecordingProvider keeps the modal up and ignores Accept while this gate is held.
  it('holds the gate for the whole write and ignores a second decline meanwhile', async () => {
    const declining = { current: false };
    const { save, land } = heldSave();
    const settle = jest.fn();

    const first = declineCloudConsent(declining, { save, settle });
    expect(declining.current).toBe(true);
    await declineCloudConsent(declining, { save, settle });
    expect(save).toHaveBeenCalledTimes(1);
    expect(settle).not.toHaveBeenCalled();

    land(true);
    await first;
    expect(declining.current).toBe(false);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(null);
  });

  // The verifier's finding on the first fix: keeping the modal up on a failed write left "Continue
  // with cloud" as the only way out while storage kept failing. The decline settles either way.
  it('settles with the failure line rather than holding the modal when the write fails', async () => {
    const declining = { current: false };
    const settle = jest.fn();

    await declineCloudConsent(declining, { save: async () => false, settle });

    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle).toHaveBeenCalledWith(DECLINE_SAVE_FAILED_MESSAGE);
    expect(declining.current).toBe(false);
  });

  it('treats a save that rejects as not stored, and frees the gate', async () => {
    const declining = { current: false };
    const settle = jest.fn();

    await declineCloudConsent(declining, { save: () => Promise.reject(new Error('disk full')), settle });

    expect(settle).toHaveBeenCalledWith(DECLINE_SAVE_FAILED_MESSAGE);
    expect(declining.current).toBe(false);
  });

  it('writes again on the next decline after a failed one', async () => {
    const declining = { current: false };
    const save = jest.fn<Promise<boolean>, []>().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const settle = jest.fn();

    await declineCloudConsent(declining, { save, settle });
    await declineCloudConsent(declining, { save, settle });
    await flushPromises();

    expect(save).toHaveBeenCalledTimes(2);
    expect(settle.mock.calls).toEqual([[DECLINE_SAVE_FAILED_MESSAGE], [null]]);
  });
});
