import React from 'react';
import { Text } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';
import { RecordingProvider, useRecording, useRecordingTimer } from '../RecordingProvider';

const mockStart = jest.fn();
const mockStop = jest.fn();
const mockRecordingSheet = jest.fn();
const mockState = { uid: 'owner', clearPendingTranscriptions: jest.fn() };
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockState) => unknown) => selector(mockState), {
    getState: () => mockState,
  }),
}));
// Stable, as the real hooks' callbacks are: a fresh jest.fn() per render would itself re-render consumers.
const mockClearStatus = jest.fn();
const mockRetry = jest.fn();
let mockTick: (next: { duration: number; partialTranscript: string }) => void;
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: () => {
    const { useState } = require('react');
    const [live, setLive] = useState({ duration: 0, partialTranscript: '' });
    mockTick = setLive;
    return {
      isRecording: false, ...live, error: null, hint: null, adoptedStartPending: false, handleMic: mockStart, stop: mockStop, clearStatus: mockClearStatus,
    };
  },
}));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: 'ready' }, retry: mockRetry }),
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
jest.mock('../RecordingSheet', () => ({
  RecordingSheet: ({ opening, onStop, minimal }: { opening: boolean; onStop: () => void; minimal?: boolean }) => {
    mockRecordingSheet({ opening, minimal });
    const { Button } = require('react-native');
    return <Button title={opening ? 'Cancel opening' : 'Stop recording'} onPress={onStop} />;
  },
}));
beforeEach(() => {
  jest.clearAllMocks();
  mockRecordingActive = false;
});

// goodparts-bs5: the take's 1 s timer lived in the shared recording context, so every
// useRecording() consumer (home, the top bar, the prompt and entry screens, ...) re-rendered
// once a second during a take, and none of them reads the duration.
it('ticks the timer to its own readers without re-rendering useRecording() consumers', async () => {
  let consumerRenders = 0;
  function Consumer() {
    useRecording();
    consumerRenders += 1;
    return null;
  }
  function Timer() {
    const { duration, partialTranscript } = useRecordingTimer();
    return <Text>{`${duration}s ${partialTranscript}`}</Text>;
  }
  await render(
    <RecordingProvider>
      <Consumer />
      <Timer />
    </RecordingProvider>,
  );
  const before = consumerRenders;
  await act(async () => mockTick({ duration: 1, partialTranscript: 'so far' }));
  await act(async () => mockTick({ duration: 2, partialTranscript: 'so far' }));
  expect(screen.getByText('2s so far')).toBeTruthy();
  expect(consumerRenders).toBe(before);
});

it('refuses useRecordingTimer() outside the provider, as useRecording() does', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  function Orphan() {
    useRecordingTimer();
    return null;
  }
  await expect(render(<Orphan />)).rejects.toThrow('useRecordingTimer must be used within a RecordingProvider');
});
