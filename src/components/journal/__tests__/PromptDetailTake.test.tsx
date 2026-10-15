import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { pinDay } from '../../../../test-support/localDayFixture';
import { mockBeginRecord, mockRecordingStore, mockRoute, refuseStart } from './promptDetailMocks';
import {
  ANSWERED,
  CRITIC,
  SAVE_FAILED,
  UNNAMED_PART_PROMPT,
  beforeEachPromptDetail,
  forgetOutcome,
  homeOption,
  mountStore,
  promptsReplaced,
  recordButton,
  renderScreen,
  takeOpens,
  takeRecords,
  takeSettles,
  takeStops,
} from './promptDetailHarness';

jest.mock('expo-router', () => require('./promptDetailMocks').promptDetailModuleMocks.expoRouter());
jest.mock('react-native-safe-area-context', () => require('./promptDetailMocks').promptDetailModuleMocks.safeAreaContext());
jest.mock('../../../theme/ThemeContext', () => require('./promptDetailMocks').promptDetailModuleMocks.themeContext());
jest.mock('../../GoodPartsIcon', () => require('./promptDetailMocks').promptDetailModuleMocks.goodPartsIcon());
jest.mock('../../../store/journalStore', () => require('./promptDetailMocks').promptDetailModuleMocks.journalStore());
jest.mock('../../../services/onboardingProfile', () => require('./promptDetailMocks').promptDetailModuleMocks.onboardingProfile());
jest.mock('../../../services/seedQuestionHistory', () => require('./promptDetailMocks').promptDetailModuleMocks.seedQuestionHistory());
jest.mock('../../recording/RecordingProvider', () => require('./promptDetailMocks').promptDetailModuleMocks.recordingProvider());
jest.mock('../../../services/recording', () => require('./promptDetailMocks').promptDetailModuleMocks.recordingService());
jest.mock('../../../hooks/usePermissions', () => require('./promptDetailMocks').promptDetailModuleMocks.permissions());
jest.mock('../../permissions/MicrophoneAccess', () => require('./promptDetailMocks').promptDetailModuleMocks.microphoneAccess());

beforeEach(beforeEachPromptDetail);

// A take for this screen's key is this screen's take, whichever screen started it: Record is
// disabled while it runs (the recording sheet owns stop), and once it has really recorded and
// stopped, its server prompt (or the first-session lead) is answered, with no Record left to
// answer it twice. A tap that never becomes a take leaves the question open with Record.
describe('PromptDetail, a take for this prompt', () => {
  beforeEach(() => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
  });

  it('counts a take started from home while this screen is open', async () => {
    // The screen stays mounted under a second (tabs) stacked on the root stack, whose home card
    // for s1 starts the take.
    await renderScreen();

    await takeOpens('s1');
    await takeRecords();
    expect(recordButton()).toBeDisabled();
    await takeStops('s1');

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
    expect(mockBeginRecord).not.toHaveBeenCalled();
  });

  it('counts a take started from home when this screen opens during it', async () => {
    mockRecordingStore.setState({ activePromptKey: 's1', takeInFlight: true, recording: true });

    await renderScreen();

    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(recordButton()).toBeDisabled();
    await takeStops('s1');
    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('does not count a take for another prompt, or for none', async () => {
    await renderScreen();

    for (const other of ['s2', null]) {
      await takeOpens(other);
      await takeRecords();
      expect(recordButton()).toBeDisabled();
      await takeStops(null);
    }
    // The worker then replaces the open set, s1 included.
    await promptsReplaced();

    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(recordButton()).toBeEnabled();
  });

  it.each([
    ['the voice model is still preparing', 'model', { hint: 'Voice model is preparing' }],
    ['the trial paywall opens', 'paywall', {}],
  ])('keeps Record when a tap never starts a take: %s', async (_why, reason, status) => {
    // Each gate refuses before dispatch, so the provider names no prompt and nothing records.
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockRecordingStore.setState(status);
      return refuseStart(reason, opts);
    });
    await renderScreen();

    await fireEvent.press(recordButton());
    await promptsReplaced();

    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(recordButton()).toBeEnabled();
  });

  it.each([
    ['fails', { error: 'Failed to start recording' }],
    // Cancelling while the mic opens reports nothing: only `recording` tells it from a take.
    ['is cancelled while the mic opens', {}],
  ])('keeps Record when the native start %s', async (_how, status: { error?: string }) => {
    await renderScreen();
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    // The mic is opening: Record waits, as everywhere else.
    expect(recordButton()).toBeDisabled();

    // The start settles without ever recording.
    await act(async () => mockRecordingStore.setState({ takeInFlight: false, activePromptKey: null, ...status }));
    await promptsReplaced();

    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    if (status.error) expect(screen.getByText(status.error)).toBeTruthy();
    expect(recordButton()).toBeEnabled();
  });

  /** A take for s1 records and stops, and the save fails: the flow reports it after the stop. */
  async function takeFailsToSave() {
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();
    await takeStops('s1', { error: SAVE_FAILED });
    expect(screen.getByText(SAVE_FAILED)).toBeTruthy();
    expect(screen.queryByText(ANSWERED)).toBeNull();
  }
  /** Record dispatches a retry for s1. Starting it clears the failed save's error in the same
   *  render (useRecordingFlow's handleMic), before anything has recorded. */
  const retryDispatches = () =>
    mockBeginRecord.mockImplementation(() => {
      mockRecordingStore.setState((s) => ({
        takeInFlight: true, activePromptKey: 's1', recording: false, error: null, takeOutcomes: forgetOutcome(s.takeOutcomes, 's1'),
      }));
      return true;
    });

  it('claims no answer at a retry’s tap after a failed save, and keeps Record when the retry never records', async () => {
    await renderScreen();
    await takeFailsToSave();
    retryDispatches();

    await fireEvent.press(recordButton());

    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(recordButton()).toBeDisabled();

    // The user stops the sheet while the mic opens. That cancel reports nothing.
    await act(async () => mockRecordingStore.setState({ takeInFlight: false, activePromptKey: null }));

    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(recordButton()).toBeEnabled();
  });

  // The provider starts every attempt from no status, so a refused retry clears the failed save's
  // error too. The take was still never saved, and the tap never started one.
  it.each(['paywall'])(
    'claims no answer, and keeps Record, when the %s refuses a retry after a failed save',
    async (reason) => {
      await renderScreen();
      await takeFailsToSave();
      mockBeginRecord.mockImplementation((_id, opts) => {
        mockRecordingStore.setState({ error: null, hint: null });
        return refuseStart(reason, opts);
      });

      await fireEvent.press(recordButton());
      await promptsReplaced();

      expect(screen.queryByText(ANSWERED)).toBeNull();
      expect(screen.queryByText(SAVE_FAILED)).toBeNull();
      expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
      expect(recordButton()).toBeEnabled();
    },
  );

  it('says the prompt was answered once a retry after a failed save records and stops', async () => {
    await renderScreen();
    await takeFailsToSave();
    retryDispatches();

    await fireEvent.press(recordButton());
    await takeRecords();
    await takeStops('s1');

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('says the first-session lead about the entry was answered once its take stops', async () => {
    mountStore({ entries: [{ id: 'e1', title: 'The long meeting', transcript: 'It ran long.', status: 'enriched' }] });
    pinDay(() => true);
    mockRoute.key = 'entry:e1';
    await renderScreen();
    expect(screen.getByText('What more is there to “The long meeting”?')).toBeTruthy();

    await fireEvent.press(recordButton());
    await takeOpens('entry:e1');
    await takeRecords();
    await takeStops(null);

    // Home drops the lead once the take's entry lands, so this is its only answer.
    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  // GOO-910: a take on the day's part or person card retires that subject for the rest of the
  // day, so home drops the card and this screen reads answered.
  it("says the day's card about a part was answered once its take stops", async () => {
    mountStore({ parts: [CRITIC] });
    const day = pinDay((d) => homeOption(d, 'part:p1', { parts: [CRITIC] }) !== null);
    mockRoute.key = 'part:p1';
    await renderScreen();
    expect(screen.getByRole('header').props.children).toBe(homeOption(day, 'part:p1', { parts: [CRITIC] })!.text);

    await fireEvent.press(recordButton());
    await takeOpens('part:p1');
    await takeRecords();
    await takeStops(null);

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('keeps the subjectless daily prompt open after its take, as home keeps its card', async () => {
    mountStore();
    mockRoute.key = 'daily';
    pinDay(() => true);
    await renderScreen();
    const dailyText = screen.getByRole('header').props.children as string;

    await fireEvent.press(recordButton());
    await takeOpens('daily');
    await takeRecords();
    await takeStops(null);

    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByRole('header').props.children).toBe(dailyText);
    expect(recordButton()).toBeEnabled();
  });
});

// GOO-731: "answered" rests on THIS key's last take's save outcome, not on the flow's app-wide
// error, which any later attempt clears and a superseded or auto-stopped take never shows.
describe('PromptDetail, the saved outcome of this prompt\'s own take', () => {
  let announce: jest.SpyInstance;
  beforeEach(() => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  });
  afterEach(() => { announce.mockRestore(); });

  async function answerS1(settled = true) {
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();
    await takeStops('s1', {}, { settled });
  }

  it.each([['another prompt', 's2'], ['no prompt', null]])(
    'keeps the question and Record after a failed save, when a take for %s then records and stops cleanly',
    async (_label, otherKey) => {
      await renderScreen();
      await fireEvent.press(recordButton());
      await takeOpens('s1');
      await takeRecords();
      await takeStops('s1', { error: SAVE_FAILED });
      // Another screen's take: its start clears the flow's error, and its stop saves.
      await takeOpens(otherKey);
      await takeRecords();
      await takeStops(null);

      expect(screen.queryByText(ANSWERED)).toBeNull();
      expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
      expect(recordButton()).toBeEnabled();
    },
  );

  it('reads answered once a retry for this prompt records and stops', async () => {
    await renderScreen();
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();
    await takeStops('s1', { error: SAVE_FAILED });
    await answerS1();
    expect(screen.getByText(ANSWERED)).toBeTruthy();
  });

  it('stays answered when an unrelated error lands afterwards (a model refusal, a consent write, another start)', async () => {
    await renderScreen();
    await answerS1();
    await act(async () => mockRecordingStore.setState({ error: 'The voice model isn’t ready yet.' }));
    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('announces the answer when its save is confirmed, not at the stop, and once', async () => {
    await renderScreen();
    await answerS1(false);
    expect(announce).not.toHaveBeenCalledWith(ANSWERED);
    await takeSettles('s1', true);
    expect(announce).toHaveBeenCalledWith(ANSWERED);
    await promptsReplaced([UNNAMED_PART_PROMPT]);
    // A later take for another prompt hides the answer while it is in flight, and must not
    // announce it again when it ends.
    await takeOpens('s2');
    await takeRecords();
    await takeStops(null);
    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(announce.mock.calls.filter(([message]) => message === ANSWERED)).toHaveLength(1);
  });

  it('never announces an answer for a take whose save fails, and takes the question back', async () => {
    await renderScreen();
    await answerS1(false);
    await takeSettles('s1', false, { error: SAVE_FAILED });
    expect(announce).not.toHaveBeenCalledWith(ANSWERED);
    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByText(SAVE_FAILED)).toBeTruthy();
    expect(recordButton()).toBeEnabled();
  });
});
