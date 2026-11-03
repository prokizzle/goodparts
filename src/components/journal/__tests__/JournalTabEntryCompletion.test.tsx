import React from 'react';
import { AccessibilityInfo, Animated, AppState, StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import JournalTab from '../../../../app/(tabs)/journal';
import { HitTarget } from '../../../design-tokens/spacing';
import { loadEntryFindings } from '../../../supabase/journal';
import { mockHome, mockPush } from './journalTabMocks';
import { beforeEachJournalTab, prompt, setState, textsInOrder } from './journalTabHarness';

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
jest.mock('../../../supabase/journal', () => ({ loadEntryFindings: jest.fn(), loadEntriesWrittenIn: jest.fn(async () => []) }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success' },
}));

const TITLE = 'Your entry is ready';
const FOUND = {
  entryId: 'e1',
  effectiveAtMs: Date.parse('2026-10-01T11:58:00Z'),
  reflection: null,
  subject: null,
  parts: [{ id: 'p1', name: 'Critic', firstSeenMs: Date.parse('2026-10-01T11:58:00Z') }],
  people: [{ id: 'm1', name: 'Teddy', firstSeenMs: Date.parse('2026-09-01T00:00:00Z') }],
  insightIds: [],
  fromTake: true,
};

const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
let announce: jest.SpyInstance;
let reduceMotion: boolean;

beforeEach(() => {
  beforeEachJournalTab();
  setState({
    entries: [{ id: 'e1', status: 'analyzing' }],
    accountDataGeneration: 0,
    loadsApplied: 1,
  });
  reduceMotion = false;
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => 'active' });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => Promise.resolve(reduceMotion));
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  (loadEntryFindings as jest.Mock).mockResolvedValue(FOUND);
});
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', originalCurrentState);
  jest.restoreAllMocks();
});

/** Home mounted with e1 running, then e1 finishing. */
async function finish() {
  await render(<JournalTab />);
  setState({ entries: [{ id: 'e1', status: 'enriched' }] });
  await screen.rerender(<JournalTab />);
  await act(async () => {});
}

const cardButton = () => screen.getByRole('button', { name: /^Your entry is ready/ });
const dismissButton = () => screen.getByRole('button', { name: 'Dismiss entry summary' });

describe('JournalTab, the entry completion card (GOO-911)', () => {
  it('appears under the greeting, above the prompt cards, when an entry finishes', async () => {
    await finish();
    expect(cardButton().props.accessibilityLabel).toBe('Your entry is ready. 1 person, 1 new part. Still looking for more');
    expect(loadEntryFindings).toHaveBeenCalledWith('e1');
    const texts = textsInOrder();
    expect(texts.indexOf(TITLE)).toBeLessThan(texts.indexOf('Prompt a'));
    expect(texts).toContain('1 person · 1 new part');
  });

  it('does not appear for an entry already done when Home mounted', async () => {
    setState({ entries: [{ id: 'e1', status: 'enriched' }] });
    await render(<JournalTab />);
    await act(async () => {});
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(loadEntryFindings).not.toHaveBeenCalled();
  });

  it('buzzes and speaks counts once, with no names, on a focused Home', async () => {
    await finish();
    await screen.rerender(<JournalTab />);
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Entry ready. 1 person, 1 part noticed.');
  });

  it('appears silently when Home is not focused', async () => {
    mockHome.isFocused = false;
    await finish();
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('speaks a late update once, coalesced', async () => {
    jest.useFakeTimers();
    try {
      await finish();
      (loadEntryFindings as jest.Mock).mockResolvedValue({ ...FOUND, insightIds: ['i1'] });
      setState({ serverPrompts: [prompt('a'), prompt('b')] });
      await screen.rerender(<JournalTab />);
      await act(async () => {});
      await act(async () => { jest.advanceTimersByTime(3_000); });
      expect(announce).toHaveBeenCalledTimes(2);
      expect(announce).toHaveBeenLastCalledWith('Entry update: a new insight, 1 new prompt.');
      expect(screen.getByText('New insight')).toBeTruthy();
      expect(screen.getByText('1 new prompt below')).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('counts only the new prompts Home lists, not one held back for a pending take', async () => {
    await finish();
    setState({
      serverPrompts: [prompt('a'), prompt('b'), prompt('c')],
      pendingTranscriptions: [{ jobId: 'j1', durationSec: 3, createdAt: 1, status: 'transcribing', promptId: 'c' }],
    });
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(screen.getByText('1 new prompt below')).toBeTruthy();
  });

  // Home's card entrances (goodparts-5gj) run Animated.timing too, always with a delay; the
  // completion card's own entrance is the one call without one.
  const completionTimings = (timing: jest.SpyInstance) =>
    timing.mock.calls.filter(([, config]) => !('delay' in config));

  it('fades in when Reduce Motion is off', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    await render(<JournalTab />);
    await act(async () => {});
    setState({ entries: [{ id: 'e1', status: 'enriched' }] });
    await screen.rerender(<JournalTab />);
    expect(completionTimings(timing)).toHaveLength(1);
  });

  it('does not animate with Reduce Motion on', async () => {
    reduceMotion = true;
    const timing = jest.spyOn(Animated, 'timing');
    await render(<JournalTab />);
    await act(async () => {});
    setState({ entries: [{ id: 'e1', status: 'enriched' }] });
    await screen.rerender(<JournalTab />);
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(completionTimings(timing)).toHaveLength(0);
  });

  it('opens the entry on tap, and goes', async () => {
    await finish();
    await fireEvent.press(cardButton());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'e1' } });
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('goes on its dismiss control, a labelled 44pt target', async () => {
    await finish();
    const style = StyleSheet.flatten(dismissButton().props.style) as { width: number; height: number };
    expect(style.width).toBeGreaterThanOrEqual(HitTarget);
    expect(style.height).toBeGreaterThanOrEqual(HitTarget);
    await fireEvent.press(dismissButton());
    // The card folds away first (goodparts-jss), then its dismiss runs.
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('goes when the next take starts', async () => {
    await finish();
    mockHome.recording = { ...mockHome.recording, takeInFlight: true };
    await screen.rerender(<JournalTab />);
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it('goes when the first-completion handoff opens the same entry', async () => {
    (jest.requireMock('../../../services/firstCompletionSeen').hasSeenFirstCompletion as jest.Mock)
      .mockResolvedValueOnce(false)
      .mockResolvedValue(false);
    await render(<JournalTab />);
    await act(async () => {});
    mockHome.handoffTarget = 'e1';
    setState({ entries: [{ id: 'e1', status: 'enriched' }] });
    await screen.rerender(<JournalTab />);
    await act(async () => {});
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'e1' } });
    expect(screen.queryByText(TITLE)).toBeNull();
  });
});

describe('JournalTab, the New chip on prompt cards (GOO-911)', () => {
  it('marks a prompt that arrives while Home is open, without reordering', async () => {
    await render(<JournalTab />);
    setState({ serverPrompts: [prompt('a'), prompt('b')] });
    await screen.rerender(<JournalTab />);
    expect(screen.getAllByText('New')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /^New\. Prompt b, / })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Prompt a, / })).toBeTruthy();
    const texts = textsInOrder();
    expect(texts.indexOf('Prompt a')).toBeLessThan(texts.indexOf('Prompt b'));
  });
});
