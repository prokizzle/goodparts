import { AppState } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import JournalTab from '../../../../app/(tabs)/journal';
import { loadEntriesWrittenIn, loadEntryFindings } from '../../../supabase/journal';
import { mockPush } from './journalTabMocks';
import { beforeEachJournalTab, setState, textsInOrder } from './journalTabHarness';

/**
 * Home's Ago card (GOO-766): a past entry on its anniversary, under the greeting, one at a time.
 * The read is faked; the matcher, the hook and the card run for real.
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
jest.mock('../../../supabase/journal', () => ({ loadEntryFindings: jest.fn(), loadEntriesWrittenIn: jest.fn() }));

// Today's date a year back, held to the 28th so no month rolls over (a 29 February has no year-ago
// twin); on the 29th to the 31st it is an anniversary earlier this week rather than today.
const YEAR_AGO = (() => {
  const d = new Date();
  return new Date(d.getFullYear() - 1, d.getMonth(), Math.min(d.getDate(), 28), 12);
})();
const EYEBROW = /^A year ago (today|this week)$/;
const ECHOED = { id: 'old1', status: 'enriched', createdAt: YEAR_AGO, title: 'A walk by the water', parts: [{ name: 'the driver', roleCategory: 'manager' }] };

const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;

beforeEach(() => {
  beforeEachJournalTab();
  setState({ entries: [{ id: 'e1', status: 'enriched' }], accountDataGeneration: 0, loadsApplied: 1 });
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => 'active' });
  (loadEntriesWrittenIn as jest.Mock).mockResolvedValue([ECHOED]);
  (loadEntryFindings as jest.Mock).mockResolvedValue(null);
});
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', originalCurrentState);
  jest.restoreAllMocks();
});

async function mount() {
  await render(<JournalTab />);
  await act(async () => {});
}

describe('JournalTab, the Ago card (GOO-766)', () => {
  it('echoes the year-old entry under the greeting, above the prompt cards', async () => {
    await mount();
    expect(screen.getByText(EYEBROW)).toBeTruthy();
    expect(screen.getByText('The driver was part of it.')).toBeTruthy();
    const texts = textsInOrder();
    expect(texts.indexOf('A walk by the water')).toBeLessThan(texts.indexOf('Prompt a'));
    expect(loadEntriesWrittenIn).toHaveBeenCalledTimes(1);
  });

  it('opens the source entry on a tap, and goes', async () => {
    await mount();
    await fireEvent.press(screen.getByRole('button', { name: /^A year ago/ }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'old1' } });
    expect(screen.queryByText(EYEBROW)).toBeNull();
  });

  it('goes on its dismiss control and stays gone', async () => {
    await mount();
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss this past entry' }));
    // The card folds away first (goodparts-jss), then its dismiss runs.
    await waitFor(() => expect(screen.queryByText(EYEBROW)).toBeNull());
    await screen.rerender(<JournalTab />);
    expect(screen.queryByText(EYEBROW)).toBeNull();
    expect(loadEntriesWrittenIn).toHaveBeenCalledTimes(1);
  });

  it('drops the card when its entry is deleted elsewhere, on the journal load that follows', async () => {
    await mount();
    expect(screen.getByText(EYEBROW)).toBeTruthy();
    (loadEntriesWrittenIn as jest.Mock).mockResolvedValue([]);
    setState({ loadsApplied: 2 });
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(loadEntriesWrittenIn).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(EYEBROW)).toBeNull();
  });

  it('shows nothing when no entry has an anniversary', async () => {
    (loadEntriesWrittenIn as jest.Mock).mockResolvedValue([]);
    await mount();
    expect(screen.queryByText(/ ago (today|this week)$/)).toBeNull();
  });

  it('waits while a completion card shows: home holds one such card at a time', async () => {
    (loadEntryFindings as jest.Mock).mockResolvedValue({
      entryId: 'e2', effectiveAtMs: Date.now(), reflection: null, subject: null,
      parts: [], people: [], insightIds: [], fromTake: true,
    });
    setState({ entries: [{ id: 'e2', status: 'analyzing' }] });
    await render(<JournalTab />);
    setState({ entries: [{ id: 'e2', status: 'enriched' }] });
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(screen.getByText('Your entry is ready')).toBeTruthy();
    expect(screen.queryByText(EYEBROW)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Dismiss entry summary' }));
    // The card folds away first (goodparts-jss), then its dismiss runs.
    await waitFor(() => expect(screen.getByText(EYEBROW)).toBeTruthy());
  });
});
