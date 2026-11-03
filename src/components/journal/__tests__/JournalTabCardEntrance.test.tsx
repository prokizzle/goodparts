import { Animated } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import JournalTab from '../../../../app/(tabs)/journal';
import { Motion } from '../../../design-tokens/motion';
import { CARD_ENTRANCE_STEP_MS } from '../cardEntranceMotion';
import { mockHome } from './journalTabMocks';
import { beforeEachJournalTab, prompt, setState } from './journalTabHarness';

// Home's card entrances (goodparts-5gj), wired through the screen: which cards get one, in what
// order, and when it plays. The wrapper's own behaviour is in CardEntrance.test.tsx and the
// timing math in cardEntranceMotion.test.ts.

jest.mock('@sentry/react-native', () => require('./journalTabMocks').journalTabModuleMocks.sentry());
jest.mock('expo-router', () => require('./journalTabMocks').journalTabModuleMocks.expoRouter());
jest.mock('../../../theme/ThemeContext', () => require('./journalTabMocks').journalTabModuleMocks.themeContext());
jest.mock('../../primitives/confirmDestructive', () => require('./journalTabMocks').journalTabModuleMocks.confirmDestructive());
jest.mock('../../GoodPartsIcon', () => require('./journalTabMocks').journalTabModuleMocks.goodPartsIcon());
jest.mock('../../ContentMenu', () => require('./journalTabMocks').journalTabModuleMocks.contentMenu());
jest.mock('../../../store/journalStore', () => require('./journalTabMocks').journalTabModuleMocks.journalStore());
jest.mock('../firstCompletionHandoff', () => require('./journalTabMocks').journalTabModuleMocks.firstCompletionHandoff());
jest.mock('../../../services/firstCompletionSeen', () => require('./journalTabMocks').journalTabModuleMocks.firstCompletionSeen());
jest.mock('../../../services/agoDismissal', () => require('./journalTabMocks').journalTabModuleMocks.agoDismissal());
jest.mock('../../recording/RecordingProvider', () => require('./journalTabMocks').journalTabModuleMocks.recordingProvider());
jest.mock('../../navigation/PipelineJobsProvider', () => require('./journalTabMocks').journalTabModuleMocks.pipelineJobsProvider());
jest.mock('../../navigation/AppTopBarInsetContext', () => require('./journalTabMocks').journalTabModuleMocks.appTopBarInset());
jest.mock('../../navigation/peekSurfaceState', () => require('./journalTabMocks').journalTabModuleMocks.peekSurfaceState());
jest.mock('../../../hooks/usePermissions', () => require('./journalTabMocks').journalTabModuleMocks.permissions());
jest.mock('../../permissions/MicrophoneAccess', () => require('./journalTabMocks').journalTabModuleMocks.microphoneAccess());
jest.mock('../index', () => require('./journalTabMocks').journalTabModuleMocks.journalIndex());
jest.mock('../journalSelectors', () => require('./journalTabMocks').journalTabModuleMocks.journalSelectors());
jest.mock('../../../hooks/useNetworkStatus', () => require('./journalTabMocks').journalTabModuleMocks.networkStatus());
jest.mock('../../../store/journalStoreSelectors', () => require('./journalTabMocks').journalTabModuleMocks.journalStoreSelectors());
jest.mock('../promptGenerator', () => require('./journalTabMocks').journalTabModuleMocks.promptGenerator());
jest.mock('../firstSessionPrompt', () => require('./journalTabMocks').journalTabModuleMocks.firstSessionPrompt());
jest.mock('../../../hooks/useHomePromptOptions', () => require('./journalTabMocks').journalTabModuleMocks.homeOptionsWithoutProvider());
jest.mock('../../../services/onboardingProfile', () => require('./journalTabMocks').journalTabModuleMocks.onboardingProfile());
jest.mock('../../../services/seedQuestionHistory', () => require('./journalTabMocks').journalTabModuleMocks.seedQuestionHistory());
jest.mock('../../../store/onboardingSeedGate', () => require('./journalTabMocks').journalTabModuleMocks.onboardingSeedGate());
jest.mock('../../../supabase/config', () => require('./journalTabMocks').journalTabModuleMocks.supabaseConfig());
jest.mock('react-native-safe-area-context', () => require('./journalTabMocks').journalTabModuleMocks.safeArea());
// No echo, so the Ago card's slot stays empty and the insight is the first card.
jest.mock('../../../supabase/journal', () => ({ loadEntryFindings: jest.fn(), loadEntriesWrittenIn: jest.fn(async () => []) }));

// What the screen reads at launch and from its stack: Reduce Motion as Reanimated captured it,
// and whether the push that brought the screen in has ended (useScreenEntered.test.ts).
const mockScreen = { reduceMotionAtLaunch: false, entered: true };
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  // The default export spelled out: a spread drops it, and CardExit renders Animated.View.
  return { ...actual, __esModule: true, default: actual.default, useReducedMotion: () => mockScreen.reduceMotionAtLaunch };
});
jest.mock('../../../hooks/useScreenEntered', () => ({ useScreenEntered: () => mockScreen.entered }));

let timing: jest.SpyInstance;

beforeEach(() => {
  beforeEachJournalTab();
  mockScreen.reduceMotionAtLaunch = false;
  mockScreen.entered = true;
  // One insight, one server prompt (plus the open question) and one entry: four cards.
  mockHome.insight = { id: 'i1', title: 'The Critic softened this week' };
  timing = jest.spyOn(Animated, 'timing');
});
afterEach(() => timing.mockRestore());

/** The entrance each card started, in call order: every card's config carries a delay. */
const entrances = () => timing.mock.calls.filter(([, config]) => 'delay' in config).map(([, config]) => config);

async function mount() {
  await render(<JournalTab />);
  await act(async () => {});
}

describe('JournalTab, the card entrances (goodparts-5gj)', () => {
  it('gives every card one entrance on mount, staggered top to bottom on the native driver', async () => {
    await mount();
    const started = entrances();
    // The insight (slot 1), the prompt and the open question (2, 3), then the Recent row (4).
    expect(started.map((c) => c.delay)).toEqual([1, 2, 3, 4].map((slot) => slot * CARD_ENTRANCE_STEP_MS));
    for (const config of started) {
      expect(config).toMatchObject({ toValue: 1, duration: Motion.gentle, useNativeDriver: true });
    }
  });

  it('replays nothing on a re-render', async () => {
    await mount();
    const before = entrances().length;
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(entrances()).toHaveLength(before);
  });

  it('plays an entrance for a prompt that arrives later, at its own slot, and for no other card', async () => {
    await mount();
    const before = entrances().length;
    setState({ serverPrompts: [prompt('a'), prompt('b')] });
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(screen.getByText('Prompt b')).toBeTruthy();
    const arrived = entrances().slice(before);
    expect(arrived).toHaveLength(1);
    expect(arrived[0].delay).toBe(3 * CARD_ENTRANCE_STEP_MS);
  });

  it('plays an entrance for an entry that arrives later, and for no other card', async () => {
    await mount();
    const before = entrances().length;
    setState({ entries: [{ id: 'e1' }, { id: 'e2' }] });
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(screen.getAllByTestId('feed-row')).toHaveLength(2);
    expect(entrances().slice(before)).toHaveLength(1);
  });

  it('under Reduce Motion at launch, every card fades at once with no stagger', async () => {
    mockScreen.reduceMotionAtLaunch = true;
    await mount();
    const started = entrances();
    expect(started).toHaveLength(4);
    for (const config of started) {
      expect(config).toMatchObject({ delay: 0, duration: Motion.fast });
    }
  });

  it('holds every entrance until the screen has slid in, with the held cards off the screen reader', async () => {
    mockScreen.entered = false;
    await mount();
    expect(screen.getByText('Prompt a', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Prompt a')).toBeNull();
    expect(entrances()).toHaveLength(0);
    mockScreen.entered = true;
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(screen.getByText('Prompt a')).toBeTruthy();
    expect(entrances()).toHaveLength(4);
  });
});
