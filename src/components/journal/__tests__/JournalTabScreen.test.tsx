import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { HitTarget } from '../../../design-tokens/spacing';
import { confirmDestructive } from '../../primitives/confirmDestructive';
import JournalTab from '../../../../app/(tabs)/journal';
import MoreWaysSheetRoute from '../../../../app/more-ways';
import { hasSeenFirstCompletion, markFirstCompletionSeen } from '../../../services/firstCompletionSeen';
import { IDLE_RECORDING, mockBeginRecord, mockHome, mockPush, mockRefreshPermission, refuseStart } from './journalTabMocks';
import {
  DEFAULT_DAILY,
  SPEAK_FREELY,
  beforeEachJournalTab,
  cardFor,
  prompt,
  recordButtons,
  recordOpts,
  setState,
  speakFreely,
  state,
  textsInOrder,
} from './journalTabHarness';

// What a screen reader hears about a start from home is in JournalTabAnnouncements.test.tsx.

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
jest.mock('../../recall/askJournalFlag', () => require('./journalTabMocks').journalTabModuleMocks.askJournalFlag());
jest.mock('react-native-safe-area-context', () => require('./journalTabMocks').journalTabModuleMocks.safeArea());

beforeEach(beforeEachJournalTab);

describe('JournalTab', () => {
  it('shows skeleton rows, not a spinner prompt, on the first load', async () => {
    setState({ entries: [], isLoading: true });
    await render(<JournalTab />);

    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Gathering your journal…')).toBeNull();
  });

  it('shows a failed prompt dismissal next to the card, with a retry that clears it', async () => {
    const resolvePrompt = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    const retireServerPrompt = jest.fn();
    setState({ resolvePrompt, retireServerPrompt });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Stop asking this' }));
    const { onConfirm } = (confirmDestructive as jest.Mock).mock.calls[0][0];
    await act(async () => onConfirm());

    // The card folds away first (goodparts-jss), then the prompt retires.
    await waitFor(() => expect(retireServerPrompt).toHaveBeenCalledWith('a'));
    await waitFor(() => expect(screen.getByText('Couldn’t save that. The prompt may come back.')).toBeTruthy());

    await fireEvent.press(screen.getByLabelText('Retry'));

    expect(resolvePrompt).toHaveBeenLastCalledWith('a', 'dismissed');
    await waitFor(() => expect(screen.queryByText('Couldn’t save that. The prompt may come back.')).toBeNull());
  });

  it('leads with the insight, above the first prompt card', async () => {
    mockHome.insight = { id: 'i1', title: 'The Critic softened this week' };
    await render(<JournalTab />);

    const texts = textsInOrder();
    expect(screen.getByLabelText(/Open insight/)).toBeTruthy();
    expect(texts.indexOf('The Critic softened this week')).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf('The Critic softened this week')).toBeLessThan(texts.indexOf('Prompt a'));
    // The section head is gone; "See all" survives as a link under the card.
    expect(screen.queryByText("Today's brief")).toBeNull();
    expect(screen.getByRole('button', { name: 'See all insights' })).toBeTruthy();
  });

  // Two "See all" links on one screen: each is announced by where it goes, and they look alike.
  it("draws the insight's See all like Recent's, and names each by its target", async () => {
    mockHome.insight = { id: 'i1', title: 'The Critic softened this week' };
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'See all insights' }));
    expect(mockPush).toHaveBeenLastCalledWith('/insights');
    await fireEvent.press(screen.getByRole('button', { name: 'See all entries' }));
    expect(mockPush).toHaveBeenLastCalledWith('/history');

    const [insightLink, recentLink] = screen.getAllByText('See all');
    expect(StyleSheet.flatten(insightLink.props.style)).toEqual(StyleSheet.flatten(recentLink.props.style));
  });

  it('renders a card for each record-answerable prompt, in order, then Speak freely', async () => {
    setState({ serverPrompts: [prompt('a'), prompt('b')] });
    await render(<JournalTab />);

    expect(recordButtons().map((b) => b.props.accessibilityLabel)).toEqual([
      'Record: Prompt a',
      'Record: Prompt b',
      `Record: ${DEFAULT_DAILY}`,
    ]);
    const texts = textsInOrder();
    expect(texts.indexOf(DEFAULT_DAILY)).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf(DEFAULT_DAILY)).toBeLessThan(texts.indexOf(SPEAK_FREELY));
  });

  it('records a server prompt against its id, naming its card', async () => {
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt a' }));

    expect(mockBeginRecord).toHaveBeenCalledWith('a', { ...recordOpts('Prompt a', null), promptKey: 'a' });
  });

  // GOO-716: the screen used to hand the fallback over as bare text, so a take answering
  // the daily prompt that names a part was saved with no subject.
  it('records the daily prompt against the part it names', async () => {
    const text = 'What is the Critic trying to protect you from?';
    mockHome.dayPrompt = { id: 'part:p1', text, source: 'part', subject: { kind: 'part', id: 'p1' } };
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: `Record: ${text}` }));

    expect(mockBeginRecord).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ promptText: text, subject: { kind: 'part', id: 'p1' }, promptKey: 'part:p1' }),
    );
  });

  it('records the generic open question with no subject when there is no daily prompt', async () => {
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: `Record: ${DEFAULT_DAILY}` }));

    expect(mockBeginRecord).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ promptText: DEFAULT_DAILY, subject: null, promptKey: 'daily' }),
    );
  });

  it('starts a free take from Speak freely, with no prompt and no subject', async () => {
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());

    expect(mockBeginRecord).toHaveBeenCalledTimes(1);
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(undefined, null));
  });

  // Review Focus #5. Its empty Recent section is the Recent strip's own case (Ruling 5).
  it('shows a new user the daily prompt card and Speak freely, with no insight container', async () => {
    setState({ serverPrompts: [] });
    await render(<JournalTab />);

    expect(screen.getByText(DEFAULT_DAILY)).toBeTruthy();
    expect(recordButtons()).toHaveLength(1);
    expect(speakFreely()).toBeTruthy();
    expect(screen.queryByLabelText(/Open insight/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'See all insights' })).toBeNull();
  });

  // Ruling 4: the card body opens /prompt/[key] now that the route exists (GOO-722). The body is
  // the headline with its provenance line (GOO-726).
  it("opens a card's prompt detail by its key when its body is pressed", async () => {
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Prompt a, Something new to explore' }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/prompt/[key]', params: { key: 'a' } });

    await fireEvent.press(screen.getByRole('button', { name: `${DEFAULT_DAILY}, Today's question` }));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/prompt/[key]', params: { key: 'daily' } });
    expect(mockBeginRecord).not.toHaveBeenCalled();
  });
});

describe('JournalTab, the first-completion handoff', () => {
  const entryPush = { pathname: '/entry/[id]', params: { id: 'e1' } };

  it('opens the first finished entry once, and marks the moment seen first', async () => {
    mockHome.handoffTarget = 'e1';
    (hasSeenFirstCompletion as jest.Mock).mockResolvedValue(false);
    await render(<JournalTab />);

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(entryPush));
    expect(markFirstCompletionSeen).toHaveBeenCalledTimes(1);
  });

  // GOO-726: home read the flag once, on mount, and kept it. The user opened the entry
  // themselves (the entry screen burns the flag), came back, and home pushed it again.
  it('does not reopen an entry once the flag was burned elsewhere since home read it', async () => {
    mockHome.handoffTarget = 'e1';
    (hasSeenFirstCompletion as jest.Mock).mockResolvedValueOnce(false).mockResolvedValue(true);
    await render(<JournalTab />);

    await waitFor(() => expect(hasSeenFirstCompletion).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(mockPush).not.toHaveBeenCalledWith(entryPush);
    expect(markFirstCompletionSeen).not.toHaveBeenCalled();
  });

  it('skips the moment when the flag cannot be read back at the handoff', async () => {
    mockHome.handoffTarget = 'e1';
    (hasSeenFirstCompletion as jest.Mock).mockResolvedValueOnce(false).mockRejectedValue(new Error('storage'));
    await render(<JournalTab />);

    await waitFor(() => expect(hasSeenFirstCompletion).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(mockPush).not.toHaveBeenCalledWith(entryPush);
  });
});

// Home shows three entries and never pages, so offline there is not about loading more.
it("tells home it is offline without promising more entries to load", async () => {
  mockHome.online = false;
  await render(<JournalTab />);

  expect(screen.getByText("You're offline. Your journal will catch up when you reconnect.")).toBeTruthy();
  expect(screen.queryByText(/load more/)).toBeNull();
});

describe('JournalTab, the Recent strip', () => {
  const rowIds = () => screen.queryAllByTestId('feed-row').map((row) => String(row.props.children));

  it('shows the 3 newest entries under Recent, and See all opens History', async () => {
    setState({ entries: ['e1', 'e2', 'e3', 'e4', 'e5'].map((id) => ({ id })) });
    await render(<JournalTab />);

    const texts = textsInOrder();
    expect(texts.indexOf('Recent')).toBeGreaterThan(texts.indexOf(SPEAK_FREELY));
    expect(rowIds()).toEqual(['e1', 'e2', 'e3']);

    await fireEvent.press(screen.getByRole('button', { name: 'See all entries' }));

    expect(mockPush).toHaveBeenCalledWith('/history');
  });

  it('offers See all with a single entry, since History also holds filters and older pages', async () => {
    await render(<JournalTab />);

    expect(rowIds()).toEqual(['e1']);
    expect(screen.getByRole('button', { name: 'See all entries' })).toBeTruthy();
  });

  // Review Focus #5's empty Recent section (Ruling 5): a new user, with no entries, no insight
  // and no server prompts, sees the section and its empty prompt but nothing leading to History.
  it('shows a new user an empty Recent section with no See all', async () => {
    setState({ entries: [], serverPrompts: [] });
    await render(<JournalTab />);

    expect(screen.getByText('Recent')).toBeTruthy();
    expect(rowIds()).toEqual([]);
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'See all entries' })).toBeNull();
    expect(screen.queryByText('See all')).toBeNull();
    expect(screen.queryByLabelText(/Open insight/)).toBeNull();
    expect(recordButtons()).toHaveLength(1);
    expect(speakFreely()).toBeTruthy();
  });
});

describe('JournalTab, microphone access and a live take', () => {
  const expectCaptureDisabled = async () => {
    const buttons = [...recordButtons(), speakFreely()];
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      await fireEvent.press(button);
    }
    expect(mockBeginRecord).not.toHaveBeenCalled();
  };

  it('asks for the mic above the cards and disables capture until it is granted', async () => {
    mockHome.micGranted = false;
    await render(<JournalTab />);

    expect(mockHome.micAccessProps).toEqual({ onGranted: mockRefreshPermission });
    expect(mockHome.footerProps).toBeNull();
    await expectCaptureDisabled();
  });

  it('keeps capture disabled while mic access is still being checked', async () => {
    mockHome.micGranted = null;
    await render(<JournalTab />);

    // MicrophoneAccess renders nothing while the status is unknown; home only hands it the callback.
    expect(mockHome.micAccessProps).toEqual({ onGranted: mockRefreshPermission });
    await expectCaptureDisabled();
  });

  it('swaps the grant row for the recording status once access arrives, and records', async () => {
    mockHome.micGranted = false;
    mockHome.recording = { ...IDLE_RECORDING, error: 'Could not start recording', hint: 'Voice model is preparing' };
    await render(<JournalTab />);

    mockHome.micGranted = true;
    mockHome.micAccessProps = null;
    await screen.rerender(<JournalTab />);

    expect(mockHome.micAccessProps).toBeNull();
    expect(mockHome.footerProps).toEqual({ error: 'Could not start recording', hint: 'Voice model is preparing' });
    expect(speakFreely()).not.toBeDisabled();
    await fireEvent.press(speakFreely());
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(undefined, null));
  });

  // beginRecord is a stop toggle during a take, so an enabled control here would end it.
  // RecordingSheet owns stop.
  it('cannot stop a live take from home', async () => {
    mockHome.recording = { ...IDLE_RECORDING, recording: true, takeInFlight: true };
    await render(<JournalTab />);

    expect(mockHome.micAccessProps).toBeNull();
    expect(mockHome.footerProps).toEqual({ error: null, hint: null });
    await expectCaptureDisabled();
  });
});

// A start can fail without opening the RecordingSheet (the voice model still preparing, a
// consent save error, a start failure), and the flow's hint or error is then the only
// feedback. It shows under the control that raised it, never above a list that can push it
// off screen (task-T5-1).
describe('JournalTab, where a blocked start is reported', () => {
  const HINT = 'Voice model is preparing';
  const STATUS = `Status: ${HINT}`;
  /** beginRecord blocks the start and surfaces the hint, as the provider does for a model
   *  that is not ready. */
  const blockStartsWithHint = () =>
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockHome.recording = { ...IDLE_RECORDING, hint: HINT };
      return refuseStart('model', opts);
    });
  const expectAboveTheList = () => {
    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    for (const text of ['Prompt a', 'Prompt b']) {
      expect(within(cardFor(text)).queryByTestId('record-status')).toBeNull();
    }
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBeGreaterThan(texts.indexOf('The Critic softened this week'));
    expect(texts.indexOf(STATUS)).toBeLessThan(texts.indexOf('Prompt a'));
  };

  beforeEach(() => {
    mockHome.insight = { id: 'i1', title: 'The Critic softened this week' };
    setState({ serverPrompts: [prompt('a'), prompt('b')] });
  });

  it('shows the hint inside the pressed card when it is not the first, and nowhere else', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    expect(within(cardFor('Prompt b')).getByTestId('record-status')).toHaveTextContent(STATUS);
    expect(within(cardFor('Prompt a')).queryByTestId('record-status')).toBeNull();
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBeGreaterThan(texts.indexOf('Prompt b'));
    expect(texts.indexOf(STATUS)).toBeLessThan(texts.indexOf(DEFAULT_DAILY));
    // The card's Record pill sits at its leading edge, so the status under it starts there too.
    expect(mockHome.footerProps).toEqual({ error: null, hint: HINT, align: 'start' });
  });

  it('shows the hint directly under Speak freely after a free take', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);

    await fireEvent.press(speakFreely());

    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBe(texts.indexOf(SPEAK_FREELY) + 1);
    // Speak freely spans the column, and the status under it is centred.
    expect(mockHome.footerProps).toEqual({ error: null, hint: HINT });
  });

  it('shows the status above the list when nothing on home was tapped', async () => {
    mockHome.recording = { ...IDLE_RECORDING, hint: HINT };
    await render(<JournalTab />);

    expectAboveTheList();
    expect(mockHome.footerProps).toEqual({ error: null, hint: HINT });
  });

  it('moves the status above the list once the pressed card has left it', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    // Prompt b retires (dismissed, or answered from another screen).
    setState({ serverPrompts: [prompt('a')] });
    await screen.rerender(<JournalTab />);

    expect(screen.getAllByTestId('record-status')).toHaveLength(1);
    const texts = textsInOrder();
    expect(texts.indexOf(STATUS)).toBeLessThan(texts.indexOf('Prompt a'));
    expect(within(cardFor('Prompt a')).queryByTestId('record-status')).toBeNull();
  });

  it('moves the status above the list after home loses focus, since a take may start elsewhere', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    mockHome.isFocused = false;
    await screen.rerender(<JournalTab />);
    mockHome.isFocused = true;
    await screen.rerender(<JournalTab />);

    expectAboveTheList();
  });

  it('shows the grant row alone, with no status anywhere, while the mic is not granted', async () => {
    blockStartsWithHint();
    await render(<JournalTab />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record: Prompt b' }));

    mockHome.micGranted = false;
    await screen.rerender(<JournalTab />);

    expect(mockHome.micAccessProps).toEqual({ onGranted: mockRefreshPermission });
    expect(screen.queryAllByTestId('record-status')).toHaveLength(0);
  });
});

describe('JournalTab, unreadable session (GOO-535)', () => {
  const unreadableText = "Couldn't open your journal on this device. Tap to try again.";
  const mockConfirm = confirmDestructive as jest.Mock;

  function unreadable(offerFreshStart: boolean) {
    setState({
      entries: [],
      error: 'SessionUnreadableError: Your session could not be read from secure storage. Please try again.',
      sessionUnreadable: { offerFreshStart },
      startFresh: jest.fn().mockResolvedValue(undefined),
    });
  }

  it('offers only the retry before the threshold', async () => {
    unreadable(false);
    await render(<JournalTab />);

    expect(screen.getByText(unreadableText)).toBeTruthy();
    expect(screen.queryByText('Start fresh on this device')).toBeNull();
    expect(screen.queryByLabelText('Start fresh on this device')).toBeNull();
  });

 it('keeps retry on the prompt itself', async () => {
    unreadable(true);
    await render(<JournalTab />);

    await fireEvent.press(screen.getByText(unreadableText));

    expect(state.initialize).toHaveBeenCalledTimes(1);
    expect(state.startFresh).not.toHaveBeenCalled();
  });

  it('shows the fresh-start control once offered, as a button with a full hit target', async () => {
    unreadable(true);
    await render(<JournalTab />);

    const control = screen.getByRole('button', { name: 'Start fresh on this device' });
    expect(screen.getByText('Start fresh on this device')).toBeTruthy();
    expect(StyleSheet.flatten(control.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
  });

  it('asks for confirmation with the approved copy, and starts fresh only on confirm', async () => {
    unreadable(true);
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start fresh on this device' }));

    expect(mockConfirm).toHaveBeenCalledTimes(1);
    const options = mockConfirm.mock.calls[0][0];
    expect(options).toMatchObject({
      title: 'Start a new journal here?',
      message:
        "This device can't unlock your previous journal. If you'd signed in before, sign in again afterwards to get it back. If you never signed in, the earlier entries can't be recovered.",
      confirmLabel: 'Start fresh',
    });
    expect(state.startFresh).not.toHaveBeenCalled();

    await act(async () => {
      options.onConfirm();
    });

    expect(state.startFresh).toHaveBeenCalledTimes(1);
    expect(state.initialize).not.toHaveBeenCalled();
  });

  it('does nothing when the confirmation is cancelled', async () => {
    unreadable(true);
    await render(<JournalTab />);

    await fireEvent.press(screen.getByRole('button', { name: 'Start fresh on this device' }));

    // Cancel is the alert's own button: onConfirm is simply never called.
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(state.startFresh).not.toHaveBeenCalled();
    expect(state.initialize).not.toHaveBeenCalled();
  });
});

/** The glyph inside the empty prompt that shows `text`, with no mic beside it. Scoped to the
 *  prompt's frame, since Speak freely wears a mic of its own. */
const expectPromptGlyph = (text: string, glyph: string) => {
  const frame = screen.getByText(text).parent;
  if (!frame) throw new Error(`No frame holds "${text}"`);
  expect(within(frame).getByTestId(`icon-${glyph}`)).toBeTruthy();
  expect(within(frame).queryByTestId('icon-mic')).toBeNull();
};

it('does not offer an inert record button in the empty journal without mic access', async () => {
  mockHome.micGranted = false;
  setState({ entries: [] });
  await render(<JournalTab />);
  const text = 'Your entries will appear here. Microphone access is only needed to record.';
  expect(screen.getByText(text)).toBeTruthy();
  // Narrowed to the feed's empty prompt: the prompt cards' Record buttons are on screen too,
  // disabled, and are covered above.
  expect(screen.queryByRole('button', { name: text })).toBeNull();
  // Nor does it wear the record control's glyph (GOO-726).
  expectPromptGlyph(text, 'book');
});

it('records a free take from the empty journal prompt once the mic is granted', async () => {
  setState({ entries: [] });
  await render(<JournalTab />);

  // Home's empty prompt is a record control, so it wears the mic (History's never does).
  expect(within(screen.getByRole('button', { name: 'Nothing here yet.' })).getByTestId('icon-mic')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Nothing here yet.' }));

  expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(undefined, null));
});

// The empty prompt starts the same free take as Speak freely, so its status goes to the same
// place: under Speak freely, the nearest control above it.
it('reports a blocked start from the empty journal prompt under Speak freely', async () => {
  mockBeginRecord.mockImplementation(() => {
    mockHome.recording = { ...IDLE_RECORDING, error: 'Could not start recording' };
    return false;
  });
  setState({ entries: [] });
  await render(<JournalTab />);

  await fireEvent.press(screen.getByRole('button', { name: 'Nothing here yet.' }));

  expect(screen.getAllByTestId('record-status')).toHaveLength(1);
  const texts = textsInOrder();
  expect(texts.indexOf('Status: Could not start recording')).toBe(texts.indexOf(SPEAK_FREELY) + 1);
});

it('does not offer the empty journal prompt as a record button during a take', async () => {
  mockHome.recording = { ...IDLE_RECORDING, recording: true, takeInFlight: true };
  setState({ entries: [] });
  await render(<JournalTab />);

  expect(screen.getByText('Nothing here yet.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Nothing here yet.' })).toBeNull();
  expectPromptGlyph('Nothing here yet.', 'book');
});

// Only the record action waits for the mic and for a live take to end. A retry reloads the
// journal, which neither records nor stops a take, so it stays a button in every mic and take
// state. The unreadable-session retry (GOO-535) takes the same branch.
it.each([
  ['without mic access', false, false],
  ['while mic access is still being checked', null, false],
  ['during a take', true, true],
] as const)('keeps the empty journal prompt a retry button after a failed load, %s', async (_when, granted, take) => {
  mockHome.micGranted = granted;
  mockHome.recording = { ...IDLE_RECORDING, recording: take, takeInFlight: take };
  setState({ entries: [], error: 'TypeError: Network request failed' });
  await render(<JournalTab />);

  await fireEvent.press(screen.getByRole('button', { name: "Couldn't reach your journal. Tap to try again." }));

  expect(state.initialize).toHaveBeenCalledTimes(1);
  expect(mockBeginRecord).not.toHaveBeenCalled();
});

// GOO-977: Speak freely is home's primary control; the ways to begin that are not a recording
// (GOO-706, GOO-788, GOO-787) sit behind one quiet row under it.
describe('Speak freely, the primary record control', () => {
  it('is a full-width solid primary pill, 52pt tall, 24pt under the cards', async () => {
    await render(<JournalTab />);

    const pill = speakFreely();
    const style = StyleSheet.flatten(pill.props.style);
    expect(style).toMatchObject({ minHeight: 52, borderRadius: 999, marginTop: 24, backgroundColor: '#3f5038' });
    expect(style.alignSelf).not.toBe('center');
    expect(pill.props.accessibilityHint).toBe('Records without a question');
    expect(within(pill).getByTestId('icon-micFill')).toBeTruthy();
  });

  it('keeps its label while disabled, on the muted pair', async () => {
    mockHome.micGranted = false;
    await render(<JournalTab />);

    expect(speakFreely()).toBeDisabled();
    expect(StyleSheet.flatten(speakFreely().props.style).backgroundColor).toBe('#eee');
  });
});

describe('more ways to begin', () => {
  const MORE = 'More ways to begin';
  const FIND_CALM = 'Find some calm first';
  const ASK = 'Ask your journal';
  const LETTER = 'Write an unsent letter';

  it('sits under Speak freely and keeps the other entries off home', async () => {
    mockHome.askJournal = true;
    await render(<JournalTab />);

    const texts = textsInOrder();
    expect(texts.indexOf(MORE)).toBeGreaterThan(texts.indexOf(SPEAK_FREELY));
    expect(texts.indexOf(MORE)).toBeLessThan(texts.indexOf('Recent'));
    for (const title of [FIND_CALM, ASK, LETTER]) expect(screen.queryByText(title)).toBeNull();
    expect(StyleSheet.flatten(screen.getByRole('button', { name: MORE }).props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
  });

  it('opens the sheet and each entry reaches its screen without the microphone', async () => {
    mockHome.askJournal = true;
    // The sheet is its own route since goodparts-i4h: mount it above the tab once pushed, as the
    // stack would.
    const tree = (pushed: boolean) => (
      <>
        <JournalTab />
        {pushed ? <MoreWaysSheetRoute /> : null}
      </>
    );
    const view = await render(tree(false));

    await fireEvent.press(screen.getByRole('button', { name: MORE }));
    await view.rerender(tree(true));
    expect(screen.getByRole('button', { name: ASK })).toBeTruthy();
    expect(screen.getByRole('button', { name: LETTER })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: FIND_CALM }));

    expect(mockPush).toHaveBeenCalledWith('/self-finding');
    expect(mockBeginRecord).not.toHaveBeenCalled();
  });

  // None of the entries touches the microphone, so a take or a missing grant does not hold it back.
  it('stays available during a take and without mic access', async () => {
    mockHome.micGranted = false;
    mockHome.recording = { ...IDLE_RECORDING, recording: true, takeInFlight: true };
    await render(<JournalTab />);

    expect(screen.getByRole('button', { name: MORE })).not.toBeDisabled();
  });
});
