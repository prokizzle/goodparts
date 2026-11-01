/**
 * The funnel's first session and paywall source at the recording provider (GOO-776): the real
 * once-flags and consent gate, with PostHog and storage mocked, so "fires nothing" means nothing
 * reached the capture.
 */
import React from 'react';
import { Button, Text, Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { setOpenQuestion } from '../../../services/openQuestion';
import { RecordingProvider, useRecording } from '../RecordingProvider';
import { applyLedgerAnalyticsConsent, setAnalyticsConsentAccount } from '../../../services/analyticsConsent';

const mockCapture = jest.fn((_event: string, _props?: unknown) => true);
jest.mock('../../../services/posthog', () => ({
  captureGoodPartsMetric: (event: string, props?: unknown) => mockCapture(event, props),
  postHogIdentitySettled: () => Promise.resolve(),
}));
const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      mockStorage.set(key, value);
    },
  },
}));
jest.mock('../../../services/consent-disclosures.json', () => ({
  disclosures: [{ kind: 'analytics', app: 'goodparts', version: 'v1' }],
}));
// The text this build shows is the registered one: the gate counts only its grants (decision 039).
jest.mock('../../../services/analyticsDisclosure', () => ({
  ...jest.requireActual('../../../services/analyticsDisclosure'),
  ANALYTICS_CONSENT_VERSION: 'v1',
}));

type SaveOptions = { onEntrySubmitted?: (entryId: string) => void };
const mockAddEntry = jest.fn(async (_t: string, _d: number, _p: string | null, opts: SaveOptions) => {
  opts.onEntrySubmitted?.('entry-1');
});
const mockSubmitAudio = jest.fn(async (_s: string, _d: number, _p: string | null, opts: SaveOptions) => {
  opts.onEntrySubmitted?.('entry-2');
});
const mockStore = {
  uid: 'owner' as string | null,
  entries: [] as unknown[],
  parts: [] as { name: string; lastSeen?: Date }[],
  trialEntriesUsed: 0 as number | null,
  loadsApplied: 1,
  subscriptionStatus: undefined,
  clearPendingTranscriptions: jest.fn(),
  addPendingTranscription: jest.fn(),
  retireServerPrompt: jest.fn(),
  addEntry: mockAddEntry,
  submitAudioEntry: mockSubmitAudio,
};
let mockSetRecording: (recording: boolean) => void = () => {};
let mockFlowOptions: {
  saveEntry: (...args: unknown[]) => Promise<unknown>;
  submitAudioEntry: (...args: unknown[]) => Promise<unknown>;
} | null = null;
let mockTrialBlocked = false;
let mockGateInputs: { entitlementKnown?: boolean } | null = null;
let mockCustomerInfo: object | null = {};

jest.mock('../../../store/journalStore', () => ({
  useJournalStore: Object.assign((selector: (s: typeof mockStore) => unknown) => selector(mockStore), {
    getState: () => mockStore,
  }),
}));
jest.mock('../../../hooks/useRecordingFlow', () => ({
  useRecordingFlow: (options: NonNullable<typeof mockFlowOptions>) => {
    const { useState } = jest.requireActual<typeof import('react')>('react');
    const [isRecording, setIsRecording] = useState(false);
    mockSetRecording = setIsRecording;
    mockFlowOptions = options;
    return {
      isRecording, duration: 0, error: null, hint: null, adoptedStartPending: false,
      handleMic: jest.fn(async () => {}), stop: jest.fn(), clearStatus: jest.fn(),
    };
  },
}));
jest.mock('../../../services/purchaseSyncAdmission', () => ({
  admitWhilePurchaseSyncs: (save: () => Promise<unknown>) => save(),
}));
jest.mock('../../../hooks/useWhisperModelPreparation', () => ({
  useWhisperModelPreparation: () => ({ state: { phase: 'ready' }, retry: jest.fn() }),
}));
jest.mock('../../../data/trial', () => ({
  ...jest.requireActual('../../../data/trial'),
  shouldBlockRecordingForTrial: (inputs: { entitlementKnown?: boolean }) => {
    mockGateInputs = inputs;
    return mockTrialBlocked;
  },
  isTrialExhaustedError: () => false,
}));
jest.mock('../../../services/recording', () => ({
  resumeTranscriptionForSession: jest.fn(), markJobSubmitted: jest.fn(), isRecordingActive: () => false,
  workerJobSignal: () => undefined,
}));
jest.mock('../../../services/consentLedger', () => ({ syncConsentLedger: jest.fn() }));
jest.mock('../../../services/eyesClosedMode', () => ({ isEyesClosedRecordingEnabled: () => false }));
jest.mock('../../../revenuecat/provider', () => ({ useRevenueCat: () => ({ isPro: false, customerInfo: mockCustomerInfo }) }));
jest.mock('../../../services/transcription/registry', () => ({
  activeTranscriberId: () => 'whisperOnDevice', ON_DEVICE_TRANSCRIPTION_SELECTABLE: false,
}));
jest.mock('../../../services/transcriptionPreference', () => ({
  bindUnboundCloudConsent: jest.fn(),
  cachedTranscriptionPreference: () => ({ choice: null, cloudConsents: {} }),
  saveCloudConsent: jest.fn(async () => true),
}));
jest.mock('../../PaywallView', () => ({
  PaywallView: ({
    source,
    reveal,
  }: {
    source: string;
    reveal?: { kind: string; partNames?: string[]; openQuestion?: string | null } | null;
  }) => {
    const { Text: RNText } = require('react-native');
    const question = reveal?.kind === 'eligible' && reveal.openQuestion ? ` q:${reveal.openQuestion}` : '';
    const shown = reveal?.kind === 'eligible' ? ` reveal:${reveal.partNames?.join('|')}${question}` : '';
    return <RNText>{`paywall:${source}${shown}`}</RNText>;
  },
}));
jest.mock('../RecordModal', () => ({ RecordModal: () => null }));
jest.mock('../RecordingSheet', () => ({ RecordingSheet: () => null }));

function Controls() {
  const { beginRecord, showPaywall, trialMoment } = useRecording();
  return (
    <>
      <Text>controls</Text>
      <Text>{`moment:${trialMoment}`}</Text>
      <Button title="Answer s1" onPress={() => beginRecord('s1')} />
      <Button title="Speak freely" onPress={() => beginRecord(null)} />
      <Button title="Reflect on insight" onPress={() => beginRecord(null, { subject: { kind: 'insight', id: 'i1' } })} />
      <Button title="Open Pro" onPress={() => showPaywall('upgrade_button')} />
    </>
  );
}

const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setImmediate(resolve));
  });
};

async function take(title: string) {
  await fireEvent.press(screen.getByText(title));
  await act(async () => mockSetRecording(true));
  await settle();
  await act(async () => mockSetRecording(false));
}

async function save(path: 'cloud' | 'audio') {
  await act(async () => {
    if (path === 'cloud') await mockFlowOptions?.saveEntry('words', 12, null, 'job-1', 'key-1', null, 'owner', null);
    else await mockFlowOptions?.submitAudioEntry('owner/a.m4a', 12, null, 'job-1', null, 'owner', null);
  });
  await settle();
}

const events = () => mockCapture.mock.calls.map(([event, props]) => [event, props]);

beforeAll(() => {
  setAnalyticsConsentAccount('owner');
  applyLedgerAnalyticsConsent('owner', {
    rows: [{ id: 1, kind: 'analytics', app: 'goodparts', version: 'v1', grantedAt: '2026-11-02T00:00:00Z', revokedAt: null, carried: false }],
    processingWithdrawn: false,
  });
});

beforeEach(() => {
  mockCapture.mockClear();
  mockStorage.clear();
  mockStore.entries = [];
  mockStore.parts = [];
  mockStore.trialEntriesUsed = 0;
  mockStore.loadsApplied = 1;
  mockStore.uid = 'owner';
  mockTrialBlocked = false;
  mockFlowOptions = null;
  setOpenQuestion(null);
});

it('counts the first take’s start and its save, with the take’s source, and the second take nothing', async () => {
  await render(<RecordingProvider><Controls /></RecordingProvider>);

  await take('Answer s1');
  await save('cloud');
  await take('Speak freely');
  await save('audio');

  expect(events()).toEqual([
    ['first_session_started', { source: 'prompt' }],
    ['first_session_completed', { source: 'prompt' }],
  ]);
});

it('completes the first session on the long-take audio path too', async () => {
  await render(<RecordingProvider><Controls /></RecordingProvider>);

  await take('Reflect on insight');
  await save('audio');

  expect(events()).toEqual([
    ['first_session_started', { source: 'insight' }],
    ['first_session_completed', { source: 'insight' }],
  ]);
});

it('counts nothing for a user who already has entries, then or on a later take', async () => {
  mockStore.entries = [{ id: 'old' }];
  await render(<RecordingProvider><Controls /></RecordingProvider>);

  await take('Speak freely');
  await save('cloud');
  mockStore.entries = [];
  await take('Speak freely');
  await save('cloud');

  expect(events()).toEqual([]);
});

it('classifies nothing for a take that starts before the journal has loaded', async () => {
  mockStore.trialEntriesUsed = null;
  mockStore.loadsApplied = 0;
  await render(<RecordingProvider><Controls /></RecordingProvider>);

  await take('Speak freely');
  await save('cloud');
  // History arrives: this user was returning all along, and nothing ever counted them as new.
  mockStore.entries = [{ id: 'old' }];
  mockStore.loadsApplied = 1;
  await take('Speak freely');
  await save('cloud');

  expect(events()).toEqual([]);
});

it('opens the paywall with the source that opened it', async () => {
  mockTrialBlocked = true;
  await render(<RecordingProvider><Controls /></RecordingProvider>);

  await fireEvent.press(screen.getByText('Speak freely'));
  expect(screen.getByText('paywall:trial_gate')).toBeTruthy();
});

// The reveal and the trial notices are the five-free-entries model, which since goodparts-91h
// only a platform without a store runs (goodparts-7sf, decision 042). The suite runs as iOS,
// where neither appears; these run as web to keep the reveal path covered.
describe('on a platform without a store', () => {
  const realOS = Platform.OS;
  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'web' });
  });
  // The press targets are found case-insensitively, as the Android run of this block once needed.
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => realOS });
  });

  it('hands a trial-ending opening the parts the user has seen, most recent first (GOO-1150)', async () => {
    mockTrialBlocked = true;
    mockStore.parts = [
      { name: 'The Planner', lastSeen: new Date('2026-10-01T00:00:00Z') },
      { name: 'The Quiet One', lastSeen: new Date('2026-10-12T00:00:00Z') },
    ];
    await render(<RecordingProvider><Controls /></RecordingProvider>);

    await fireEvent.press(screen.getByText(/speak freely/i));
    expect(screen.getByText('paywall:trial_gate reveal:The Quiet One|The Planner')).toBeTruthy();
  });

  it('follows home\'s open question while the trial sheet is open: a late one shows, a cleared one goes', async () => {
    mockTrialBlocked = true;
    mockStore.parts = [{ name: 'The Planner' }];
    await render(<RecordingProvider><Controls /></RecordingProvider>);

    await fireEvent.press(screen.getByText(/speak freely/i));
    expect(screen.getByText('paywall:trial_gate reveal:The Planner')).toBeTruthy();

    await act(async () => setOpenQuestion('What is the Planner protecting you from?'));
    expect(screen.getByText('paywall:trial_gate reveal:The Planner q:What is the Planner protecting you from?')).toBeTruthy();

    await act(async () => setOpenQuestion(null));
    expect(screen.getByText('paywall:trial_gate reveal:The Planner')).toBeTruthy();
  });

  it.each([
    [3, 'none'],
    [4, 'one_left'],
    [5, 'exhausted'],
    [null, 'none'],
  ] as const)('gives the trial notices the moment at %s free entries used: %s (GOO-1151)', async (used, moment) => {
    mockStore.trialEntriesUsed = used;
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    expect(screen.getByText(`moment:${moment}`)).toBeTruthy();
  });
});

// goodparts-91h: Android runs the store-trial model too, exactly as iOS does.
describe('on Android (goodparts-91h)', () => {
  const realOS = Platform.OS;
  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => realOS });
  });

  it('opens the paywall with no reveal, whatever parts the store holds', async () => {
    mockTrialBlocked = true;
    mockStore.parts = [{ name: 'The Planner' }];
    await render(<RecordingProvider><Controls /></RecordingProvider>);

    await fireEvent.press(screen.getByText(/speak freely/i));
    expect(screen.getByText('paywall:trial_gate')).toBeTruthy();
    expect(screen.queryByText(/reveal:/)).toBeNull();
  });

  it.each([4, 5])('gives the trial notices no moment at %s free entries used', async (used) => {
    mockStore.trialEntriesUsed = used;
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    expect(screen.getByText('moment:none')).toBeTruthy();
  });
});

describe('on iOS (goodparts-7sf)', () => {
  it('opens the paywall with no reveal, whatever parts the store holds', async () => {
    mockTrialBlocked = true;
    mockStore.parts = [{ name: 'The Planner' }];
    await render(<RecordingProvider><Controls /></RecordingProvider>);

    await fireEvent.press(screen.getByText('Speak freely'));
    expect(screen.getByText('paywall:trial_gate')).toBeTruthy();
    expect(screen.queryByText(/reveal:/)).toBeNull();
  });

  it.each([
    ['holds', {}, true],
    ['has not read', null, false],
  ])("tells the gate whether RevenueCat %s this account's entitlement", async (_label, info, known) => {
    mockCustomerInfo = info;
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    await fireEvent.press(screen.getByText('Speak freely'));
    expect(mockGateInputs?.entitlementKnown).toBe(known);
    mockCustomerInfo = {};
  });

  it.each([4, 5])('gives the trial notices no moment at %s free entries used', async (used) => {
    mockStore.trialEntriesUsed = used;
    await render(<RecordingProvider><Controls /></RecordingProvider>);
    expect(screen.getByText('moment:none')).toBeTruthy();
  });
});

it('hands no reveal to the upgrade button, whatever the store holds', async () => {
  mockStore.parts = [{ name: 'The Planner' }];
  await render(<RecordingProvider><Controls /></RecordingProvider>);

  await fireEvent.press(screen.getByText('Open Pro'));
  expect(screen.getByText('paywall:upgrade_button')).toBeTruthy();
});

it('opens the paywall from a Pro entry point as upgrade_button', async () => {
  await render(<RecordingProvider><Controls /></RecordingProvider>);

  await fireEvent.press(screen.getByText('Open Pro'));
  expect(screen.getByText('paywall:upgrade_button')).toBeTruthy();
});

it('routes sign-out through the consent ledger, which drops the account and its watch', async () => {
  const { syncConsentLedger } = require('../../../services/consentLedger') as { syncConsentLedger: jest.Mock };
  syncConsentLedger.mockClear();
  mockStore.uid = null;
  await render(<RecordingProvider><Controls /></RecordingProvider>);
  expect(syncConsentLedger).toHaveBeenCalledWith(null);
});
