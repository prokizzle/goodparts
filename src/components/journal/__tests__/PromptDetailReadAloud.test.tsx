import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import PromptDetail from '../../../../app/prompt/[key]';
import { useJournalStore } from '../../../store/journalStore';
import { getOnboardingProfile } from '../../../services/onboardingProfile';
import { HomePromptOptionsProvider } from '../HomePromptOptionsProvider';

// GOO-739: the opt-in Listen control on a prompt. Its own behaviour is in
// PromptListenButton.test.tsx; this suite covers how the screen uses it.

const mockBeginRecord = jest.fn((_id: string | null, opts?: { onStart?: () => void }) => { opts?.onStart?.(); return true; });
const IDLE_RECORDING = {
  recording: false,
  takeInFlight: false,
  activePromptKey: null as string | null,
  error: null as string | null,
  hint: null as string | null,
  takeOutcomes: {} as Record<string, 'saved' | 'failed'>,
};
const mockRecordingStore = create(() => ({ ...IDLE_RECORDING }));
let mockReadAloud = false;
const mockReadAloudListeners = new Set<() => void>();
const mockPlay = jest.fn();
const mockStopSpeech = jest.fn((_id?: string) => Promise.resolve());

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ key: 'daily' }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/prompt/daily',
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../store/journalStore', () => {
  const { create: createStore } = jest.requireActual('zustand');
  return { useJournalStore: createStore(() => ({})) };
});
jest.mock('../../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  subscribeOnboardingProfile: () => () => {},
}));
jest.mock('../../../services/seedQuestionHistory', () => require('./promptDetailMocks').promptDetailModuleMocks.seedQuestionHistory());
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ ...mockRecordingStore(), beginRecord: mockBeginRecord }),
}));
jest.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ allGranted: true, refresh: jest.fn() }) }));
jest.mock('../../permissions/MicrophoneAccess', () => ({ MicrophoneAccess: () => null }));
jest.mock('../../../services/recording', () => ({ isRecordingActive: () => false }));
jest.mock('../../../services/readPromptsAloudMode', () => ({
  isReadPromptsAloudEnabled: () => mockReadAloud,
  subscribeReadPromptsAloud: (listener: () => void) => {
    mockReadAloudListeners.add(listener);
    return () => { mockReadAloudListeners.delete(listener); };
  },
}));
jest.mock('../../../services/insightSpeech', () => ({
  spokenInsightId: () => null,
  subscribeInsightSpeech: () => () => {},
  playInsightSpeech: (...args: unknown[]) => mockPlay(...args),
  stopInsightSpeech: (id?: string) => mockStopSpeech(id),
  warmSpeechEngine: () => {},
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const listen = () => screen.queryByRole('button', { name: 'Listen to the question, then record' });
const setReadAloud = (on: boolean) => act(async () => { mockReadAloud = on; mockReadAloudListeners.forEach((l) => l()); });

async function renderScreen() {
  await render(<PromptDetail />, { wrapper: HomePromptOptionsProvider });
  await act(async () => {});
}

beforeEach(() => {
  jest.clearAllMocks();
  mockReadAloud = false;
  mockReadAloudListeners.clear();
  mockRecordingStore.setState({ ...IDLE_RECORDING }, true);
  mockPlay.mockResolvedValue(undefined);
  (getOnboardingProfile as jest.Mock).mockResolvedValue(null);
  store.setState({
    uid: 'u1', parts: [], mentions: [], serverPrompts: [], pendingTranscriptions: [], entries: [],
    pipelineStatuses: {}, accountDataGeneration: 0,
    loadPartAppearances: jest.fn().mockResolvedValue([]), loadMentionAppearances: jest.fn().mockResolvedValue([]),
    retireServerPrompt: jest.fn(),
  }, true);
});

it('offers nothing to listen to unless the setting is on, and follows it while open', async () => {
  await renderScreen();
  expect(listen()).toBeNull();
  await setReadAloud(true);
  expect(listen()).toBeTruthy();
  await setReadAloud(false);
  expect(listen()).toBeNull();
});

it('reads this question aloud, then starts the take exactly as Record does', async () => {
  mockReadAloud = true;
  await renderScreen();
  const question = String(screen.getByRole('header').props.children);
  await fireEvent.press(listen()!);
  const [id, text, , , onDone] = mockPlay.mock.calls[0] as [string, string, unknown, unknown, () => void];
  expect(id).toBe('prompt:daily');
  expect(text).toBe(question);
  await act(async () => onDone());
  await fireEvent.press(screen.getByRole('button', { name: 'Record' }));
  expect(mockBeginRecord).toHaveBeenCalledTimes(2);
  const [fromListen, fromRecord] = mockBeginRecord.mock.calls;
  expect(fromListen[0]).toBe(fromRecord[0]);
  expect(fromListen[1]).toEqual({ ...fromRecord[1], onStart: expect.any(Function), onRefused: expect.any(Function) });
  expect(fromListen[1]).toMatchObject({ promptText: question, promptKey: 'daily' });
});

it('ends the reading when Record is tapped, so a start a gate refuses is not asked again', async () => {
  mockReadAloud = true;
  // The trial gate refuses: the paywall opens, and the provider never reaches the recorder.
  mockBeginRecord.mockImplementationOnce(() => false);
  await renderScreen();
  await fireEvent.press(listen()!);
  await fireEvent.press(screen.getByRole('button', { name: 'Record' }));
  expect(mockStopSpeech).toHaveBeenCalledWith('prompt:daily');
});

it('cannot start a reading while Record could not start a take', async () => {
  mockReadAloud = true;
  mockRecordingStore.setState({ takeInFlight: true });
  await renderScreen();
  expect(listen()).toBeDisabled();
});
