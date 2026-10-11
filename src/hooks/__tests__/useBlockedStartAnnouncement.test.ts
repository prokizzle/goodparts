import { Activity, StrictMode, createElement, useState, type ComponentType, type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import type { RecordTapOutcome } from '../../components/journal/recordStatusAnnouncement';
import { useBlockedStartAnnouncement } from '../useBlockedStartAnnouncement';
import { RECORDING_PAUSED_MESSAGE } from '../../services/recordingFlowMessages';

type Flow = { error: string | null; hint: string | null; recording: boolean; takeInFlight: boolean };
const IDLE: Flow = { error: null, hint: null, recording: false, takeInFlight: false };
const SAVE_FAILED = 'Could not save your recording. Try again.';
const START_FAILED = 'Could not start recording. Please try again.';

/** The hook with the recording flow's state beside it, so a test can change the flow and tap in
 *  one batch, as a tap and the provider's refusal land together in the app. */
function useHarness(initial: Flow, handOff?: (outcome: RecordTapOutcome, said: string | null) => void) {
  const [flow, setFlow] = useState(initial);
  const noteRecordTap = useBlockedStartAnnouncement(flow, handOff);
  return { noteRecordTap, setFlow };
}

let announce: jest.SpyInstance;
beforeEach(() => {
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => announce.mockRestore());

type Wrapper = ComponentType<{ children: ReactNode }>;
async function mount(
  initial: Flow = IDLE,
  { handOff, wrapper }: { handOff?: (outcome: RecordTapOutcome, said: string | null) => void; wrapper?: Wrapper } = {},
) {
  const { result, unmount } = await renderHook(() => useHarness(initial, handOff), { wrapper });
  return {
    /** A tap and whatever the provider set in the same handler, or (with `said`) a tap handed over. */
    tap: (outcome: RecordTapOutcome, flow?: Partial<Flow>, said?: string) =>
      act(async () => {
        if (flow) result.current.setFlow((f) => ({ ...f, ...flow }));
        result.current.noteRecordTap(outcome, said);
      }),
    /** The flow changing later, with no tap. */
    later: (flow: Partial<Flow>) => act(async () => result.current.setFlow((f) => ({ ...f, ...flow }))),
    /** The screen goes: Back from the prompt screen. */
    unmount,
  };
}

/** A screen React keeps mounted but can hide, which cleans up its effects and runs them again when
 *  it shows (Activity). The app does not hide screens this way; the test uses it to take a screen's
 *  effects down and back up without unmounting it. */
let setShown: (shown: boolean) => void = () => {};
function Hideable({ children }: { children: ReactNode }) {
  const [shown, set] = useState(true);
  setShown = set;
  return createElement(Activity, { mode: shown ? 'visible' : 'hidden', children });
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

  // GOO-1019: the recording kill switch's refusal, spoken on each refused tap.
  it('speaks the paused message for each tap the recording kill switch refuses', async () => {
    const { tap } = await mount();
    await tap('paused', { hint: RECORDING_PAUSED_MESSAGE });
    await tap('paused');
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(RECORDING_PAUSED_MESSAGE);
  });

  // PR #554 (Copilot): neither sheet raises a status, so the one showing is what an earlier take
  // left (an auto-stop's hint, a failed save's error). Spoken, it would talk over the sheet.
  it.each([
    ['paywall', { hint: 'Recording stopped because GoodParts was interrupted. Saving your entry…' }],
    ['paywall', { error: SAVE_FAILED }],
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

  // An older take's failed save lands while the start is in flight. Its error is not the start's
  // answer, so the start failing after it is still heard.
  it('speaks an older take’s status that lands while its start is in flight, then the start’s failure', async () => {
    const { tap, later } = await mount();
    await tap('dispatched', DISPATCHED);
    await later({ error: SAVE_FAILED });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(SAVE_FAILED);

    await later({ error: START_FAILED, takeInFlight: false });
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(START_FAILED);
  });

  it('does not repeat what it said for a tap when its start settles on the same words', async () => {
    const { tap, later } = await mount();
    await tap('dispatched', DISPATCHED);
    await later({ error: SAVE_FAILED });
    await later({ takeInFlight: false });
    await later({ error: null, hint: 'Voice model is preparing' });
    expect(announce).toHaveBeenCalledTimes(1);
  });

  // recording.ts reports a failed start's error before the start's promise settles.
  it('speaks a start’s error once when it shows before the start settles', async () => {
    const { tap, later } = await mount();
    await tap('dispatched', DISPATCHED);
    await later({ error: START_FAILED });
    await later({ takeInFlight: false });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(START_FAILED);
  });

  it('says nothing further once the take records, after an older take’s hint was spoken', async () => {
    const { tap, later } = await mount();
    await tap('dispatched', DISPATCHED);
    await later({ hint: 'Reached the 30 minute limit. Saving your entry…' });
    await later({ recording: true, hint: null });
    await later({ hint: 'Heads up: about 1 min until the 30 minute limit.' });
    expect(announce).toHaveBeenCalledTimes(1);
  });
});

// GOO-732: Back from the prompt screen while its start is still opening the mic. RecordHeroFooter
// has no live region, so a tap the screen takes with it would go unanswered: the screen hands it
// to RecordingProvider, which outlives it (useOrphanedStartAnnouncement).
describe('useBlockedStartAnnouncement, when the screen goes', () => {
  it('hands a dispatched start still in flight to the provider, and says nothing itself', async () => {
    const handOff = jest.fn();
    const { tap, unmount } = await mount(IDLE, { handOff });
    await tap('dispatched', DISPATCHED);
    await unmount();
    expect(handOff).toHaveBeenCalledTimes(1);
    expect(handOff).toHaveBeenCalledWith('dispatched', null);
    expect(announce).not.toHaveBeenCalled();
  });

  // The provider must not say it again, and must still answer the start.
  it('hands off, with the tap, what it already said for it', async () => {
    const handOff = jest.fn();
    const { tap, later, unmount } = await mount(IDLE, { handOff });
    await tap('dispatched', DISPATCHED);
    await later({ error: SAVE_FAILED });
    await unmount();
    expect(handOff).toHaveBeenCalledWith('dispatched', SAVE_FAILED);
    expect(announce).toHaveBeenCalledTimes(1);
  });

  // The provider's side of it: a tap taken over with the words its screen spoke.
  it('does not say again what the screen that handed the tap over already said', async () => {
    const { tap, later } = await mount({ ...IDLE, error: SAVE_FAILED, takeInFlight: true });
    await tap('dispatched', {}, SAVE_FAILED);
    await later({ takeInFlight: false });
    expect(announce).not.toHaveBeenCalled();
  });

  it.each([
    ['its error was spoken', { error: START_FAILED, takeInFlight: false }],
    ['the take recorded', { recording: true }],
    ['the start settled with nothing to say', { takeInFlight: false }],
  ])('hands nothing off once the tap is answered: %s', async (_answer, outcome) => {
    const handOff = jest.fn();
    const { tap, later, unmount } = await mount(IDLE, { handOff });
    await tap('dispatched', DISPATCHED);
    await later(outcome);
    await unmount();
    expect(handOff).not.toHaveBeenCalled();
  });

  it('hands nothing off without a tap', async () => {
    const handOff = jest.fn();
    const { unmount } = await mount(IDLE, { handOff });
    await unmount();
    expect(handOff).not.toHaveBeenCalled();
  });

  // The app does not run StrictMode. Under it, React runs a mount's effects, cleans them up and runs
  // them again, before any tap: a screen that stays keeps its tap, and answers it once.
  it('under StrictMode, answers its own tap once and hands nothing off', async () => {
    const handOff = jest.fn();
    const { tap, later } = await mount(IDLE, { handOff, wrapper: StrictMode });
    await tap('dispatched', DISPATCHED);
    await later({ error: START_FAILED, takeInFlight: false });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith(START_FAILED);
    expect(handOff).not.toHaveBeenCalled();
  });

  // Effects cleaned up and run again without an unmount: the tap went to the provider with the
  // cleanup, and the provider answers it, so the screen does not answer it a second time.
  it('does not answer a tap it handed off when its effects run again', async () => {
    const handOff = jest.fn();
    const { tap, later } = await mount(IDLE, { handOff, wrapper: Hideable });
    await tap('dispatched', DISPATCHED);
    await act(async () => setShown(false));
    expect(handOff).toHaveBeenCalledTimes(1);

    await later({ error: START_FAILED, takeInFlight: false });
    await act(async () => setShown(true));
    expect(announce).not.toHaveBeenCalled();
    expect(handOff).toHaveBeenCalledTimes(1);
  });
});
