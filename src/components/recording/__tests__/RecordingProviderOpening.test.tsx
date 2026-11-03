import React from 'react';
import { Button } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { RecordingProvider, useRecording } from '../RecordingProvider';

const mockStart = jest.fn();
const mockStop = jest.fn();
const mockRecordingSheet = jest.fn();
const mockState = { uid: 'owner', clearPendingTranscriptions: jest.fn() };
let mockFinishStart: () => void;
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockState) => unknown) => selector(mockState), {
    getState: () => mockState,
  }),
}));
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: () => ({
    isRecording: false, duration: 0, error: null, hint: null, adoptedStartPending: false, handleMic: mockStart, stop: mockStop, clearStatus: jest.fn(),
  }),
}));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: 'ready' }, retry: jest.fn() }),
}));
let mockRecordingActive = false;
jest.mock('../../../services/recording', () => ({
  resumeTranscriptionForSession: jest.fn(),
  isRecordingActive: () => mockRecordingActive,
}));
jest.mock('../../../services/eyesClosedMode', () => ({
  isEyesClosedRecordingEnabled: jest.fn(() => false),
}));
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
// The sheet goes at once, as under Reduce Motion: these tests are about starting, and the slide
// out after a take (goodparts-jss) has its own test in RecordingProviderSheetClose.
jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => true }));
jest.mock('../RecordingSheet', () => ({
  RecordingSheet: ({ opening, onStop, minimal }: { opening: boolean; onStop: () => void; minimal?: boolean }) => {
    mockRecordingSheet({ opening, minimal });
    const { Button } = require('react-native');
    return <Button title={opening ? 'Cancel opening' : 'Stop recording'} onPress={onStop} />;
  },
}));
function Controls() {
  const { beginRecord } = useRecording();
  return <Button title="Record" onPress={() => beginRecord(null)} />;
}
beforeEach(() => {
  jest.clearAllMocks();
  mockRecordingActive = false;
  mockStart.mockImplementation(() => new Promise<void>((resolve) => { mockFinishStart = resolve; }));
});

it('refuses a start while a take this mount did not begin is still starting (GOO-729 remount window)', async () => {
  // App Lock remounted the provider mid-start: its own startPending is false, but the service
  // still has a start in flight. A tap must not claim the prompt refs for a take it is not.
  mockRecordingActive = true;
  let started: boolean | undefined;
  function Probe() {
    const { beginRecord } = useRecording();
    return <Button title="Record prompt" onPress={() => { started = beginRecord('prompt-2', { promptText: 'Other prompt' }); }} />;
  }
  await render(<RecordingProvider><Probe /></RecordingProvider>);
  await fireEvent.press(screen.getByText('Record prompt'));
  expect(started).toBe(false);
  expect(mockStart).not.toHaveBeenCalled();
  expect(mockRecordingSheet).not.toHaveBeenCalled();
});

it('uses the persisted Eyes-closed mode for normal recording starts', async () => {
  const { isEyesClosedRecordingEnabled } = jest.requireMock('../../../services/eyesClosedMode') as {
    isEyesClosedRecordingEnabled: jest.Mock;
  };
  isEyesClosedRecordingEnabled.mockReturnValue(true);
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await fireEvent.press(screen.getByText('Record'));
  expect(mockRecordingSheet).toHaveBeenLastCalledWith({ opening: true, minimal: true });
});

it('shows opening until startup settles, ignores duplicate starts and can cancel', async () => {
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await fireEvent.press(screen.getByText('Record'));
  expect(screen.getByText('Cancel opening')).toBeTruthy();
  await fireEvent.press(screen.getByText('Record'));
  expect(mockStart).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByText('Cancel opening'));
  expect(mockStop).toHaveBeenCalledTimes(1);
  expect(mockStart).toHaveBeenCalledTimes(1);
  await act(async () => { mockFinishStart(); });
  expect(screen.queryByText('Cancel opening')).toBeNull();
  await fireEvent.press(screen.getByText('Record'));
  expect(mockStart).toHaveBeenCalledTimes(2);
  await act(async () => { mockFinishStart(); });
});
