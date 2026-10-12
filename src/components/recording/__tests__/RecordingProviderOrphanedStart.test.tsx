import React, { StrictMode, useState } from 'react';
import { AccessibilityInfo, AppState, Button, Platform, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReflectSubject } from '../../../data/reflectSubject';
import { useBlockedStartAnnouncement } from '../../../hooks/useBlockedStartAnnouncement';
import { RecordingProvider, useRecording } from '../RecordingProvider';

// GOO-732: RecordHeroFooter has no live region, so a start's outcome is spoken only by the screen
// whose tap dispatched it. Back from the prompt screen while the start is still opening the mic
// takes that screen away; it hands the tap to the provider, which answers it once instead.

const START_FAILED = 'Could not start recording. Please try again.';
const SAVE_FAILED = 'Could not save your recording. Try again.';
const HEADS_UP = 'Heads up: about 1 min until the 30 minute limit.';
const SUBJECT: ReflectSubject = { kind: 'part', id: 'part-1', name: 'The critic', summary: null };

const mockHandleMic = jest.fn();
let mockFinishStart: () => void = () => {};
const mockStore = { uid: 'owner', clearPendingTranscriptions: jest.fn() };
let mockSetRecording: (recording: boolean) => void = () => {};
type FlowStatus = { error: string | null; hint: string | null };
let mockSetFlowStatus: (status: FlowStatus) => void = () => {};
// Whether the flow mounts holding a start a previous mount dispatched (App Lock's remount).
let mockAdoptsStart = false;
let mockSetAdoptedStartPending: (pending: boolean) => void = () => {};
let mockFlowOptions: { onTakeSettled: (takeKey: string | null, saved: boolean) => void } | null = null;
// What the reflect modal was last given to reflect on: non-null while it is open.
let mockReflectSubject: ReflectSubject | null = null;

jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockStore) => unknown) => selector(mockStore), {
    getState: () => mockStore,
  }),
}));
// Real React state, so the test can play a start's outcome as the flow reports it.
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: (options: NonNullable<typeof mockFlowOptions>) => {
    const { useState: useFlowState } = jest.requireActual<typeof import('react')>('react');
    const [isRecording, setIsRecording] = useFlowState(false);
    const [status, setStatus] = useFlowState<FlowStatus>({ error: null, hint: null });
    const [adoptedStartPending, setAdoptedStartPending] = useFlowState(mockAdoptsStart);
    mockSetRecording = setIsRecording;
    mockSetFlowStatus = setStatus;
    mockSetAdoptedStartPending = setAdoptedStartPending;
    mockFlowOptions = options;
    return {
      isRecording,
      duration: 0,
      ...status,
      adoptedStartPending,
      handleMic: mockHandleMic,
      stop: jest.fn(),
      clearStatus: () => setStatus({ error: null, hint: null }),
    };
  },
}));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: 'ready' }, retry: jest.fn() }),
}));
jest.mock('../../../services/recording', () => ({
  resumeTranscriptionForSession: jest.fn(), isRecordingActive: () => false, markJobSubmitted: jest.fn(),
}));
jest.mock('../../../services/eyesClosedMode', () => ({ isEyesClosedRecordingEnabled: () => false }));
jest.mock('../../../services/consentLedger', () => ({
  syncConsentLedger: jest.fn(() => Promise.resolve()),
  flushConsentOutbox: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../revenuecat/provider', () => ({ useRevenueCat: () => ({ isPro: true }) }));
jest.mock('../../../services/transcription/registry', () => ({
  activeTranscriberId: () => 'whisperOnDevice', ON_DEVICE_TRANSCRIPTION_SELECTABLE: false,
}));
jest.mock('../../../services/transcriptionPreference', () => ({ bindUnboundCloudConsent: jest.fn() }));
jest.mock('../../PaywallView', () => ({ PaywallView: () => null }));
jest.mock('../RecordModal', () => ({
  RecordModal: ({ subject }: { subject: ReflectSubject | null }) => {
    mockReflectSubject = subject;
    return null;
  },
}));
jest.mock('../RecordingSheet', () => ({ RecordingSheet: () => null }));

/** The prompt screen's Record, wired as app/prompt/[key].tsx wires it. */
function PromptScreen() {
  const { beginRecord, error, hint, recording, takeInFlight, handOffRecordTap } = useRecording();
  const noteRecordTap = useBlockedStartAnnouncement({ error, hint, recording, takeInFlight }, handOffRecordTap);
  const onStart = () => noteRecordTap('dispatched');
  return <Button title="Record" onPress={() => beginRecord(null, { onStart, onRefused: noteRecordTap })} />;
}
/** A reflect entry point that stays, as ReflectButton is wired, and what the provider counts as a
 *  take in flight, which every record control is disabled by. */
let seenTakeInFlight = false;
function ReflectEntry() {
  const { openReflectRecord, takeInFlight } = useRecording();
  seenTakeInFlight = takeInFlight;
  return <Button title="Reflect" onPress={() => openReflectRecord(SUBJECT)} />;
}
let showPromptScreen: (shown: boolean) => void = () => {};
function Stack() {
  const [shown, setShown] = useState(true);
  showPromptScreen = setShown;
  return (
    <>
      <ReflectEntry />
      {shown ? <PromptScreen /> : null}
    </>
  );
}

const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
let announce: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockFlowOptions = null;
  mockAdoptsStart = false;
  mockReflectSubject = null;
  mockHandleMic.mockImplementation(() => new Promise<void>((resolve) => { mockFinishStart = resolve; }));
  // The failed-save rule reads AppState; 'active', so it would speak rather than wait.
  const active: AppStateStatus = 'active';
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => active });
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', originalCurrentState);
  jest.restoreAllMocks();
});

const mountApp = (wrapper?: React.ComponentType<{ children: React.ReactNode }>) =>
  render(<RecordingProvider><Stack /></RecordingProvider>, { wrapper });
// By role and any case: Android's Button draws its title in capitals.
const pressRecord = () => fireEvent.press(screen.getByRole('button', { name: /^record$/i }));
const pressReflect = () => fireEvent.press(screen.getByRole('button', { name: /^reflect$/i }));
/** Back: the prompt screen unmounts; home, under it, has no tap of its own. */
const back = () => act(async () => showPromptScreen(false));
/** The native start settles, and startPending with it. */
const finishStart = () => act(async () => mockFinishStart());
/** The native start fails: recording.ts reports its error, then the start settles. */
const startFails = () =>
  act(async () => {
    mockSetFlowStatus({ error: START_FAILED, hint: null });
    mockFinishStart();
  });
/** An older take's owned save fails: recording.ts shows its error, then reports the save. */
const olderSaveFails = () =>
  act(async () => {
    mockSetFlowStatus({ error: SAVE_FAILED, hint: null });
    mockFlowOptions!.onTakeSettled('a', false);
  });
/** Every announcement so far, in order. */
const heard = () => announce.mock.calls.map(([words]) => words);

it('speaks the error of a start whose screen went back before it failed, once', async () => {
  await mountApp();
  await pressRecord();
  await back();
  expect(announce).not.toHaveBeenCalled();

  await startFails();
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith(START_FAILED);

  await act(async () => mockSetFlowStatus({ error: SAVE_FAILED, hint: null }));
  expect(announce).toHaveBeenCalledTimes(1);
});

// A screen that stays answers its own tap; leaving after that hands nothing over.
it('leaves a start whose screen stays to that screen, and hands nothing over when it goes after', async () => {
  await mountApp();
  await pressRecord();
  await startFails();
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith(START_FAILED);

  await back();
  await act(async () => mockSetFlowStatus({ error: SAVE_FAILED, hint: null }));
  expect(announce).toHaveBeenCalledTimes(1);
});

it('under StrictMode, speaks a start whose screen stays once', async () => {
  await mountApp(StrictMode);
  await pressRecord();
  await startFails();
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith(START_FAILED);
});

// A hint raised while it records (the time limit) is not the start's answer either.
it('says nothing for a start whose screen went, when it records', async () => {
  await mountApp();
  await pressRecord();
  await back();
  await act(async () => mockSetRecording(true));
  await act(async () => mockSetFlowStatus({ error: null, hint: HEADS_UP }));
  await finishStart();
  await act(async () => mockSetRecording(false));
  await act(async () => mockSetFlowStatus({ error: null, hint: 'Reached the 30 minute limit. Saving your entry…' }));
  expect(announce).not.toHaveBeenCalled();
});

// Cancelled while the mic opens: nothing to say, and a status raised after it is not its answer.
it('says nothing for a start whose screen went, when it is cancelled', async () => {
  await mountApp();
  await pressRecord();
  await back();
  await finishStart();
  await act(async () => mockSetFlowStatus({ error: START_FAILED, hint: null }));
  expect(announce).not.toHaveBeenCalled();
});

// An older take's owned save fails while the start is in flight. The failed-save rule leaves it to
// the tap in flight, and with its screen gone that tap is the provider's: one voice, not none. That
// error is not the start's answer, so a start that then fails is heard as well.
it.each([
  ['is cancelled', finishStart, [SAVE_FAILED]],
  ['fails', startFails, [SAVE_FAILED, START_FAILED]],
])('speaks an older take’s failed save that lands while a start whose screen went is in flight, and it %s', async (_how, settle, words) => {
  await mountApp();
  await pressRecord();
  await back();
  await olderSaveFails();
  await settle();
  expect(heard()).toEqual(words);
});

// The screen heard the older take's failure itself, then went: the provider takes the tap with
// those words, and does not say them again.
it('does not repeat what the screen said before it went, and still speaks the start’s failure', async () => {
  await mountApp();
  await pressRecord();
  await olderSaveFails();
  expect(heard()).toEqual([SAVE_FAILED]);

  await back();
  await startFails();
  expect(heard()).toEqual([SAVE_FAILED, START_FAILED]);
});

// App Lock remounted the provider while a start was opening the mic, and the flow adopted it. No
// screen here tapped for it, so the provider answers it.
it('speaks the error of a start adopted on a remount', async () => {
  mockAdoptsStart = true;
  await mountApp();
  expect(announce).not.toHaveBeenCalled();

  await act(async () => {
    mockSetFlowStatus({ error: START_FAILED, hint: null });
    mockSetAdoptedStartPending(false);
  });
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith(START_FAILED);
});

it('says nothing for a start adopted on a remount that records', async () => {
  mockAdoptsStart = true;
  await mountApp();
  await act(async () => {
    mockSetRecording(true);
    mockSetAdoptedStartPending(false);
  });
  await act(async () => mockSetFlowStatus({ error: null, hint: HEADS_UP }));
  expect(announce).not.toHaveBeenCalled();
});

// The adopted start is a take in flight here too. Opened over it, the reflect modal would show that
// take as the subject's, claim it as its own when it records, and on Android its error row (a live
// region) would read the start's failure a second time.
it('refuses the reflect modal while an adopted start opens the mic, and speaks its failure once', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockAdoptsStart = true;
  await mountApp();
  expect(seenTakeInFlight).toBe(true);
  await pressReflect();
  expect(mockReflectSubject).toBeNull();

  await act(async () => {
    mockSetFlowStatus({ error: START_FAILED, hint: null });
    mockSetAdoptedStartPending(false);
  });
  expect(heard()).toEqual([START_FAILED]);
  expect(mockReflectSubject).toBeNull();

  expect(seenTakeInFlight).toBe(false);
  await pressReflect();
  expect(mockReflectSubject).toBe(SUBJECT);
});

// The failed-save rule leaves an older take's failure to the adopted start's answer, as it does for
// any start in flight, so it is spoken once, and the start's own failure after it.
it('speaks an older take’s failed save once while an adopted start opens the mic, then the start’s failure', async () => {
  mockAdoptsStart = true;
  await mountApp();
  await olderSaveFails();
  expect(heard()).toEqual([SAVE_FAILED]);

  await act(async () => {
    mockSetFlowStatus({ error: START_FAILED, hint: null });
    mockSetAdoptedStartPending(false);
  });
  expect(heard()).toEqual([SAVE_FAILED, START_FAILED]);
});
