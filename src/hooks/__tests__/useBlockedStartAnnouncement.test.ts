import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useBlockedStartAnnouncement } from '../useBlockedStartAnnouncement';

type Flow = { error: string | null; hint: string | null; recording: boolean };
const IDLE: Flow = { error: null, hint: null, recording: false };

/** The hook with the recording flow's state beside it, so a test can change the flow and tap in
 *  one batch, as a tap and the provider's refusal land together in the app. */
function useHarness(initial: Flow) {
  const [flow, setFlow] = useState(initial);
  const noteRecordTap = useBlockedStartAnnouncement(flow.error, flow.hint, flow.recording);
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
    tap: (outcome: 'refused' | 'dispatched', flow?: Partial<Flow>) =>
      act(async () => {
        if (flow) result.current.setFlow((f) => ({ ...f, ...flow }));
        result.current.noteRecordTap(outcome);
      }),
    /** The flow changing later, with no tap. */
    later: (flow: Partial<Flow>) => act(async () => result.current.setFlow((f) => ({ ...f, ...flow }))),
  };
}

describe('useBlockedStartAnnouncement', () => {
  it('says nothing about a status no tap on this screen raised', async () => {
    const { later } = await mount();
    await later({ hint: 'Voice model is preparing' });
    expect(announce).not.toHaveBeenCalled();
  });

  it('speaks the status a refused start raises, once, however it changes after', async () => {
    const { tap, later } = await mount();
    await tap('refused', { hint: 'Preparing your voice model… 40%' });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Preparing your voice model… 40%');

    await later({ hint: 'Preparing your voice model… 41%' });
    expect(announce).toHaveBeenCalledTimes(1);
  });

  // The status does not change on the second tap, but the tap was refused again.
  it('speaks the status again when a second tap is refused the same way', async () => {
    const { tap } = await mount();
    await tap('refused', { hint: 'Voice model is preparing' });
    await tap('refused');
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith('Voice model is preparing');
  });

  it('says nothing for a refused start that raised no status, nor for a status raised later', async () => {
    const { tap, later } = await mount();
    await tap('refused');
    await later({ hint: 'Voice model is preparing' });
    expect(announce).not.toHaveBeenCalled();
  });

  it('speaks the error a dispatched start fails with, when it arrives', async () => {
    const { tap, later } = await mount({ ...IDLE, hint: 'Reached the 30 minute limit. Saving your entry…' });
    // The flow clears its old status as it starts.
    await tap('dispatched', { hint: null });
    expect(announce).not.toHaveBeenCalled();

    await later({ error: 'Could not start recording' });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  it('speaks the grant row’s point when a dispatched start finds the mic denied', async () => {
    const { tap, later } = await mount();
    await tap('dispatched');
    await later({ error: 'Microphone permission denied' });
    expect(announce).toHaveBeenLastCalledWith('GoodParts needs the microphone to record.');
  });

  it('stops listening once the take records, so its later hints are not spoken', async () => {
    const { tap, later } = await mount();
    await tap('dispatched');
    await later({ recording: true });
    await later({ hint: 'Heads up: about 1 min until the 30 minute limit.' });
    await later({ recording: false, hint: 'Reached the 30 minute limit. Saving your entry…' });
    expect(announce).not.toHaveBeenCalled();
  });
});
