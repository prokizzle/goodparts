import React from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { StoreApi, UseBoundStore } from 'zustand';
import PromptDetail from '../../../../app/prompt/[key]';
import { useJournalStore } from '../../../store/journalStore';
import { getOnboardingProfile, type OnboardingProfile } from '../../../services/onboardingProfile';
import { msUntilNextLocalDay, useHomePromptOptions } from '../../../hooks/useHomePromptOptions';
import { findDay } from '../../../../test-support/localDayFixture';
import { HomePromptOptionsProvider } from '../HomePromptOptionsProvider';
import { findPromptOption, promptOptionKey, selectHomePromptOptions } from '../homePromptOptions';
import { generatePrompts, type PromptPart, type PromptSeed } from '../promptGenerator';

// A card tapped on home opens exactly the question it showed (GOO-725, Review Focus 1 and 2):
// both screens read the one app-wide options instance, so nothing can move between them.

const mockBeginRecord = jest.fn(() => true);
// Mutable: the key of the card the test taps.
let mockKey = 'daily';

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ key: mockKey }),
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// A real zustand store in the journal store's place, so a load landing re-renders both screens
// the way the app's store does. The real module pulls in supabase-js and Firebase.
jest.mock('../../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({})) };
});
jest.mock('../../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  subscribeOnboardingProfile: () => () => {},
}));
jest.mock('../../../services/seedQuestionHistory', () => require('./promptDetailMocks').promptDetailModuleMocks.seedQuestionHistory());
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({
    recording: false,
    takeInFlight: false,
    activePromptKey: null,
    takeOutcomes: {},
    error: null,
    hint: null,
    beginRecord: mockBeginRecord,
  }),
}));
// The opt-in Listen control (GOO-739) checks for a live take; the real service pulls in native storage.
jest.mock('../../../services/recording', () => ({ isRecordingActive: () => false }));
jest.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ allGranted: true, refresh: jest.fn() }) }));
jest.mock('../../permissions/MicrophoneAccess', () => ({ MicrophoneAccess: () => null }));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const mockGetProfile = getOnboardingProfile as jest.Mock;

const SEED: OnboardingProfile = { firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 'u1' };
const PARTS: PromptPart[] = [
  { id: 'p1', name: 'The Critic', roleCategory: 'manager' },
  { id: 'p9', name: 'The Planner', roleCategory: 'manager' },
];

/** The daily card's text for this pool on `day`, or undefined when the day's pick names a part. */
const dailyText = (day: number, { parts = [], seed = null }: { parts?: PromptPart[]; seed?: PromptSeed | null } = {}) =>
  findPromptOption(
    selectHomePromptOptions({ serverPrompts: [], generated: generatePrompts(parts, [], seed), localDay: day, firstSession: null, answeredToday: [] }),
    'daily',
  )?.text;

/** Home's prompt cards, as the home tab lists them: each option's text, under its key. */
function HomeCards() {
  const { options } = useHomePromptOptions();
  return (
    <>
      {options.map((o) => (
        <Text key={promptOptionKey(o)} testID={`card:${promptOptionKey(o)}`}>
          {o.text}
        </Text>
      ))}
    </>
  );
}

/** Home, with the prompt detail screen pushed on top when `open`. */
function Screens({ open }: { open: boolean }) {
  return (
    <>
      <HomeCards />
      {open ? <PromptDetail /> : null}
    </>
  );
}

/** Mounts home under the app-wide options instance, as app/_layout.tsx does. */
const renderHome = () => render(<Screens open={false} />, { wrapper: HomePromptOptionsProvider });
const cardText = (key: string) => screen.getByTestId(`card:${key}`).props.children as string;
const headline = () => screen.getByRole('header').props.children as string;

/** Taps `key`'s card body: returns the text the card showed, and opens the detail screen on it. */
async function tapCard(key: string): Promise<string> {
  const shown = cardText(key);
  mockKey = key;
  await screen.rerender(<Screens open />);
  return shown;
}

/** Back to home: the detail screen unmounts. */
const goBack = () => screen.rerender(<Screens open={false} />);

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockKey = 'daily';
  mockGetProfile.mockReset();
  mockGetProfile.mockResolvedValue(null);
  store.setState(
    {
      uid: 'u1',
      parts: [],
      mentions: [],
      serverPrompts: [],
      pendingTranscriptions: [],
      entries: [],
      pipelineStatuses: {},
      accountDataGeneration: 0,
      loadPartAppearances: jest.fn().mockResolvedValue([]),
      loadMentionAppearances: jest.fn().mockResolvedValue([]),
    },
    true,
  );
});

afterEach(() => {
  jest.useRealTimers();
});

it('opens the question a card showed when it was tapped before the onboarding read settled', async () => {
  const { now, day } = findDay((d) => dailyText(d, { seed: SEED }) !== dailyText(d));
  jest.spyOn(Date, 'now').mockReturnValue(now);
  let resolveSeed: (p: OnboardingProfile) => void = () => {};
  mockGetProfile.mockReturnValue(new Promise<OnboardingProfile>((r) => { resolveSeed = r; }));
  await renderHome();

  const tapped = await tapCard('daily');

  expect(tapped).toBe(dailyText(day));
  expect(headline()).toBe(tapped);
  // The seed arrives: home moves to the seeded pick, and the open question stays.
  await act(async () => resolveSeed(SEED));
  expect(cardText('daily')).toBe(dailyText(day, { seed: SEED }));
  expect(headline()).toBe(tapped);
  await fireEvent.press(screen.getByRole('button', { name: 'Record' }));
  expect(mockBeginRecord).toHaveBeenCalledWith(null, expect.objectContaining({ promptText: tapped, promptKey: 'daily' }));

  // A tap now opens the seeded question the card shows now.
  await goBack();
  expect(await tapCard('daily')).toBe(dailyText(day, { seed: SEED }));
  expect(headline()).toBe(dailyText(day, { seed: SEED }));
});

it('opens the question a card showed when it was tapped during the first load', async () => {
  const { now, day } = findDay((d) => dailyText(d, { parts: PARTS }) !== dailyText(d));
  jest.spyOn(Date, 'now').mockReturnValue(now);
  // The first seconds after launch: the journal is loading and the onboarding read is in flight.
  let resolveSeed: (p: OnboardingProfile | null) => void = () => {};
  mockGetProfile.mockReturnValue(new Promise<OnboardingProfile | null>((r) => { resolveSeed = r; }));
  store.setState({ isLoading: true });
  await renderHome();

  const tapped = await tapCard('daily');

  expect(tapped).toBe(dailyText(day));
  expect(headline()).toBe(tapped);
  // The load lands with the user's parts, which moves home's daily pick, and then the read.
  await act(async () => store.setState({ isLoading: false, parts: PARTS }));
  await act(async () => resolveSeed(null));
  expect(screen.queryByTestId('card:daily')?.props.children).toBe(dailyText(day, { parts: PARTS }));
  expect(headline()).toBe(tapped);
});

it('keeps the card on screen and the question it opens on the same day across local midnight', async () => {
  const { now, day } = findDay((d) => dailyText(d) !== dailyText(d + 1));
  jest.useFakeTimers({ now });
  await renderHome();
  await act(async () => {});

  const tapped = await tapCard('daily');
  expect(tapped).toBe(dailyText(day));
  expect(headline()).toBe(tapped);

  // Midnight passes with the app in the foreground: home turns to the new day, and the question
  // already open stays.
  await act(async () => {
    jest.advanceTimersByTime(msUntilNextLocalDay(now));
  });
  expect(cardText('daily')).toBe(dailyText(day + 1));
  expect(headline()).toBe(tapped);

  // A tap after midnight opens the new day's question, the one the card shows.
  await goBack();
  const afterMidnight = await tapCard('daily');
  expect(afterMidnight).toBe(dailyText(day + 1));
  expect(headline()).toBe(afterMidnight);
});
