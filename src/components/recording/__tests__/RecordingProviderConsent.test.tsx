import React from 'react';
import { Alert, Button } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { RecordingProvider, useRecording } from '../RecordingProvider';

const mockHandleMic = jest.fn(async () => {});
const mockSaveConsent = jest.fn();
const mockStore = { uid: 'owner', clearPendingTranscriptions: jest.fn() };
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockStore) => unknown) => selector(mockStore), {
    getState: () => mockStore,
  }),
}));
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: () => ({ isRecording: false, duration: 0, error: null, hint: null, adoptedStartPending: false, handleMic: mockHandleMic, clearStatus: jest.fn() }),
}));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: 'ready' }, retry: jest.fn() }),
}));
jest.mock('../../../services/recording', () => ({
  resumeTranscriptionForSession: jest.fn(), markJobSubmitted: jest.fn(), isRecordingActive: () => false,
}));
jest.mock('../../../revenuecat/provider', () => ({ useRevenueCat: () => ({ isPro: true }) }));
jest.mock('../../../services/transcription/registry', () => ({
  activeTranscriberId: () => 'cloudAssemblyAI', ON_DEVICE_TRANSCRIPTION_SELECTABLE: false,
}));
jest.mock('../../../services/transcriptionPreference', () => ({
  bindUnboundCloudConsent: jest.fn(),
  cachedTranscriptionPreference: () => ({ choice: null, cloudConsents: {} }),
  saveCloudConsent: (...args: unknown[]) => mockSaveConsent(...args),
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
  const { reviewCloudConsent, beginRecord } = useRecording();
  return <><Button title="Review" onPress={reviewCloudConsent} /><Button title="Record" onPress={() => beginRecord(null)} /></>;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.uid = 'owner';
  mockSaveConsent.mockResolvedValue(true);
});

async function review() {
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await fireEvent.press(screen.getByText('Review'));
}

it('accepts for the queued take’s owner without opening the mic', async () => {
  await review();
  await fireEvent.press(screen.getByText('Accept'));
  expect(mockSaveConsent).toHaveBeenCalledWith('owner', expect.any(Number), 'app_queued_prompt');
  expect(mockHandleMic).not.toHaveBeenCalled();
});

it('declines without granting consent or opening the mic', async () => {
  await review();
  await fireEvent.press(screen.getByText('Decline'));
  expect(mockSaveConsent).not.toHaveBeenCalled();
  expect(mockHandleMic).not.toHaveBeenCalled();
  expect(screen.queryByText('Accept')).toBeNull();
});

it('does not grant consent to a different account after a session switch', async () => {
  await review();
  mockStore.uid = 'different';
  await fireEvent.press(screen.getByText('Accept'));
  expect(mockSaveConsent).not.toHaveBeenCalled();
  expect(mockHandleMic).not.toHaveBeenCalled();
});

it('explains a failed consent write and keeps the mic closed', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockSaveConsent.mockResolvedValue(false);
  await review();
  await fireEvent.press(screen.getByText('Accept'));
  expect(alert).toHaveBeenCalledWith('Couldn’t save your OK', expect.stringContaining('still waiting'));
  expect(mockHandleMic).not.toHaveBeenCalled();
  alert.mockRestore();
});

it('still starts a new take after reviewing a queued take', async () => {
  await review();
  await fireEvent.press(screen.getByText('Decline'));
  await fireEvent.press(screen.getByText('Record'));
  await fireEvent.press(screen.getByText('Accept'));
  expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, null);
});
