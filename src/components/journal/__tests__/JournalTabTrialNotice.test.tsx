import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import JournalTab from '../../../../app/(tabs)/journal';
import { mockHome } from './journalTabMocks';
import { beforeEachJournalTab, setState } from './journalTabHarness';
import { markTrialNoticeShown, readTrialNoticeShown } from '../../../services/trialNotices';
import { TRIAL_ONE_LEFT, TRIAL_ONE_LEFT_DISMISS, TRIAL_ONE_LEFT_STAYS } from '../../paywall/trialRevealCopy';

/**
 * Home's one-free-entry-left line (GOO-1151): under the greeting, once per account, never for
 * the `none` moment (a subscriber, the paywall switch off, an unread count). The shown flag is
 * faked; the hook, the decision and the line run for real.
 */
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
jest.mock('../../../supabase/journal', () => ({ loadEntryFindings: jest.fn(async () => null), loadEntriesWrittenIn: jest.fn(async () => []) }));
jest.mock('../../../services/trialNotices', () => ({
  ...jest.requireActual('../../../services/trialNotices'),
  readTrialNoticeShown: jest.fn(),
  markTrialNoticeShown: jest.fn(async () => {}),
}));

const LINE = `${TRIAL_ONE_LEFT} ${TRIAL_ONE_LEFT_STAYS}`;

beforeEach(() => {
  beforeEachJournalTab();
  setState({ entries: [{ id: 'e1', status: 'enriched' }], accountDataGeneration: 0, loadsApplied: 1 });
  (readTrialNoticeShown as jest.Mock).mockResolvedValue(false);
});

async function renderHome() {
  await render(<JournalTab />);
  await act(async () => {});
}

describe('home trial notice (GOO-1151)', () => {
  it('says one free entry is left, once, and marks it shown for the account', async () => {
    mockHome.recording = { ...mockHome.recording, trialMoment: 'one_left' };
    await renderHome();
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(readTrialNoticeShown).toHaveBeenCalledWith('one_left', 'u1');
    expect(markTrialNoticeShown).toHaveBeenCalledWith('one_left', 'u1');
  });

  it('goes when dismissed', async () => {
    mockHome.recording = { ...mockHome.recording, trialMoment: 'one_left' };
    await renderHome();
    await act(async () => {
      fireEvent.press(screen.getByLabelText(TRIAL_ONE_LEFT_DISMISS));
    });
    // The card folds away first (goodparts-jss), then its dismiss runs.
    await waitFor(() => expect(screen.queryByText(LINE)).toBeNull());
  });

  it('stays away once the account has seen it', async () => {
    mockHome.recording = { ...mockHome.recording, trialMoment: 'one_left' };
    (readTrialNoticeShown as jest.Mock).mockResolvedValue(true);
    await renderHome();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(markTrialNoticeShown).not.toHaveBeenCalled();
  });

  it('waits for Home to have focus: it stays unmarked behind another tab, then shows on return', async () => {
    mockHome.recording = { ...mockHome.recording, trialMoment: 'one_left' };
    mockHome.isFocused = false;
    await render(<JournalTab />);
    await act(async () => {});
    expect(screen.queryByText(LINE)).toBeNull();
    expect(markTrialNoticeShown).not.toHaveBeenCalled();

    mockHome.isFocused = true;
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(screen.getByText(LINE)).toBeTruthy();
    expect(markTrialNoticeShown).toHaveBeenCalledWith('one_left', 'u1');
  });

  it.each(['none', 'exhausted'] as const)('shows nothing at the %s moment', async (trialMoment) => {
    mockHome.recording = { ...mockHome.recording, trialMoment };
    await renderHome();
    expect(screen.queryByText(LINE)).toBeNull();
    expect(screen.queryByLabelText(TRIAL_ONE_LEFT_DISMISS)).toBeNull();
  });
});
