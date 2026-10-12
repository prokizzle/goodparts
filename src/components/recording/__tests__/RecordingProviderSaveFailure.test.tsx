import React from 'react';
import { AccessibilityInfo, AppState, Button, Platform, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReflectSubject } from '../../../data/reflectSubject';
import { RecordingProvider, useRecording } from '../RecordingProvider';

// GOO-732: RecordHeroFooter has no live region, so the provider speaks a stopped take's failed
// save itself, once, from whichever surface stopped it. These cases fail if the provider stops
// counting failed saves or stops handing them to useFailedSaveAnnouncement.

const SAVE_FAILED = 'Could not save your recording. Try again.';
const SUBJECT: ReflectSubject = { kind: 'part', id: 'part-1', name: 'The critic', summary: null };

const mockHandleMic = jest.fn();
let mockFinishStart: () => void = () => {};
const mockStore = { uid: 'owner', clearPendingTranscriptions: jest.fn() };
let mockSetRecording: (recording: boolean) => void = () => {};
type FlowStatus = { error: string | null; hint: string | null };
// The flow's own hint and error, which a take or a start leaves behind (an auto-stop, a failed save).
let mockSetFlowStatus: (status: FlowStatus) => void = () => {};
// The options the provider last handed the flow, as recording.ts's settle reaches them.
let mockFlowOptions: { onTakeSettled: (takeKey: string | null, saved: boolean) => void } | null = null;

jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockStore) => unknown) => selector(mockStore), {
    getState: () => mockStore,
  }),
}));
// Real React state, so the test can flip `recording` and leave a status behind as a take does.
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: (options: NonNullable<typeof mockFlowOptions>) => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [isRecording, setIsRecording] = useState(false);
    const [status, setStatus] = useState<FlowStatus>({ error: null, hint: null });
    mockSetRecording = setIsRecording;
    mockSetFlowStatus = setStatus;
    mockFlowOptions = options;
    return {
      isRecording,
      duration: 0,
      ...status,
      adoptedStartPending: false,
      handleMic: mockHandleMic,
      stop: jest.fn(),
      clearStatus: () => setStatus({ error: null, hint: null }),
    };
  },
}));
// Real React state, so a test can move the voice model's preparation on after a tap (GOO-754).
type ModelPrep = { phase: string; progress?: number; error?: string };
let mockSetModel: (prep: ModelPrep) => void = () => {};
const mockRetryModel = jest.fn();
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [state, setState] = useState<ModelPrep>({ phase: 'ready' });
    mockSetModel = setState;
    return { state, retry: mockRetryModel };
  },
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
jest.mock('../RecordModal', () => ({ RecordModal: () => null }));
jest.mock('../RecordingSheet', () => ({ RecordingSheet: () => null }));

function Probe() {
  const { beginRecord, openReflectRecord } = useRecording();
  return (
    <>
      <Button title="Record" onPress={() => beginRecord(null)} />
      <Button title="Reflect" onPress={() => openReflectRecord(SUBJECT)} />
    </>
  );
}

// The RN mock's currentState is a jest.fn, never 'active': unstubbed, the hook would wait for the
// foreground in silence, and a case that says nothing could pass for that reason alone.
const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
let appNow: AppStateStatus;
let listeners: ((state: AppStateStatus) => void)[];
const mockRemove = jest.fn();
let addListener: jest.SpyInstance;
let announce: jest.SpyInstance;

beforeEach(() => {
  // The RN mock's addEventListener and announceForAccessibility are jest.fns already, so spyOn
  // hands back the same mock, and restoreAllMocks leaves their calls from the last test in place.
  jest.clearAllMocks();
  mockFlowOptions = null;
  mockHandleMic.mockImplementation(() => new Promise<void>((resolve) => { mockFinishStart = resolve; }));
  appNow = 'active';
  listeners = [];
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => appNow });
  addListener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
    listeners.push(listener);
    return { remove: mockRemove } as never;
  });
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', originalCurrentState);
  jest.restoreAllMocks();
});

async function mountProvider() {
  await render(<RecordingProvider><Probe /></RecordingProvider>);
}
// By role and any case: Android's Button draws its title in capitals.
const press = (title: string) => fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${title}$`, 'i') }));
/** The native start settles, and startPending with it. */
const finishStart = () => act(async () => mockFinishStart());
/** A stopped take's save fails: recording.ts shows the error, then reports the save, in one task. */
const fail = (key: string | null, error: string | null = SAVE_FAILED) =>
  act(async () => {
    mockSetFlowStatus({ error, hint: null });
    mockFlowOptions!.onTakeSettled(key, false);
  });

/** A let-go really let go: nothing spoken, and not quietly waiting for the foreground either. */
function expectSaidNothing() {
  expect(announce).not.toHaveBeenCalled();
  expect(addListener).not.toHaveBeenCalled();
}

it('speaks a stopped take’s failed save once, with the error its stop left', async () => {
  await mountProvider();
  await press('Record');
  await finishStart();
  await act(async () => mockSetRecording(true));
  await act(async () => mockSetRecording(false));
  await fail('a');
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith(SAVE_FAILED);

  await act(async () => mockSetRecording(true));
  await act(async () => mockSetRecording(false));
  await act(async () => mockSetFlowStatus({ error: SAVE_FAILED, hint: 'Voice model is preparing' }));
  expect(announce).toHaveBeenCalledTimes(1);
});

it('speaks a free take’s failed save, which takeOutcomes does not record', async () => {
  await mountProvider();
  await fail(null);
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith(SAVE_FAILED);
});

it('speaks each failed save', async () => {
  await mountProvider();
  await fail('a');
  await act(async () => mockSetFlowStatus({ error: null, hint: null }));
  await fail('a');
  expect(announce).toHaveBeenCalledTimes(2);
});

// A start that failed while this take's save was pending leaves its error up, so only `saved`
// keeps the settle quiet: counted as a failure, the error on screen would be spoken.
it('says nothing for a saved take, whatever error is showing', async () => {
  await mountProvider();
  await act(async () => mockSetFlowStatus({ error: 'Could not start recording', hint: null }));
  await act(async () => mockFlowOptions!.onTakeSettled('a', true));
  expectSaidNothing();
});

// A take whose save settles after a newer start claimed the session shows no error at all.
it('says nothing for a take a newer start superseded', async () => {
  await mountProvider();
  await press('Record');
  await fail('a', null);
  await finishStart();
  expectSaidNothing();
});

// The tap that dispatched the start hears whatever the flow shows (useBlockedStartAnnouncement).
it('leaves an older take’s failure to the tap of the start in flight', async () => {
  await mountProvider();
  await press('Record');
  await fail('a');
  await finishStart();
  expectSaidNothing();
});

// RecordModal's error row is a live region on Android, which reads the failure already.
it('with the reflect modal open on Android, says nothing', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await mountProvider();
  await press('Reflect');
  await fail('a');
  expectSaidNothing();
});

it('waits for the app to come back when the save failed in the background', async () => {
  appNow = 'background';
  await mountProvider();
  await fail('a');
  expect(announce).not.toHaveBeenCalled();
  expect(listeners).toHaveLength(1);

  await act(async () => {
    appNow = 'active';
    listeners.forEach((listener) => listener('active'));
  });
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenLastCalledWith(SAVE_FAILED);
  expect(mockRemove).toHaveBeenCalled();
});

// GOO-753: on iOS, App Lock unmounts the provider as the take it auto-stops is still saving. The
// flow on the next mount (after unlock) shows that failure and reports it then, with no tap on it.
it('speaks a failure the flow reports as it mounts, for a take that failed while App Lock had it unmounted', async () => {
  await mountProvider();
  await fail('s1');
  expect(announce).toHaveBeenCalledTimes(1);
  expect(announce).toHaveBeenCalledWith(SAVE_FAILED);
});

// GOO-754: a voice model that fails to download after a tap was already answered (with its
// "preparing" hint) shows its error in the footer, where nothing used to speak it on iOS, and on
// Android only the footer's former live region did.
describe('a voice model failure no tap raised', () => {
  const PREPARE_FAILED = 'Couldn’t prepare the voice model. Tap the mic to retry (Wi‑Fi recommended).';
  const failModel = () => act(async () => mockSetModel({ phase: 'error', error: 'network' }));

  it('is spoken once when it lands after a tap showed the model preparing', async () => {
    await mountProvider();
    await act(async () => mockSetModel({ phase: 'downloading', progress: 0.4 }));
    await press('Record');
    expect(mockHandleMic).not.toHaveBeenCalled();

    await failModel();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(PREPARE_FAILED);
    await act(async () => mockSetFlowStatus({ error: null, hint: null }));
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('is spoken again when a retry fails again', async () => {
    await mountProvider();
    await act(async () => mockSetModel({ phase: 'downloading', progress: 0.1 }));
    await press('Record');
    await failModel();
    await act(async () => mockSetModel({ phase: 'downloading', progress: 0 }));
    await failModel();
    expect(announce).toHaveBeenCalledTimes(2);
  });

  // The idle footer stays quiet until a tap: a failure nobody asked about is not shown.
  it('is not spoken when no tap has shown the model status', async () => {
    await mountProvider();
    await act(async () => mockSetModel({ phase: 'downloading', progress: 0.4 }));
    await failModel();
    expectSaidNothing();
  });

  // A tap on a model that has already failed is answered by the tap's own announcement
  // (afterRecordTap, on the screen), in the same render; speaking it here would say it twice.
  it('is left to the tap that raises it', async () => {
    await mountProvider();
    await failModel();
    await press('Record');
    expect(mockRetryModel).toHaveBeenCalledTimes(1);
    expectSaidNothing();
  });

  it('waits for the app to come back when the download fails in the background', async () => {
    await mountProvider();
    await act(async () => mockSetModel({ phase: 'downloading', progress: 0.4 }));
    await press('Record');
    appNow = 'background';
    await failModel();
    expect(announce).not.toHaveBeenCalled();

    await act(async () => {
      appNow = 'active';
      listeners.forEach((listener) => listener('active'));
    });
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(PREPARE_FAILED);
  });
});
