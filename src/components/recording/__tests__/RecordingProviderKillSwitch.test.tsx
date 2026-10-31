import { Button, Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RecordingProvider, useRecording, type RecordRefusal } from '../RecordingProvider';
import { applyKillSwitchRead, resetKillSwitchesForTests } from '../../../services/killSwitches';
import { RECORDING_PAUSED_MESSAGE } from '../../../services/recordingFlowMessages';

// The kill switches at the record tap (GOO-1019). Recording off refuses a NEW start with the
// paused message, before the voice model gate; queued takes are the drain's and are untouched.
// Paywall off lets every account past the trial gate.

const mockHandleMic = jest.fn();
const mockTrialGate = jest.fn();
const mockStore = {
  uid: 'owner',
  trialEntriesUsed: 5,
  subscriptionStatus: undefined,
  clearPendingTranscriptions: jest.fn(),
  addPendingTranscription: jest.fn(),
  retireServerPrompt: jest.fn(),
};
let mockModelPhase = 'ready';

jest.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined) },
}));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockStore) => unknown) => selector(mockStore), {
    getState: () => mockStore,
  }),
}));
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: () => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [status, setStatus] = useState({ error: null, hint: null });
    return {
      isRecording: false,
      duration: 0,
      ...status,
      adoptedStartPending: false,
      handleMic: mockHandleMic,
      stop: jest.fn(),
      clearStatus: () => setStatus({ error: null, hint: null }),
    };
  },
}));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: mockModelPhase }, retry: jest.fn() }),
}));
jest.mock('../../../data/trial', () => ({
  ...jest.requireActual('../../../data/trial'),
  shouldBlockRecordingForTrial: (inputs: unknown) => mockTrialGate(inputs),
  isTrialExhaustedError: () => false,
}));
jest.mock('../../../services/recording', () => ({
  resumeTranscriptionForSession: jest.fn(), markJobSubmitted: jest.fn(), isRecordingActive: () => false,
}));
jest.mock('../../../services/eyesClosedMode', () => ({ isEyesClosedRecordingEnabled: () => false }));
jest.mock('../../../revenuecat/provider', () => ({
  useRevenueCat: () => ({ isPro: false, isReady: true, error: null, productsUnavailable: false }),
}));
jest.mock('../../../services/transcription/registry', () => ({
  activeTranscriberId: () => 'whisperOnDevice', ON_DEVICE_TRANSCRIPTION_SELECTABLE: false,
}));
jest.mock('../../../services/transcriptionPreference', () => ({ bindUnboundCloudConsent: jest.fn() }));
jest.mock('../../../services/consentLedger', () => ({ syncConsentLedger: jest.fn() }));
jest.mock('../../PaywallView', () => ({ PaywallView: () => null }));
jest.mock('../RecordModal', () => ({ RecordModal: () => null }));
jest.mock('../RecordingSheet', () => ({ RecordingSheet: () => null }));

const refusals: RecordRefusal[] = [];
const dispatched: boolean[] = [];

function Controls() {
  const { beginRecord, hint, error } = useRecording();
  return (
    <>
      <Text testID="hint">{hint ?? ''}</Text>
      <Text testID="error">{error ?? ''}</Text>
      <Button
        title="Record"
        onPress={() => dispatched.push(beginRecord(null, { onRefused: (reason) => refusals.push(reason) }))}
      />
    </>
  );
}

async function mount() {
  await render(
    <RecordingProvider>
      <Controls />
    </RecordingProvider>,
  );
}

async function tapRecord() {
  await fireEvent.press(screen.getByText('Record'));
}

beforeEach(() => {
  jest.clearAllMocks();
  resetKillSwitchesForTests();
  refusals.length = 0;
  dispatched.length = 0;
  mockModelPhase = 'ready';
  mockTrialGate.mockReturnValue(false);
  mockHandleMic.mockResolvedValue(undefined);
});

describe('the recording kill switch', () => {
  it('refuses a new start with the paused message, and records nothing', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    await mount();

    await tapRecord();

    expect(dispatched).toEqual([false]);
    expect(refusals).toEqual(['paused']);
    expect(mockHandleMic).not.toHaveBeenCalled();
    expect(screen.getByTestId('hint').props.children).toBe(RECORDING_PAUSED_MESSAGE);
    expect(screen.getByTestId('error').props.children).toBe('');
  });

  it('refuses before the voice model gate, so it starts no model status of its own', async () => {
    mockModelPhase = 'downloading';
    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    await mount();

    await tapRecord();

    expect(refusals).toEqual(['paused']);
    expect(screen.getByTestId('hint').props.children).toBe(RECORDING_PAUSED_MESSAGE);
  });

  it('records again once the switch is back on, and drops the paused message when it comes back', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    await mount();
    await tapRecord();

    await act(async () => applyKillSwitchRead({ kind: 'read', rows: {} }));
    expect(screen.getByTestId('hint').props.children).toBe('');

    await tapRecord();
    expect(dispatched).toEqual([false, true]);
    expect(mockHandleMic).toHaveBeenCalledTimes(1);
  });

  it('keeps the paused message while another switch changes', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { recording: false } });
    await mount();
    await tapRecord();

    await act(async () => applyKillSwitchRead({ kind: 'read', rows: { recording: false, paywall: false } }));

    expect(screen.getByTestId('hint').props.children).toBe(RECORDING_PAUSED_MESSAGE);
  });

  it('starts as before with nothing read: recording is on by default', async () => {
    await mount();

    await tapRecord();

    expect(dispatched).toEqual([true]);
    expect(refusals).toEqual([]);
  });
});

describe('the paywall kill switch', () => {
  it('tells the trial gate the paywall is off', async () => {
    applyKillSwitchRead({ kind: 'read', rows: { paywall: false } });
    await mount();

    await tapRecord();

    expect(mockTrialGate).toHaveBeenCalledWith(expect.objectContaining({ paywallOn: false, trialEntriesUsed: 5 }));
    expect(dispatched).toEqual([true]);
  });

  it('tells the trial gate the paywall is on with nothing read', async () => {
    await mount();

    await tapRecord();

    expect(mockTrialGate).toHaveBeenCalledWith(expect.objectContaining({ paywallOn: true }));
  });
});
