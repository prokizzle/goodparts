import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import EntryDetail from '../../../../app/entry/[id]';
import { useJournalStore } from '../../../store/journalStore';
import { markTrialNoticeShown, readTrialNoticeShown } from '../../../services/trialNotices';
import { TRIAL_CLOSE_LINE, TRIAL_CLOSE_LINK } from '../../paywall/trialRevealCopy';
import { markFirstCompletionSeen } from '../../../services/firstCompletionSeen';

/**
 * The close-of-trial line (GOO-1151): on the newest entry's completed view after the last free
 * entry, once per account, with a soft link to the upgrade screen as a trial-ending opening.
 */
const mockPush = jest.fn();
const mockBack = jest.fn();
let mockId = 'entry-5';
let mockFocused = true;

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ id: mockId }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
  useIsFocused: () => mockFocused,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
const mockShowPaywall = jest.fn();
let mockTrialMoment: 'one_left' | 'exhausted' | 'none' = 'exhausted';
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ showPaywall: mockShowPaywall, trialMoment: mockTrialMoment }),
}));
jest.mock('../../../services/trialNotices', () => ({
  ...jest.requireActual('../../../services/trialNotices'),
  readTrialNoticeShown: jest.fn(),
  markTrialNoticeShown: jest.fn(async () => {}),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
// Records its props, so a letter can be held to copy-only (GOO-787).
const mockContentMenu = jest.fn((_props: unknown) => null);
jest.mock('../../ContentMenu', () => ({ ContentMenu: (props: unknown) => mockContentMenu(props) }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../services/firstCompletionSeen', () => ({ markFirstCompletionSeen: jest.fn() }));
let mockLoadErrorReviewed = false;
jest.mock('../entryDetailCopy', () => {
  const actual = jest.requireActual('../entryDetailCopy');
  return Object.defineProperty({ ...actual }, 'ENTRY_LOAD_ERROR_REVIEWED', { get: () => mockLoadErrorReviewed });
});
jest.mock('../../../supabase/config', () => ({}));

const mockStore = useJournalStore as unknown as jest.Mock;

function entry(id: string, status: string, day = 9, source?: string) {
  return {
    id,
    title: 'Sunday',
    status,
    ...(source ? { source } : {}),
    transcript: 'A short synthetic take about a calm walk.',
    createdAt: new Date(Date.UTC(2026, 7, day, 10)),
    analysis: { summary: 'A pause.', themes: ['rest'], mood: { primary: 'calm' } },
  };
}

/** The five free takes, newest first: entry-5 is the one that spent the last slot. */
function fiveTakes(status5 = 'enriched') {
  return [5, 4, 3, 2, 1].map((n) => entry(`entry-${n}`, n === 5 ? status5 : 'enriched', n));
}

function mountStore(overrides: Record<string, unknown> = {}) {
  const state = {
    uid: 'u1',
    accountDataGeneration: 0,
    entries: fiveTakes(),
    detachedEntries: {},
    loadEntry: jest.fn().mockResolvedValue(null),
    pipelineStatuses: {},
    watchPipeline: jest.fn(() => () => {}),
    watchReflection: jest.fn(() => () => {}),
    loadEntryParts: jest.fn().mockResolvedValue([]),
    loadEntryPersons: jest.fn().mockResolvedValue([]),
    retryEntry: jest.fn().mockResolvedValue(undefined),
    entryDeletesInFlight: [],
    ...overrides,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  return state;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockId = 'entry-5';
  mockFocused = true;
  mockTrialMoment = 'exhausted';
  (readTrialNoticeShown as jest.Mock).mockResolvedValue(false);
  (markFirstCompletionSeen as jest.Mock).mockResolvedValue(undefined);
});

async function renderEntry() {
  await render(<EntryDetail />);
  await act(async () => {});
}

describe('EntryDetail, the close-of-trial line (GOO-1151)', () => {
  it('says this was the last free entry, once, and links to the upgrade screen as trial_gate', async () => {
    mountStore();
    await renderEntry();
    expect(screen.getByText(TRIAL_CLOSE_LINE)).toBeTruthy();
    expect(markTrialNoticeShown).toHaveBeenCalledWith('close_of_trial', 'u1');
    fireEvent.press(screen.getByRole('link', { name: TRIAL_CLOSE_LINK }));
    expect(mockShowPaywall).toHaveBeenCalledWith('trial_gate');
  });

  it('stays away once the account has seen it', async () => {
    (readTrialNoticeShown as jest.Mock).mockResolvedValue(true);
    mountStore();
    await renderEntry();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();
  });

  it('shows nothing on an older entry, or before the newest one completes', async () => {
    mockId = 'entry-4';
    mountStore();
    await renderEntry();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();

    mockId = 'entry-5';
    mountStore({ entries: fiveTakes('analyzing') });
    await renderEntry();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();
    expect(markTrialNoticeShown).not.toHaveBeenCalled();
  });

  it('gives an import at the head of the feed no line, and keeps it on the fifth take', async () => {
    mockId = 'import-1';
    mountStore({ entries: [entry('import-1', 'enriched', 20, 'import'), ...fiveTakes()] });
    await renderEntry();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();
    expect(markTrialNoticeShown).not.toHaveBeenCalled();

    mockId = 'entry-5';
    await renderEntry();
    expect(screen.getByText(TRIAL_CLOSE_LINE)).toBeTruthy();
  });

  it('suppresses the line on the fourth take once the fifth is deleted, before and after the reload', async () => {
    mockId = 'entry-4';
    const remaining = fiveTakes().slice(1);
    const listedBeforeReload = fiveTakes().map(({ id, createdAt }) => ({ id, createdAt }));
    mountStore({ entries: remaining, livedTakes: listedBeforeReload });
    await renderEntry();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();

    mountStore({ entries: remaining, livedTakes: listedBeforeReload.slice(1) });
    await renderEntry();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();
    expect(markTrialNoticeShown).not.toHaveBeenCalled();
  });

  it('does not mark the line shown when its flag read lands after the screen lost focus', async () => {
    let resolveRead!: (shown: boolean) => void;
    (readTrialNoticeShown as jest.Mock).mockImplementationOnce(
      () => new Promise<boolean>((resolve) => { resolveRead = resolve; }),
    );
    mountStore();
    await render(<EntryDetail />);
    mockFocused = false;
    await screen.rerender(<EntryDetail />);
    await act(async () => resolveRead(false));
    expect(markTrialNoticeShown).not.toHaveBeenCalled();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();
  });

  it.each(['none', 'one_left'] as const)('shows nothing at the %s moment', async (moment) => {
    mockTrialMoment = moment;
    mountStore();
    await renderEntry();
    expect(screen.queryByText(TRIAL_CLOSE_LINE)).toBeNull();
  });
});
