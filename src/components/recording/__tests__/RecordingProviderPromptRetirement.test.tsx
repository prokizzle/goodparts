import React from 'react';
import { AppState, Button, Text, type AppStateStatus } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { AppLockGate } from '../../AppLockGate';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';
import { RecordingProvider, useRecording } from '../RecordingProvider';

// The provider retires the answered server prompt when a take stops (GOO-318, moved here from
// the journal tab in GOO-719), so a take started from any screen retires its prompt even after
// that screen is gone. The id is recorded only when a start is actually dispatched: a blocked
// start must never consume the prompt it was offered. A take that is queued retires its prompt
// too, which covers the stops the provider never sees (App Lock unmounts it; a take auto-stopped
// during startup never flips `recording`).

const mockRetire = jest.fn();
const mockAddPending = jest.fn();
const mockHandleMic = jest.fn();
const mockStore = {
  uid: 'owner',
  trialEntriesUsed: 0,
  subscriptionStatus: undefined,
  clearPendingTranscriptions: jest.fn(),
  addPendingTranscription: mockAddPending,
  retireServerPrompt: mockRetire,
};
let mockSetRecording: (recording: boolean) => void = () => {};
type FlowStatus = { error: string | null; hint: string | null };
// The flow's own hint and error, which a take or a start leaves behind (an auto-stop, a failed save).
let mockSetFlowStatus: (status: FlowStatus) => void = () => {};
// The options the provider last handed the flow. The real hook keeps them in a ref that the
// module-level transcription callbacks read, so the last render's copy is the one that runs,
// and it keeps running after the provider unmounts.
let mockFlowOptions: {
  addPendingTranscription: (pending: PendingTranscription) => void;
  onTakeSettled: (takeKey: string | null, saved: boolean) => void;
} | null = null;
let mockEngine = 'whisperOnDevice';
let mockModelPhase = 'ready';
let mockTrialBlocked = false;

jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockStore) => unknown) => selector(mockStore), {
    getState: () => mockStore,
  }),
}));
// Real React state, so the test can flip `recording` the way the flow does when native
// capture starts and when any surface (the sheet, an auto-stop) ends the take, and leave a status
// behind as a take does.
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
// AppLockGate, for the case where locking the app unmounts the provider mid-take.
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(async () => true),
  isEnrolledAsync: jest.fn(async () => true),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));
jest.mock('../../../services/appLockPreferences', () => ({
  getAppLock: jest.fn(async () => ({ enabled: true })),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { Colors } = jest.requireActual<typeof import('../../../design-tokens/colors')>(
    '../../../design-tokens/colors',
  );
  const { makeTypography } = jest.requireActual<typeof import('../../../design-tokens/typography')>(
    '../../../design-tokens/typography',
  );
  return { useTheme: () => ({ colors: Colors, type: makeTypography(Colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: mockModelPhase }, retry: jest.fn() }),
}));
jest.mock('../../../data/trial', () => ({
  shouldBlockRecordingForTrial: () => mockTrialBlocked,
  isTrialExhaustedError: () => false,
}));
jest.mock('../../../services/recording', () => ({
  resumeTranscriptionForSession: jest.fn(), markJobSubmitted: jest.fn(), isRecordingActive: () => false,
  // The App Lock screen takes over a take still running behind it (GOO-738); none is, here.
  adoptLiveRecording: () => null, stopRecording: jest.fn(),
}));
jest.mock('../../../services/eyesClosedMode', () => ({ isEyesClosedRecordingEnabled: () => false }));
jest.mock('../../../revenuecat/provider', () => ({ useRevenueCat: () => ({ isPro: true }) }));
jest.mock('../../../services/transcription/registry', () => ({
  activeTranscriberId: () => mockEngine, ON_DEVICE_TRANSCRIPTION_SELECTABLE: false,
}));
jest.mock('../../../services/transcriptionPreference', () => ({
  bindUnboundCloudConsent: jest.fn(),
  cachedTranscriptionPreference: () => ({ choice: null, cloudConsents: {} }),
  saveCloudConsent: jest.fn(async () => true),
}));
jest.mock('../../PaywallView', () => ({ PaywallView: () => null }));
jest.mock('../RecordModal', () => ({ RecordModal: () => null }));
jest.mock('../RecordingSheet', () => ({ RecordingSheet: () => null }));
jest.mock('../TranscriptionConsentModal', () => ({
  TranscriptionConsentModal: ({ visible, onAccept, onDecline }: {
    visible: boolean; onAccept: () => void; onDecline: () => void;
  }) => {
    const { Button, View } = require('react-native');
    return visible ? <View><Button title="Accept" onPress={onAccept} /><Button title="Decline" onPress={onDecline} /></View> : null;
  },
}));

function Controls() {
  const { beginRecord, takeInFlight } = useRecording();
  return (
    <>
      <Text testID="take-in-flight">{String(takeInFlight)}</Text>
      <Button title="Answer s1" onPress={() => beginRecord('s1')} />
      <Button title="Answer s2" onPress={() => beginRecord('s2')} />
      <Button title="Speak freely" onPress={() => beginRecord(null)} />
    </>
  );
}

async function press(title: string) {
  await fireEvent.press(screen.getByText(title));
}

/** Native capture comes up, then the take ends — from whatever surface stopped it. */
async function recordThenStop() {
  await act(async () => mockSetRecording(true));
  await act(async () => mockSetRecording(false));
}

/** recording.ts has persisted the stopped take and queued it. Its module-level onPending reaches
 *  the store through the options the provider last rendered, mounted or not. */
async function queueTake(promptId: string | null) {
  await act(async () =>
    mockFlowOptions?.addPendingTranscription({
      jobId: 'job-1', durationSec: 12, promptId, createdAt: 1_700_000_000_000, status: 'transcribing',
    }),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.uid = 'owner';
  mockFlowOptions = null;
  mockHandleMic.mockResolvedValue(undefined);
  mockEngine = 'whisperOnDevice';
  mockModelPhase = 'ready';
  mockTrialBlocked = false;
});

it('retires the answered prompt once when its take stops', async () => {
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await press('Answer s1');
  expect(mockHandleMic).toHaveBeenCalledWith('s1', null, null, null);

  await act(async () => mockSetRecording(true));
  expect(mockRetire).not.toHaveBeenCalled();
  await act(async () => mockSetRecording(false));
  expect(mockRetire).toHaveBeenCalledTimes(1);
  expect(mockRetire).toHaveBeenCalledWith('s1');

  // A later free take answers nothing, so its stop retires nothing more.
  await press('Speak freely');
  await recordThenStop();
  expect(mockRetire).toHaveBeenCalledTimes(1);
});

it('retires nothing when a dispatched start never comes up', async () => {
  // Held open past the tap, as a device's native start is. A start that settled inside the tap
  // would never render as in flight, so a retirement keyed on the start ending could not fire
  // here and the assertion below could not fail.
  let failStart = () => {};
  mockHandleMic.mockReturnValueOnce(new Promise<void>((resolve) => { failStart = resolve; }));
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await press('Answer s1');
  expect(screen.getByTestId('take-in-flight').props.children).toBe('true');

  // The native start fails: it settles and `recording` never flipped true, so the prompt is not
  // consumed.
  await act(async () => failStart());
  expect(screen.getByTestId('take-in-flight').props.children).toBe('false');
  expect(mockRetire).not.toHaveBeenCalled();

  await press('Speak freely');
  await recordThenStop();
  expect(mockRetire).not.toHaveBeenCalled();
});

it('retires the prompt of a take held for cloud consent and started on accept', async () => {
  mockEngine = 'cloudAssemblyAI';
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await press('Answer s1');
  expect(mockHandleMic).not.toHaveBeenCalled();

  await press('Accept');
  expect(mockHandleMic).toHaveBeenCalledWith('s1', null, null, null);
  await recordThenStop();
  expect(mockRetire).toHaveBeenCalledTimes(1);
  expect(mockRetire).toHaveBeenCalledWith('s1');
});

it('keeps the dispatched take’s prompt when a second start hits the single-start guard', async () => {
  mockHandleMic.mockReturnValue(new Promise<void>(() => {})); // native start still settling
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await press('Answer s1');
  await press('Answer s2');
  expect(mockHandleMic).toHaveBeenCalledTimes(1);

  await recordThenStop();
  expect(mockRetire).toHaveBeenCalledTimes(1);
  expect(mockRetire).toHaveBeenCalledWith('s1');
});

describe('a blocked start does not consume its prompt, even when a later free take stops', () => {
  it('by the trial paywall', async () => {
    mockTrialBlocked = true;
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    await press('Answer s1');
    expect(mockHandleMic).not.toHaveBeenCalled();

    mockTrialBlocked = false;
    await press('Speak freely');
    expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, null);
    await recordThenStop();
    expect(mockRetire).not.toHaveBeenCalled();
  });

  it('by a voice model that is not ready', async () => {
    mockModelPhase = 'downloading';
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    await press('Answer s1');
    expect(mockHandleMic).not.toHaveBeenCalled();

    mockModelPhase = 'ready';
    await screen.rerender(<RecordingProvider><Controls /></RecordingProvider>);
    await press('Speak freely');
    expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, null);
    await recordThenStop();
    expect(mockRetire).not.toHaveBeenCalled();
  });

  it('by a declined cloud consent', async () => {
    mockEngine = 'cloudAssemblyAI';
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    await press('Answer s1');
    await press('Decline'); // drops the held s1 take
    expect(mockHandleMic).not.toHaveBeenCalled();

    // The free take asks again, and is accepted.
    await press('Speak freely');
    await press('Accept');
    expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, null);
    await recordThenStop();
    expect(mockRetire).not.toHaveBeenCalled();
  });
});

describe('a queued take retires the prompt it answered', () => {
  it('retires a server prompt, and still shows the pending card', async () => {
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    await queueTake('s1');
    expect(mockAddPending).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-1', promptId: 's1' }));
    expect(mockRetire).toHaveBeenCalledTimes(1);
    expect(mockRetire).toHaveBeenCalledWith('s1');
  });

  it('retires nothing for a free take or a local prompt', async () => {
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    await queueTake(null);
    expect(mockAddPending).toHaveBeenCalledWith(expect.objectContaining({ jobId: 'job-1', promptId: null }));
    expect(mockRetire).not.toHaveBeenCalled();
  });

  it('retires the prompt of a take auto-stopped during startup, which never flipped `recording`', async () => {
    // Audio focus lost while native capture was starting: recording.ts stops and queues the take
    // without ever sending isRecording:true, so no true -> false transition reaches the provider.
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    await press('Answer s1');
    await queueTake('s1');
    expect(mockRetire).toHaveBeenCalledTimes(1);
    expect(mockRetire).toHaveBeenCalledWith('s1');
  });
});

it('retires the prompt when the screen that started the take is gone before it stops', async () => {
  // Review Focus 3: start on a detail screen, leave it, stop from the recording sheet.
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await press('Answer s1');
  await act(async () => mockSetRecording(true));
  await screen.rerender(<RecordingProvider>{null}</RecordingProvider>);
  expect(screen.queryByText('Answer s1')).toBeNull();

  await act(async () => mockSetRecording(false));
  expect(mockRetire).toHaveBeenCalledTimes(1);
  expect(mockRetire).toHaveBeenCalledWith('s1');

  // The queued take retires it again, which is harmless: retiring is an idempotent local filter.
  await queueTake('s1');
  expect(new Set(mockRetire.mock.calls.map(([id]) => id))).toEqual(new Set(['s1']));
});

// Any screen can ask which prompt the take in flight answers, so the prompt detail screen can
// treat a take started from home as its own (GOO-725). The key is set where a start is
// dispatched, as the retirement id is, and the provider publishes it only while the take is in
// flight.
describe('the prompt the take in flight answers', () => {
  function KeyedControls() {
    const { beginRecord, activePromptKey } = useRecording();
    return (
      <>
        <Text testID="active-key">{activePromptKey ?? 'none'}</Text>
        <Button title="Answer s1" onPress={() => beginRecord('s1', { promptKey: 's1' })} />
        <Button title="Answer daily" onPress={() => beginRecord(null, { promptKey: 'daily' })} />
        <Button title="Speak freely" onPress={() => beginRecord(null)} />
      </>
    );
  }

  const activeKey = () => screen.getByTestId('active-key').props.children as string;

  /** A native start that settles when the test says so. */
  function holdNativeStart() {
    let settle = () => {};
    mockHandleMic.mockReturnValueOnce(new Promise<void>((resolve) => { settle = resolve; }));
    return () => settle();
  }

  it('is the dispatched take’s key from the tap until the take stops', async () => {
    const settleStart = holdNativeStart();
    await render(<RecordingProvider><KeyedControls /></RecordingProvider>);
    expect(activeKey()).toBe('none');

    await press('Answer s1');
    // Dispatched, native start still opening.
    expect(activeKey()).toBe('s1');
    await act(async () => {
      mockSetRecording(true);
      settleStart();
    });
    expect(activeKey()).toBe('s1');

    await act(async () => mockSetRecording(false));
    expect(activeKey()).toBe('none');
  });

  it('names a local prompt by its key, and a later free take by none', async () => {
    await render(<RecordingProvider><KeyedControls /></RecordingProvider>);
    await press('Answer daily');
    await act(async () => mockSetRecording(true));
    expect(activeKey()).toBe('daily');
    await act(async () => mockSetRecording(false));

    await press('Speak freely');
    await act(async () => mockSetRecording(true));
    expect(activeKey()).toBe('none');
  });

  it('is none after a dispatched start that never comes up', async () => {
    const failStart = holdNativeStart();
    await render(<RecordingProvider><KeyedControls /></RecordingProvider>);
    await press('Answer s1');
    expect(activeKey()).toBe('s1');

    // The native start settles without ever recording.
    await act(async () => failStart());

    expect(activeKey()).toBe('none');
  });

  it.each([
    ['the trial paywall', () => { mockTrialBlocked = true; }],
    ['a voice model that is not ready', () => { mockModelPhase = 'downloading'; }],
  ])('is none when %s blocks the start', async (_gate, block) => {
    block();
    await render(<RecordingProvider><KeyedControls /></RecordingProvider>);

    await press('Answer s1');

    expect(mockHandleMic).not.toHaveBeenCalled();
    expect(activeKey()).toBe('none');
  });

  it('is none while cloud consent holds the take, and the take’s key once Accept starts it', async () => {
    mockEngine = 'cloudAssemblyAI';
    holdNativeStart();
    await render(<RecordingProvider><KeyedControls /></RecordingProvider>);
    await press('Answer s1');
    expect(activeKey()).toBe('none');

    await press('Accept');

    expect(mockHandleMic).toHaveBeenCalledWith('s1', null, 's1', null);
    expect(activeKey()).toBe('s1');
  });

  it('is none when the held take is declined', async () => {
    mockEngine = 'cloudAssemblyAI';
    await render(<RecordingProvider><KeyedControls /></RecordingProvider>);
    await press('Answer s1');

    await press('Decline');

    expect(mockHandleMic).not.toHaveBeenCalled();
    expect(activeKey()).toBe('none');
  });
});

describe('with App Lock on, leaving the app unmounts the provider mid-take', () => {
  const auth = LocalAuthentication as jest.Mocked<typeof LocalAuthentication>;
  let appStateListeners: ((state: AppStateStatus) => void)[] = [];

  beforeEach(() => {
    appStateListeners = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => {
      appStateListeners.push(listener);
      return { remove: jest.fn() } as never;
    });
  });
  afterEach(() => jest.restoreAllMocks());

  function changeAppState(state: AppStateStatus) {
    appStateListeners.forEach((listener) => listener(state));
  }

  async function renderUnlocked() {
    await render(
      <AppLockGate>
        <RecordingProvider><Controls /></RecordingProvider>
      </AppLockGate>,
    );
    // The gate locks on mount and prompts; the mocked prompt succeeds.
    await waitFor(() => expect(auth.authenticateAsync).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText('Answer s1')).toBeTruthy());
  }

  it.each([
    [
      'iOS: the lock and the stop come from the same AppState event',
      async () => act(async () => {
        changeAppState('inactive');
        mockSetRecording(false);
      }),
    ],
    [
      'Android: the take stops while locked, once the app has been away past its grace',
      async () => {
        await act(async () => changeAppState('background'));
        await act(async () => mockSetRecording(false));
      },
    ],
  ])('%s', async (_platform, leaveApp) => {
    await renderUnlocked();
    await press('Answer s1');
    await act(async () => mockSetRecording(true));

    await leaveApp();
    // The provider is gone, so no true -> false transition ever reaches it.
    expect(screen.getByText('GoodParts is locked')).toBeTruthy();
    expect(screen.queryByText('Answer s1')).toBeNull();

    await queueTake('s1');
    expect(mockRetire).toHaveBeenCalledTimes(1);
    expect(mockRetire).toHaveBeenCalledWith('s1');

    // Unlocking remounts the provider with fresh refs, and it retires nothing more.
    await act(async () => changeAppState('active'));
    await waitFor(() => expect(screen.getByText('Answer s1')).toBeTruthy());
    expect(mockRetire).toHaveBeenCalledTimes(1);
  });
});

// beginRecord's onStart is how home and the prompt screen learn that a tap's take was dispatched,
// on the tap itself or later on the consent sheet's Accept, so they can speak a start that then
// fails (GOO-726). Every screen test mocks beginRecord and runs onStart itself, so only this file
// sees the provider run it. Keep onStart and both of its calls when rebasing onto GOO-725, which
// adds promptKey beside it (FU Ruling 5).
describe('onStart runs exactly when a start is dispatched', () => {
  const onStart = jest.fn();
  let dispatched: boolean | undefined;

  function StartControls() {
    const { beginRecord } = useRecording();
    return (
      <>
        <Button title="Answer s1" onPress={() => { dispatched = beginRecord('s1', { onStart }); }} />
        <Button title="Speak freely" onPress={() => { dispatched = beginRecord(null, { onStart }); }} />
        <Button title="Record without a callback" onPress={() => { dispatched = beginRecord(null); }} />
      </>
    );
  }

  beforeEach(() => {
    dispatched = undefined;
  });

  it('runs once on the tap that dispatches, which beginRecord reports as true', async () => {
    await render(<RecordingProvider><StartControls /></RecordingProvider>);

    await press('Answer s1');

    expect(dispatched).toBe(true);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(mockHandleMic).toHaveBeenCalledWith('s1', null, null, null);
  });

  it('does not run for a start the single-start guard refuses, or for a stop', async () => {
    mockHandleMic.mockReturnValue(new Promise<void>(() => {})); // native start still settling
    await render(<RecordingProvider><StartControls /></RecordingProvider>);
    await press('Answer s1');

    await press('Speak freely');
    expect(dispatched).toBe(false);
    expect(onStart).toHaveBeenCalledTimes(1);

    await act(async () => mockSetRecording(true));
    await press('Speak freely'); // a stop toggle while recording
    expect(dispatched).toBe(false);
    expect(mockHandleMic).toHaveBeenLastCalledWith(null);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the trial paywall', () => { mockTrialBlocked = true; }],
    ['a voice model that is not ready', () => { mockModelPhase = 'downloading'; }],
  ])('does not run when %s blocks the start', async (_gate, block) => {
    block();
    await render(<RecordingProvider><StartControls /></RecordingProvider>);

    await press('Answer s1');

    expect(dispatched).toBe(false);
    expect(mockHandleMic).not.toHaveBeenCalled();
    expect(onStart).not.toHaveBeenCalled();
  });

  it('does not run while cloud consent holds the take, and runs once when Accept starts it', async () => {
    mockEngine = 'cloudAssemblyAI';
    await render(<RecordingProvider><StartControls /></RecordingProvider>);
    await press('Answer s1');
    expect(dispatched).toBe(false);
    expect(onStart).not.toHaveBeenCalled();

    await press('Accept');

    expect(mockHandleMic).toHaveBeenCalledWith('s1', null, null, null);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('never runs for a held take that is declined, even when the next take is accepted', async () => {
    mockEngine = 'cloudAssemblyAI';
    await render(<RecordingProvider><StartControls /></RecordingProvider>);
    await press('Answer s1');
    await press('Decline');
    expect(onStart).not.toHaveBeenCalled();

    // The next take asks again; its Accept must not run the declined take's callback.
    await press('Record without a callback');
    await press('Accept');

    expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, null);
    expect(onStart).not.toHaveBeenCalled();
  });
});

// How a refused tap tells home and the prompt screen what to say (PR #554, Copilot): only the voice
// model answers with a status. The paywall and the consent sheet are their own feedback, and a
// status showing then is one an earlier take left.
describe('onRefused says which gate refused the tap', () => {
  const onRefused = jest.fn();
  const onStart = jest.fn();

  function RefusalControls() {
    const { beginRecord } = useRecording();
    return (
      <>
        <Button title="Answer s1" onPress={() => beginRecord('s1', { onStart, onRefused })} />
        <Button title="Speak freely" onPress={() => beginRecord(null, { onStart, onRefused })} />
      </>
    );
  }

  it.each([
    ['model', 'a voice model that is not ready', () => { mockModelPhase = 'checking'; }],
    ['paywall', 'the trial paywall', () => { mockTrialBlocked = true; }],
    ['consent', 'the cloud consent sheet', () => { mockEngine = 'cloudAssemblyAI'; }],
  ])('runs once with %s when %s refuses the start', async (reason, _gate, block) => {
    block();
    await render(<RecordingProvider><RefusalControls /></RecordingProvider>);

    await press('Answer s1');

    expect(onRefused).toHaveBeenCalledTimes(1);
    expect(onRefused).toHaveBeenCalledWith(reason);
    expect(onStart).not.toHaveBeenCalled();
    expect(mockHandleMic).not.toHaveBeenCalled();
  });

  it('does not run again when Accept starts the take the consent sheet held', async () => {
    mockEngine = 'cloudAssemblyAI';
    await render(<RecordingProvider><RefusalControls /></RecordingProvider>);
    await press('Answer s1');

    await press('Accept');

    expect(onRefused).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  // The take in flight answers a tap the single-start guard turns away, so a screen still
  // listening for that take's outcome must not hear a refusal in its place.
  it('does not run for a dispatched start, the single-start guard, or a stop', async () => {
    mockHandleMic.mockReturnValue(new Promise<void>(() => {})); // native start still settling
    await render(<RecordingProvider><RefusalControls /></RecordingProvider>);

    await press('Answer s1');
    await press('Speak freely');
    await act(async () => mockSetRecording(true));
    await press('Speak freely'); // a stop toggle while recording

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onRefused).not.toHaveBeenCalled();
  });
});

// A take leaves its hint or error behind: an auto-stop says why it ended, a failed save says to
// try again. That line is not the next attempt's, so the attempt starts from no status, and a
// refusal that raises none shows none (PR #554, Copilot).
describe('a new attempt starts from no status', () => {
  const LEFTOVER: FlowStatus = { error: null, hint: 'Recording stopped because GoodParts was interrupted. Saving your entry…' };
  const SAVE_FAILED: FlowStatus = { error: 'Could not save your recording. Try again.', hint: null };

  function StatusControls() {
    const { beginRecord, error, hint } = useRecording();
    return (
      <>
        <Text testID="status">{error ?? hint ?? 'none'}</Text>
        <Button title="Answer s1" onPress={() => beginRecord('s1')} />
        <Button title="Answer s2" onPress={() => beginRecord('s2')} />
      </>
    );
  }
  const status = () => screen.getByTestId('status').props.children as string;

  async function renderWith(leftover: FlowStatus) {
    await render(<RecordingProvider><StatusControls /></RecordingProvider>);
    await act(async () => mockSetFlowStatus(leftover));
    expect(status()).toBe(leftover.error ?? leftover.hint);
  }

  it.each([
    ['the trial paywall', LEFTOVER, () => { mockTrialBlocked = true; }],
    ['the cloud consent sheet', SAVE_FAILED, () => { mockEngine = 'cloudAssemblyAI'; }],
  ])('shows nothing once %s refuses the tap', async (_gate, leftover, block) => {
    block();
    await renderWith(leftover);

    await press('Answer s1');

    expect(mockHandleMic).not.toHaveBeenCalled();
    expect(status()).toBe('none');
  });

  it('shows the voice model’s own status, not the line an earlier take left, when it refuses the tap', async () => {
    mockModelPhase = 'checking';
    await renderWith(LEFTOVER);

    await press('Answer s1');

    expect(status()).toBe('Getting your voice model ready…');
  });

  it('keeps the status of a take in flight when the single-start guard turns a tap away', async () => {
    mockHandleMic.mockReturnValue(new Promise<void>(() => {})); // native start still settling
    await render(<RecordingProvider><StatusControls /></RecordingProvider>);
    await press('Answer s1');
    await act(async () => mockSetFlowStatus(LEFTOVER));

    await press('Answer s2');

    expect(mockHandleMic).toHaveBeenCalledTimes(1);
    expect(status()).toBe(LEFTOVER.hint);
  });

  it('keeps the live take’s hint when a tap stops it', async () => {
    const limit: FlowStatus = { error: null, hint: 'Heads up: about 1 min until the 30 minute limit.' };
    await render(<RecordingProvider><StatusControls /></RecordingProvider>);
    await press('Answer s1');
    await act(async () => {
      mockSetRecording(true);
      mockSetFlowStatus(limit);
    });

    await press('Answer s2'); // a stop toggle while recording

    expect(mockHandleMic).toHaveBeenLastCalledWith(null);
    expect(status()).toBe(limit.hint);
  });
});

// GOO-731: the prompt screen claims a key's take was answered from these outcomes, not from the
// app-wide error that any later start clears.
describe('takeOutcomes', () => {
  function OutcomeControls() {
    const { beginRecord, takeOutcomes } = useRecording();
    return (
      <>
        <Text testID="outcomes">{JSON.stringify(takeOutcomes)}</Text>
        <Button title="Card s1" onPress={() => beginRecord('s1', { promptKey: 's1' })} />
      </>
    );
  }
  const outcomes = () => JSON.parse(screen.getByTestId('outcomes').props.children as string);
  const settle = (key: string | null, saved: boolean) => act(async () => mockFlowOptions?.onTakeSettled(key, saved));

  it('records each take\'s save under its own card key: a clean stop, a failed save', async () => {
    await render(<RecordingProvider><OutcomeControls /></RecordingProvider>);
    await press('Card s1');
    expect(mockHandleMic).toHaveBeenCalledWith('s1', null, 's1', null);
    await settle('s1', false);
    expect(outcomes()).toEqual({ s1: 'failed' });
    // A clean stop for another prompt, or a free take, leaves s1's failure standing.
    await settle('s2', true);
    await settle(null, true);
    expect(outcomes()).toEqual({ s1: 'failed', s2: 'saved' });
  });

  it('forgets a key only when a new start for it is dispatched, never on a refused tap', async () => {
    mockModelPhase = 'checking'; // the voice model gate refuses the tap
    const view = await render(<RecordingProvider><OutcomeControls /></RecordingProvider>);
    await settle('s1', false);
    await press('Card s1');
    expect(mockHandleMic).not.toHaveBeenCalled();
    expect(outcomes()).toEqual({ s1: 'failed' });
    mockModelPhase = 'ready';
    await view.rerender(<RecordingProvider><OutcomeControls /></RecordingProvider>);
    await press('Card s1');
    expect(mockHandleMic).toHaveBeenCalledWith('s1', null, 's1', null);
    expect(outcomes()).toEqual({});
  });

  it('forgets a key when the consent sheet dispatches the held start for it', async () => {
    mockEngine = 'cloudAssemblyAI';
    await render(<RecordingProvider><OutcomeControls /></RecordingProvider>);
    await settle('s1', false);
    await press('Card s1'); // held behind the consent sheet: not a dispatch
    expect(outcomes()).toEqual({ s1: 'failed' });
    await press('Accept');
    expect(mockHandleMic).toHaveBeenCalledWith('s1', null, 's1', null);
    expect(outcomes()).toEqual({});
  });

  it('clears every outcome when the account changes', async () => {
    const view = await render(<RecordingProvider><OutcomeControls /></RecordingProvider>);
    await settle('s1', false);
    mockStore.uid = 'someone-else';
    await view.rerender(<RecordingProvider><OutcomeControls /></RecordingProvider>);
    expect(outcomes()).toEqual({});
  });
});

// GOO-786: a letter's addressee rides beginRecord's options to the flow, on the direct dispatch
// and on the one the cloud-consent sheet resumes, exactly as the subject does.
describe('an unsent letter\'s addressee', () => {
  const addressee = { kind: 'to_self_future' as const };
  function LetterControls() {
    const { beginRecord } = useRecording();
    return <Button title="Write letter" onPress={() => beginRecord(null, { addressee })} />;
  }

  it('reaches handleMic when the start is dispatched at once', async () => {
    await render(<RecordingProvider><LetterControls /></RecordingProvider>);
    await press('Write letter');
    expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, addressee);
  });

  it('reaches handleMic when cloud consent held the take and Accept starts it', async () => {
    mockEngine = 'cloudAssemblyAI';
    await render(<RecordingProvider><LetterControls /></RecordingProvider>);
    await press('Write letter');
    expect(mockHandleMic).not.toHaveBeenCalled();
    await press('Accept');
    expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, addressee);
  });
});
