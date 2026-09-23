import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import type { RecordTapOutcome } from '../../components/journal/recordStatusAnnouncement';
import { useBlockedStartAnnouncement } from '../useBlockedStartAnnouncement';

type Flow = { error: string | null; hint: string | null; recording: boolean; takeInFlight: boolean };
const IDLE: Flow = { error: null, hint: null, recording: false, takeInFlight: false };
const SAVE_FAILED = 'Could not save your recording. Try again.';

/** The hook with the recording flow's state beside it, so a test can change the flow and tap in
 *  one batch, as a tap and the provider's refusal land together in the app. */
function useHarness(initial: Flow) {
  const [flow, setFlow] = useState(initial);
  const noteRecordTap = useBlockedStartAnnouncement(flow);
  return { noteRecordTap, setFlow };
}

let announce: jest.SpyInstance;
beforeEach(() => {
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => announce.mockRestore());

async function mount(initial: Flow = IDLE) {
  const { result } = await renderHook(() => useHarness(initial));
  return {
    /** A tap and whatever the provider set in the same handler. */
    tap: (outcome: RecordTapOutcome, flow?: Partial<Flow>) =>
      act(async () => {
        if (flow) result.current.setFlow((f) => ({ ...f, ...flow }));
        result.current.noteRecordTap(outcome);
      }),
    /** The flow changing later, with no tap. */
    later: (flow: Partial<Flow>) => act(async () => result.current.setFlow((f) => ({ ...f, ...flow }))),
  };
}

/** A start the provider dispatches: the mic is opening, and the flow cleared its old status. */
const DISPATCHED: Partial<Flow> = { error: null, hint: null, takeInFlight: true };

describe('useBlockedStartAnnouncement', () => {
  it('says nothing about a status no tap on this screen raised', async () => {
    const { later } = await mount();
    await later({ hint: 'Voice model is preparing' });
    expect(announce).not.toHaveBeenCalled();
  });

  it('speaks the status the voice model raises for its refusal, once, however it changes after', async () => {
    const { tap, later } = await mount();
    await tap('model', { hint: 'Preparing your voice model… 40%' });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Preparing your voice model… 40%');

    await later({ hint: 'Preparing your voice model… 41%' });
    expect(announce).toHaveBeenCalledTimes(1);
  });

  // The status does not change on the second tap, but the tap was refused again.
  it('speaks the status again when a second tap is refused the same way', async () => {
    const { tap } = await mount();
    await tap('model', { hint: 'Voice model is preparing' });
    await tap('model');
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith('Voice model is preparing');
  });

  // PR #554 (Copilot): neither sheet raises a status, so the one showing is what an earlier take
  // left (an auto-stop's hint, a failed save's error). Spoken, it would talk over the sheet.
  it.each([
    ['paywall', { hint: 'Recording stopped because GoodParts was interrupted. Saving your entry…' }],
    ['consent', { error: SAVE_FAILED }],
  ] as const)('says nothing for a tap the %s refuses, whatever an earlier take left', async (reason, leftover) => {
    const { tap, later } = await mount({ ...IDLE, ...leftover });
    await tap(reason);
    await later({ hint: 'Voice model is preparing' });
    expect(announce).not.toHaveBeenCalled();
  });

  it('speaks the error a dispatched start fails with, when it arrives', async () => {
    const { tap, later } = await mount({ ...IDLE, hint: 'Reached the 30 minute limit. Saving your entry…' });
    await tap('dispatched', DISPATCHED);
    expect(announce).not.toHaveBeenCalled();

    await later({ error: 'Could not start recording', takeInFlight: false });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  it('speaks the grant row’s point when a dispatched start finds the mic denied', async () => {
    const { tap, later } = await mount();
    await tap('dispatched', DISPATCHED);
    await later({ error: 'Microphone permission denied', takeInFlight: false });
    expect(announce).toHaveBeenLastCalledWith('GoodParts needs the microphone to record.');
  });

  it('stops listening once the take records, so its later hints are not spoken', async () => {
    const { tap, later } = await mount();
    await tap('dispatched', DISPATCHED);
    await later({ recording: true });
    await later({ hint: 'Heads up: about 1 min until the 30 minute limit.' });
    await later({ recording: false, takeInFlight: false, hint: 'Reached the 30 minute limit. Saving your entry…' });
    expect(announce).not.toHaveBeenCalled();
  });

  // A start cancelled while the mic opens reports nothing, and whatever is raised after it (by
  // another screen, or a later tap here that this screen does not hear) does not answer the tap.
  it('stops listening once a dispatched start settles with nothing to say', async () => {
    const { tap, later } = await mount();
    await tap('dispatched', DISPATCHED);
    await later({ takeInFlight: false });
    await later({ hint: 'Voice model is preparing' });
    expect(announce).not.toHaveBeenCalled();
  });
});
