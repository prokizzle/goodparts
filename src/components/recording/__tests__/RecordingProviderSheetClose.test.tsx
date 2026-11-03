import React from 'react';
import { Button } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { RecordingProvider, useRecording } from '../RecordingProvider';

// goodparts-jss (MOT-02): the sheet slides away after a take ends instead of vanishing.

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
let mockReduceMotion: boolean | null = false;
jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => mockReduceMotion }));
let mockOnClosed: (() => void) | undefined;
jest.mock('../RecordingSheet', () => ({
  RecordingSheet: ({ opening, minimal, closing, onClosed }: {
    opening: boolean; minimal?: boolean; closing?: boolean; onClosed?: () => void;
  }) => {
    mockRecordingSheet({ opening, minimal, closing });
    mockOnClosed = onClosed;
    const { Text } = require('react-native');
    return <Text>{closing ? 'Sheet closing' : 'Sheet open'}</Text>;
  },
}));
function Controls() {
  const { beginRecord } = useRecording();
  return <Button title="Record" onPress={() => beginRecord(null)} />;
}
beforeEach(() => {
  jest.clearAllMocks();
  mockRecordingActive = false;
  mockReduceMotion = false;
  mockOnClosed = undefined;
  mockStart.mockImplementation(() => new Promise<void>((resolve) => { mockFinishStart = resolve; }));
});

it('keeps the sheet, as it looked, while it slides away, then takes it down when it reports', async () => {
  const { isEyesClosedRecordingEnabled } = jest.requireMock('../../../services/eyesClosedMode') as {
    isEyesClosedRecordingEnabled: jest.Mock;
  };
  isEyesClosedRecordingEnabled.mockReturnValue(true);
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await fireEvent.press(screen.getByText('Record'));
  expect(screen.getByText('Sheet open')).toBeTruthy();

  // The start settles with no live take: the sheet's take is over.
  await act(async () => { mockFinishStart(); });
  expect(screen.getByText('Sheet closing')).toBeTruthy();
  // Stop cleared hapticOnly, but the sliding sheet keeps the Eyes-closed look it had.
  expect(mockRecordingSheet).toHaveBeenLastCalledWith({ opening: true, minimal: true, closing: true });

  await act(async () => { mockOnClosed?.(); });
  expect(screen.queryByText('Sheet closing')).toBeNull();
});

it('takes the sheet down at once under Reduce Motion', async () => {
  mockReduceMotion = true;
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await fireEvent.press(screen.getByText('Record'));
  await act(async () => { mockFinishStart(); });
  expect(screen.queryByText('Sheet closing')).toBeNull();
  expect(screen.queryByText('Sheet open')).toBeNull();
});
