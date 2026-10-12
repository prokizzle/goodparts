import React from 'react';
import { Button } from 'react-native';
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
jest.mock('../../../services/consentLedger', () => ({
  syncConsentLedger: jest.fn(() => Promise.resolve()),
  flushConsentOutbox: jest.fn(() => Promise.resolve()),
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
// GOO-918: recording never asks for consent. A take with no collection grant records and is kept on
// the device; the drain parks it as consent-waiting, and its pending card offers the collection
// switch inline (PendingTakePeek). No modal, no grant written here.
const mockRefused = jest.fn();
const mockStarted = jest.fn();

function Controls() {
  const { beginRecord } = useRecording();
  return <Button title="Record" onPress={() => beginRecord(null, { onRefused: mockRefused, onStart: mockStarted })} />;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStore.uid = 'owner';
  mockSaveConsent.mockResolvedValue(true);
});

it('starts a cloud take with no grant on the tap: no prompt, no refusal, no grant recorded', async () => {
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  await fireEvent.press(screen.getByText('Record'));
  expect(mockHandleMic).toHaveBeenCalledWith(null, null, null, null);
  expect(mockStarted).toHaveBeenCalledTimes(1);
  expect(mockRefused).not.toHaveBeenCalled();
  expect(mockSaveConsent).not.toHaveBeenCalled();
  expect(screen.queryByText('Continue with cloud')).toBeNull();
});

it('offers no consent review on the recording context', async () => {
  let context: Record<string, unknown> = {};
  function Probe() {
    context = useRecording() as unknown as Record<string, unknown>;
    return null;
  }
  await render(<RecordingProvider><Probe /></RecordingProvider>);
  expect(context).not.toHaveProperty('reviewCloudConsent');
});
