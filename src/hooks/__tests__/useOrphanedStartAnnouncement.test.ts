import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import type { RecordTapOutcome } from '../../components/journal/recordStatusAnnouncement';
import { useOrphanedStartAnnouncement, type RecordFlowForOrphanedStart } from '../useOrphanedStartAnnouncement';

const IDLE: RecordFlowForOrphanedStart = {
  error: null,
  hint: null,
  recording: false,
  takeInFlight: false,
  adoptedStartPending: false,
};
const START_FAILED = 'Could not start recording. Please try again.';
const SAVE_FAILED = 'Could not save your recording. Try again.';
/** A start adopted while still opening the mic, as the provider shows it: its takeInFlight counts it. */
const ADOPTED: Partial<RecordFlowForOrphanedStart> = { adoptedStartPending: true, takeInFlight: true };

/** The hook with the provider's flow beside it, so a test can change the flow as the provider does. */
function useHarness(initial: RecordFlowForOrphanedStart) {
  const [flow, setFlow] = useState(initial);
  const handOff = useOrphanedStartAnnouncement(flow);
  return { handOff, setFlow };
}

let announce: jest.SpyInstance;
beforeEach(() => {
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => announce.mockRestore());

async function mount(initial: Partial<RecordFlowForOrphanedStart> = {}) {
  const { result } = await renderHook(() => useHarness({ ...IDLE, ...initial }));
  return {
    /** A screen that goes hands its unanswered tap over, and what it said for it, as
     *  useBlockedStartAnnouncement does. */
    handOff: (outcome: RecordTapOutcome, said: string | null = null) =>
      act(async () => result.current.handOff(outcome, said)),
    /** The flow changing later. */
    later: (flow: Partial<RecordFlowForOrphanedStart>) =>
      act(async () => result.current.setFlow((f) => ({ ...f, ...flow }))),
  };
}

describe('useOrphanedStartAnnouncement', () => {
  it('says nothing about a status no tap was handed over for', async () => {
    const { later } = await mount({ takeInFlight: true });
    await later({ error: START_FAILED, takeInFlight: false });
    expect(announce).not.toHaveBeenCalled();
  });

  it('answers a start handed over in flight with the error it fails with, once', async () => {
    const { handOff, later } = await mount({ takeInFlight: true });
    await handOff('dispatched');
    expect(announce).not.toHaveBeenCalled();

    await later({ error: START_FAILED, takeInFlight: false });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(START_FAILED);

    await later({ error: SAVE_FAILED });
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['records', { recording: true }],
    ['is cancelled while the mic opens', { takeInFlight: false }],
  ])('says nothing for a start handed over that %s', async (_how, settles) => {
    const { handOff, later } = await mount({ takeInFlight: true });
    await handOff('dispatched');
    await later(settles);
    await later({ recording: false, takeInFlight: false, error: START_FAILED });
    expect(announce).not.toHaveBeenCalled();
  });

  // An older take's failed save, landing while the start is in flight: afterFailedSave leaves it to
  // the tap in flight, which is this one once its screen has gone. It is not the start's answer, so
  // a start that fails after it is heard too; one cancelled after it says nothing more.
  it.each([
    ['is cancelled', { takeInFlight: false }, [SAVE_FAILED]],
    ['fails', { error: START_FAILED, takeInFlight: false }, [SAVE_FAILED, START_FAILED]],
  ])('speaks what the flow shows while the start handed over is in flight, then its own answer when it %s', async (_how, settles, heard) => {
    const { handOff, later } = await mount({ takeInFlight: true });
    await handOff('dispatched');
    await later({ error: SAVE_FAILED });
    await later(settles);
    expect(announce.mock.calls).toEqual(heard.map((words) => [words]));
  });

  // The screen spoke the older take's error before it went, and hands that over with the tap.
  it('does not say again what the screen that went already said, and still answers the start', async () => {
    const { handOff, later } = await mount({ takeInFlight: true, error: SAVE_FAILED });
    await handOff('dispatched', SAVE_FAILED);
    expect(announce).not.toHaveBeenCalled();

    await later({ error: START_FAILED, takeInFlight: false });
    expect(announce.mock.calls).toEqual([[START_FAILED]]);
  });

  // App Lock remounted the provider while a start was opening the mic. No tap here dispatched it,
  // so no screen listens for it.
  it('answers a start adopted while still opening the mic, with the error it fails with', async () => {
    const { later } = await mount(ADOPTED);
    expect(announce).not.toHaveBeenCalled();

    await later({ adoptedStartPending: false, takeInFlight: false, error: START_FAILED });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(START_FAILED);
  });

  it.each([
    ['records', { recording: true }],
    ['is cancelled', { takeInFlight: false }],
  ])('says nothing for an adopted start that %s', async (_how, settles) => {
    const { later } = await mount(ADOPTED);
    await later({ adoptedStartPending: false, ...settles });
    await later({ recording: false, takeInFlight: false, error: START_FAILED });
    expect(announce).not.toHaveBeenCalled();
  });
});
