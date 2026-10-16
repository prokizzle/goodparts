import React from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import PromptDetail from '../../../../app/prompt/[key]';
import type { OnboardingProfile } from '../../../services/onboardingProfile';
import { pinDay } from '../../../../test-support/localDayFixture';
import { mockBeginRecord, mockMic, mockRecordingStore, mockRoute, refuseStart } from './promptDetailMocks';
import {
  ANSWERED,
  CLOSED,
  CRITIC,
  NONE_LINE,
  PLANNER,
  QUOTES_HEAD,
  UNNAMED_PART_PROMPT,
  appearance,
  beforeEachPromptDetail,
  homeOption,
  mockGetProfile,
  mountStore,
  promptsReplaced,
  quoteBackPrompt,
  recordButton,
  recordOpts,
  renderScreen,
  renderUnsettled,
  serverPrompt,
  store,
  takeOpens,
  takeRecords,
  takeStops,
  textsInOrder,
} from './promptDetailHarness';

// A take's full lifecycle on this screen is in PromptDetailTake.test.tsx, and what a screen
// reader hears about a start is in PromptDetailAnnouncements.test.tsx.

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

describe('PromptDetail, context matched to the prompt', () => {
  it('shows the profile of the part a local prompt names, with a link to it', async () => {
    const parts = [PLANNER];
    const loadPartAppearances = jest.fn().mockResolvedValue([appearance('I need a plan for this.', '2026-08-30')]);
    mountStore({ parts, loadPartAppearances });
    const day = pinDay((d) => homeOption(d, 'part:p9', { parts }) !== null);
    mockRoute.key = 'part:p9';

    await renderScreen();

    expect(screen.getByText(homeOption(day, 'part:p9', { parts })!.text)).toBeTruthy();
    expect(screen.getByText('The Planner · came up 4 times')).toBeTruthy();
    expect(screen.getByText('The Planner')).toBeTruthy();
    expect(screen.getByText('Manager')).toBeTruthy();
    expect(screen.getByText('Keeps a list for everything.')).toBeTruthy();
    expect(await screen.findByText('“I need a plan for this.”')).toBeTruthy();
    expect(loadPartAppearances).toHaveBeenCalledWith('p9', 20);

    await fireEvent.press(screen.getByRole('link', { name: 'See this part' }));
    expect(mockRoute.push).toHaveBeenCalledWith({ pathname: '/part/[id]', params: { id: 'p9' } });
  });

  it('shows only the user’s quotes for a server prompt that does not name its part', async () => {
    const loadPartAppearances = jest.fn().mockResolvedValue([
      appearance('I should have caught that.', '2026-08-01'),
      appearance('Nothing is ever enough.', '2026-09-01'),
    ]);
    mountStore({ parts: [{ ...CRITIC, summary: 'Keeps score of every slip.' }], serverPrompts: [UNNAMED_PART_PROMPT], loadPartAppearances });
    mockRoute.key = 's1';

    await renderScreen();

    expect(screen.getByText(QUOTES_HEAD)).toBeTruthy();
    expect(await screen.findByText('“Nothing is ever enough.”')).toBeTruthy();
    expect(screen.getByText('“I should have caught that.”')).toBeTruthy();
    expect(screen.getByText('From your recent entries')).toBeTruthy();
    for (const hidden of ['The Critic', 'Pushes so you are never caught out.', 'Keeps score of every slip.', 'Manager']) {
      expect(screen.queryByText(hidden, { exact: false })).toBeNull();
    }
    expect(screen.queryByRole('link')).toBeNull();
  });

  // GOO-988: the provenance line under the headline says where a quote-back prompt comes from,
  // once; the quote below it carries one action, "Open entry", and no heading of its own.
  it('labels a quote-back prompt once and opens the entry its quote came from', async () => {
    const quotePrompt = quoteBackPrompt('q1', 'What feels different about this now?', ['part', 'p1'], 'The meeting kept me up.', 'e7');
    mountStore({ parts: [CRITIC], serverPrompts: [quotePrompt] });
    mockRoute.key = 'q1';

    await renderScreen();

    expect(screen.getByText('“The meeting kept me up.”')).toBeTruthy();
    expect(screen.getAllByText('From an earlier entry')).toHaveLength(1);
    expect(screen.queryByText('From your recent entries')).toBeNull();
    expect(screen.queryByText('Open source entry')).toBeNull();
    const link = screen.getByRole('link', { name: 'Open entry, where this quote came from' });
    expect(within(link).getByText('Open entry')).toBeTruthy();
    await fireEvent.press(link);
    expect(mockRoute.push).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'e7' } });
  });

  it('names the person a quote-back prompt names, with the same one link', async () => {
    const quotePrompt = quoteBackPrompt('q2', 'What is alive with Rowan this week?', ['person', 'm1'], 'Rowan called again.', 'e8');
    mountStore({ mentions: [{ id: 'm1', name: 'Rowan', type: 'person', frequency: 2 }], serverPrompts: [quotePrompt] });
    mockRoute.key = 'q2';

    await renderScreen();

    expect(screen.getByText('About Rowan')).toBeTruthy();
    expect(screen.queryByText('From an earlier entry')).toBeNull();
    expect(screen.queryByText('From your recent entries')).toBeNull();
    expect(screen.getAllByText('Open entry')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('link', { name: 'Open entry, where this quote came from' }));
    expect(mockRoute.push).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'e8' } });
  });

  it('offers Retry when the quotes fail to load, rather than showing none', async () => {
    const loadPartAppearances = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([appearance('Nothing is ever enough.', '2026-09-01')]);
    mountStore({ parts: [CRITIC], serverPrompts: [UNNAMED_PART_PROMPT], loadPartAppearances });
    mockRoute.key = 's1';

    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('“Nothing is ever enough.”')).toBeTruthy();
    expect(loadPartAppearances).toHaveBeenCalledTimes(2);
  });

  it('shows the entry a first-session prompt is about', async () => {
    const transcript = `${'I kept replaying the meeting. '.repeat(10)}And then I went for a walk.`;
    mountStore({ entries: [{ id: 'e1', title: 'The long meeting', transcript, status: 'enriched' }] });
    pinDay(() => true);
    mockRoute.key = 'entry:e1';

    await renderScreen();

    expect(screen.getByText('What more is there to “The long meeting”?')).toBeTruthy();
    expect(screen.getByText('From your first entry')).toBeTruthy();
    expect(screen.getByText(QUOTES_HEAD)).toBeTruthy();
    expect(screen.getByText('The long meeting')).toBeTruthy();
    expect(screen.getByText(`${transcript.slice(0, 200)}…`)).toBeTruthy();
  });

  it('shows the profile of a person a server prompt names, and where they came up as notes, not quotes', async () => {
    const loadMentionAppearances = jest.fn().mockResolvedValue([
      { entryId: 'e1', context: 'Sara called about the trip.', createdAt: '2026-09-01' },
    ]);
    mountStore({
      mentions: [{ id: 'm1', name: 'Sara', type: 'person', relationship: 'sister', summary: 'Your older sister, often a sounding board.' }],
      serverPrompts: [serverPrompt('s2', 'What do you want Sara to understand?', 'person', 'm1')],
      loadMentionAppearances,
    });
    mockRoute.key = 's2';

    await renderScreen();

    expect(screen.getByText('About Sara')).toBeTruthy();
    expect(screen.getByText('Sister')).toBeTruthy();
    expect(screen.getByText('Your older sister, often a sounding board.')).toBeTruthy();
    // entry_persons.context is the model's description of how the person came up, so it is
    // shown as written, under its own heading, never as the user's quoted words.
    expect(await screen.findByText('Sara called about the trip.')).toBeTruthy();
    expect(screen.getByText('Where they came up')).toBeTruthy();
    expect(screen.queryByText('“Sara called about the trip.”')).toBeNull();
    expect(screen.queryByText(QUOTES_HEAD)).toBeNull();
    expect(loadMentionAppearances).toHaveBeenCalledWith('m1', 20);

    await fireEvent.press(screen.getByRole('link', { name: 'See this mention' }));
    expect(mockRoute.push).toHaveBeenCalledWith({ pathname: '/mention/[id]', params: { id: 'm1' } });
  });

  it('shows nothing about a person a server prompt does not name, not even where they came up', async () => {
    const loadMentionAppearances = jest.fn().mockResolvedValue([
      { entryId: 'e1', context: 'Sarah criticised the presentation in front of the team.', createdAt: '2026-09-01' },
    ]);
    mountStore({
      mentions: [{ id: 'm1', name: 'Sarah', type: 'person', relationship: 'boss', summary: 'Your manager, quick to criticise.' }],
      serverPrompts: [serverPrompt('s2', 'What do you wish your boss understood?', 'person', 'm1')],
      loadMentionAppearances,
    });
    mockRoute.key = 's2';

    await renderScreen();

    expect(screen.getByText('What do you wish your boss understood?')).toBeTruthy();
    expect(screen.getByText('From your recent entries')).toBeTruthy();
    expect(screen.getByText(NONE_LINE)).toBeTruthy();
    for (const hidden of ['Sarah', 'Your manager, quick to criticise.', QUOTES_HEAD, 'Where they came up']) {
      expect(screen.queryByText(hidden, { exact: false })).toBeNull();
    }
    // The relationship label, as a whole line (the question itself says "boss").
    expect(screen.queryByText('Boss')).toBeNull();
    expect(loadMentionAppearances).not.toHaveBeenCalled();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('falls back to the encouragement line when an unnamed part has nothing quotable', async () => {
    const loadPartAppearances = jest.fn().mockResolvedValue([appearance('  ', '2026-09-01')]);
    mountStore({ parts: [CRITIC], serverPrompts: [UNNAMED_PART_PROMPT], loadPartAppearances });
    mockRoute.key = 's1';

    await renderScreen();

    expect(await screen.findByText(NONE_LINE)).toBeTruthy();
    expect(screen.queryByText(QUOTES_HEAD)).toBeNull();
    expect(loadPartAppearances).toHaveBeenCalledWith('p1', 20);
  });

  it('falls back to the encouragement line when the first entry is gone', async () => {
    mountStore({ entries: [{ id: 'e1', title: 'The long meeting', transcript: 'It ran long.', status: 'enriched' }] });
    pinDay(() => true);
    mockRoute.key = 'entry:e1';
    await renderScreen();
    expect(screen.getByText('The long meeting')).toBeTruthy();

    await act(async () => store.setState({ entries: [] }));

    // The question stays, frozen at its first resolve, and nothing stands in for the entry.
    expect(screen.getByText('What more is there to “The long meeting”?')).toBeTruthy();
    expect(screen.getByText(NONE_LINE)).toBeTruthy();
    expect(screen.queryByText(QUOTES_HEAD)).toBeNull();
  });

  it('shows one line of encouragement and no context for a prompt with no subject', async () => {
    pinDay(() => true);

    await renderScreen();

    expect(screen.getByText(NONE_LINE)).toBeTruthy();
    expect(screen.queryByText(QUOTES_HEAD)).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(store.getState().loadPartAppearances).not.toHaveBeenCalled();
    expect(store.getState().loadMentionAppearances).not.toHaveBeenCalled();
  });

  it('renders the headline before the provenance line', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';

    await renderScreen();

    const texts = textsInOrder();
    expect(texts.indexOf(UNNAMED_PART_PROMPT.text)).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf(UNNAMED_PART_PROMPT.text)).toBeLessThan(texts.indexOf('From your recent entries'));
  });

  it('says an unknown prompt is not open, without claiming an answer, with a way back and nothing to record', async () => {
    mockRoute.key = 'retired-prompt';

    await renderScreen();

    expect(screen.getByText(CLOSED)).toBeTruthy();
    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockRoute.back).toHaveBeenCalledTimes(1);
  });

  // GOO-1113: onboarding's "Start with this question" replaces onboarding with this screen, so
  // nothing sits under it, and router.back() did nothing.
  it('goes to the journal on Back when nothing is under the screen', async () => {
    mockRoute.canGoBack = false;

    await renderScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(mockRoute.back).not.toHaveBeenCalled();
    expect(mockRoute.replace).toHaveBeenCalledWith('/journal');
  });
});

describe('PromptDetail, recording', () => {
  it('keeps a stopped take’s hint on screen with the answered state', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
    await renderScreen();
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();

    // An auto-stop queues the take like a manual stop and says why it ended.
    await takeStops('s1', { hint: 'Recording stopped at the time limit.' });

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.getByText('Recording stopped at the time limit.')).toBeTruthy();
  });

  it('shows a failed transcription under Record, and does not say the prompt was answered', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
    await renderScreen();
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();

    // finalizeRecording reports the stop, then the failed save of the take. The provider has
    // retired the prompt by then, but nothing answered it.
    await takeStops('s1', { error: 'Transcription failed' });

    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    const texts = textsInOrder();
    expect(texts.indexOf('Transcription failed')).toBe(texts.indexOf('Record') + 1);
    // Record is the way back: it answers the same question again.
    expect(recordButton()).toBeEnabled();
    mockBeginRecord.mockClear();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }, 's1'));
  });

  it('records against the option’s id, text, subject and card key', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
    await renderScreen();

    await fireEvent.press(recordButton());

    expect(mockBeginRecord).toHaveBeenCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }, 's1'));
  });

  it('shows a blocked start once, directly under Record', async () => {
    const hint = 'Voice model is preparing';
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockRecordingStore.setState({ hint });
      return refuseStart('model', opts);
    });
    pinDay(() => true);
    await renderScreen();
    expect(screen.queryByText(hint)).toBeNull();

    await fireEvent.press(recordButton());

    expect(screen.getAllByText(hint)).toHaveLength(1);
    const texts = textsInOrder();
    expect(texts.indexOf(hint)).toBe(texts.indexOf('Record') + 1);
  });

  it('cannot stop a live take: Record is disabled during one', async () => {
    mockRecordingStore.setState({ recording: true, takeInFlight: true });
    pinDay(() => true);
    await renderScreen();

    expect(recordButton()).toBeDisabled();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).not.toHaveBeenCalled();
    expect(mockMic.accessProps).toBeNull();
  });

  it('asks for the mic above Record, keeps Record disabled, and shows no status without access', async () => {
    mockMic.granted = false;
    mockRecordingStore.setState({ hint: 'Voice model is preparing' });
    pinDay(() => true);
    await renderScreen();

    expect(mockMic.accessProps).toEqual({ onGranted: mockMic.refresh });
    expect(recordButton()).toBeDisabled();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).not.toHaveBeenCalled();
    expect(screen.queryByText('Voice model is preparing')).toBeNull();
  });
});

// Within one visit to a key (a run of renders with the same key), the screen shows the first
// option the key resolved to once the seed read settled, local or server. It says a prompt has
// been answered only after a take for it really recorded and stopped (see "a take for this
// prompt" in PromptDetailTake.test.tsx).
describe('PromptDetail, account changes', () => {
  it('closes, without resolving again, when the account changes under the screen', async () => {
    pinDay(() => true);
    await renderScreen();
    const dailyText = screen.getByRole('header').props.children as string;
    expect(recordButton()).toBeEnabled();

    // Another account signs in while this screen stays mounted. Its own options resolve
    // `daily` too, but that account tapped no card.
    await act(async () => store.setState({ uid: 'u2' }));
    await act(async () => {});

    expect(screen.getByText(CLOSED)).toBeTruthy();
    expect(screen.queryByText(dailyText)).toBeNull();
    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('stays open when the store gets its first account, which is not a switch', async () => {
    mountStore({ uid: null });
    pinDay(() => true);
    await renderScreen();
    const dailyText = screen.getByRole('header').props.children as string;

    await act(async () => store.setState({ uid: 'u1' }));
    await act(async () => {});

    expect(screen.getByText(dailyText)).toBeTruthy();
    expect(screen.queryByText(CLOSED)).toBeNull();
    expect(recordButton()).toBeEnabled();
  });

  it('reloads the quotes when rows may have moved into the account', async () => {
    const loadPartAppearances = jest
      .fn()
      .mockResolvedValueOnce([appearance('I should have caught that.', '2026-08-01')])
      .mockResolvedValueOnce([appearance('Nothing is ever enough.', '2026-09-01'), appearance('I should have caught that.', '2026-08-01')]);
    mountStore({ parts: [CRITIC], serverPrompts: [UNNAMED_PART_PROMPT], loadPartAppearances });
    mockRoute.key = 's1';
    await renderScreen();
    expect(await screen.findByText('“I should have caught that.”')).toBeTruthy();

    // A merge claim lands under the same uid (GOO-523).
    await act(async () => store.setState({ accountDataGeneration: 1 }));

    expect(await screen.findByText('“Nothing is ever enough.”')).toBeTruthy();
    expect(loadPartAppearances).toHaveBeenCalledTimes(2);
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
  });
});

describe('PromptDetail, resolving the key', () => {
  it('waits for onboarding data before recording a cold widget launch', async () => {
    const seed: OnboardingProfile = { firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 'u1' };
    const day = pinDay((d) => homeOption(d, 'daily', { seed })?.text !== homeOption(d, 'daily')?.text);
    const seedText = homeOption(day, 'daily', { seed })!.text;
    let resolveSeed: (p: OnboardingProfile) => void = () => {};
    mockGetProfile.mockReturnValue(new Promise<OnboardingProfile>((resolve) => { resolveSeed = resolve; }));
    mockRoute.record = '1';

    await renderUnsettled();
    expect(mockBeginRecord).not.toHaveBeenCalled();

    await act(async () => resolveSeed(seed));

    expect(screen.getByRole('header').props.children).toBe(seedText);
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(seedText, null, 'daily'));
    expect(mockRoute.setParams).toHaveBeenCalledWith({ record: undefined });
  });

  // PR #1061 (Copilot): the medium widget's question opens the prompt without recording. Cold,
  // it resolved before the onboarding read and pinned the general pick, not the widget's question.
  it('waits for onboarding data before resolving a cold widget read, and never records', async () => {
    const seed: OnboardingProfile = { firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 'u1' };
    const day = pinDay((d) => homeOption(d, 'daily', { seed })?.text !== homeOption(d, 'daily')?.text);
    const seedText = homeOption(day, 'daily', { seed })!.text;
    const generalText = homeOption(day, 'daily')!.text;
    let resolveSeed: (p: OnboardingProfile) => void = () => {};
    mockGetProfile.mockReturnValue(new Promise<OnboardingProfile>((resolve) => { resolveSeed = resolve; }));
    mockRoute.from = 'widget';

    await renderUnsettled();
    await act(async () => resolveSeed(seed));

    expect(screen.getByRole('header').props.children).toBe(seedText);
    expect(screen.queryByText(generalText)).toBeNull();
    expect(mockBeginRecord).not.toHaveBeenCalled();
    expect(mockRoute.setParams).not.toHaveBeenCalledWith({ record: undefined });
  });

  it('(a) resolves a local key before the onboarding seed arrives, to the pick home shows, and keeps it', async () => {
    const seed: OnboardingProfile = { firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 'u1' };
    const day = pinDay((d) => homeOption(d, 'daily', { seed })?.text !== homeOption(d, 'daily')?.text);
    const seedText = homeOption(day, 'daily', { seed })!.text;
    const generalText = homeOption(day, 'daily')!.text;
    expect(seedText).not.toBe(generalText);
    let resolveSeed: (p: OnboardingProfile) => void = () => {};
    mockGetProfile.mockReturnValue(new Promise<OnboardingProfile>((r) => { resolveSeed = r; }));

    await renderUnsettled();

    // Home lists the general pick until the seed read settles, from the same instance, so the
    // card tapped is the question shown, with no loading state in between.
    expect(screen.getByRole('header').props.children).toBe(generalText);
    expect(screen.queryByLabelText('Loading')).toBeNull();

    await act(async () => resolveSeed(seed));

    expect(screen.getByRole('header').props.children).toBe(generalText);
    expect(screen.queryByText(seedText)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(generalText, null, 'daily'));
  });

  it('(a) opens a server prompt at once, before the onboarding read settles', async () => {
    mockGetProfile.mockReturnValue(new Promise<OnboardingProfile>(() => {}));
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';

    await renderUnsettled();

    expect(screen.getByRole('header').props.children).toBe(UNNAMED_PART_PROMPT.text);
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(recordButton()).toBeEnabled();
  });

  it('(b) keeps a local part option when the pool changes under it', async () => {
    // The Planner merges into the Critic and leaves the pool. The pick no longer depends on the
    // pool's order, so a part leaving is what moves it off the Planner (GOO-910).
    const before = [CRITIC, PLANNER];
    const after = [CRITIC];
    const day = pinDay((d) => homeOption(d, 'part:p9', { parts: before }) !== null);
    const p9Text = homeOption(day, 'part:p9', { parts: before })!.text;
    mountStore({ parts: before });
    mockRoute.key = 'part:p9';
    await renderScreen();
    expect(screen.getByText(p9Text)).toBeTruthy();

    expect(homeOption(day, 'part:p9', { parts: after })).toBeNull();
    await act(async () => store.setState({ parts: after }));

    expect(screen.getByText(p9Text)).toBeTruthy();
    expect(screen.queryByText(ANSWERED)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(p9Text, { kind: 'part', id: 'p9' }, 'part:p9'));
  });

  it('(b) keeps the daily option when the pool change moves the pick onto a part', async () => {
    const before = [CRITIC];
    const after = [CRITIC, PLANNER];
    const day = pinDay((d) => homeOption(d, 'daily', { parts: before }) !== null && homeOption(d, 'daily', { parts: after }) === null);
    const dailyText = homeOption(day, 'daily', { parts: before })!.text;
    mountStore({ parts: before });
    await renderScreen();
    expect(screen.getByText(dailyText)).toBeTruthy();

    expect(homeOption(day, 'daily', { parts: after })).toBeNull();
    await act(async () => store.setState({ parts: after }));

    expect(screen.getByText(dailyText)).toBeTruthy();
    expect(screen.queryByText(ANSWERED)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(dailyText, null, 'daily'));
  });

  it('(c) says a server prompt was answered once it retires after a take started here', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
    await renderScreen();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();

    await takeStops('s1');

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByText(CLOSED)).toBeNull();
    expect(screen.queryByText(UNNAMED_PART_PROMPT.text)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('(c) stays answered when a prompts reload brings the prompt back before its take is submitted', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
    await renderScreen();
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();
    await takeStops('s1');
    expect(screen.getByText(ANSWERED)).toBeTruthy();

    // The retirement is only a local filter. The server keeps s1 open until the take's submit
    // runs, so a realtime reload, a resubscribe or a loadAll in that window brings it back.
    await promptsReplaced([UNNAMED_PART_PROMPT]);

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByText(UNNAMED_PART_PROMPT.text)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('(c) stays answered, with no Record, when the take fails in the background after its stop', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC], pendingTranscriptions: [] });
    mockRoute.key = 's1';
    await renderScreen();
    await fireEvent.press(recordButton());
    await takeOpens('s1');
    await takeRecords();
    await takeStops('s1');

    // The worker's onFailed fails the take's pending card and sets no flow error. The take is kept
    // with s1's id for Retry in home's peek, and the server keeps s1 open, so a reload returns it.
    await act(async () =>
      store.setState({
        pendingTranscriptions: [{ jobId: 'j1', durationSec: 12, promptId: 's1', createdAt: 1, status: 'failed', error: 'Transcription failed' }],
      }),
    );
    await promptsReplaced([UNNAMED_PART_PROMPT]);

    // A failed transcription is a retry, not a re-record: Record here would be a second answer.
    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByText(UNNAMED_PART_PROMPT.text)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('(c2) keeps a server prompt the worker replaced, with Record, when no take started here', async () => {
    const replacement = serverPrompt('s7', 'What does that watchful voice need from you now?', 'part', 'p1');
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockRoute.key = 's1';
    await renderScreen();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();

    // suggest-prompts deletes the open set and inserts new ids after every enriched entry.
    await act(async () => store.setState({ serverPrompts: [replacement] }));

    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.queryByText(CLOSED)).toBeNull();
    expect(recordButton()).toBeEnabled();
    // Safe against a replaced id: the RPCs mark a prompt answered only while it is open, and the
    // subject still attaches.
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }, 's1'));
  });

  it('(d) drops the frozen option when the same screen is given another key', async () => {
    const serverPrompts = [UNNAMED_PART_PROMPT];
    const parts = [CRITIC, PLANNER];
    const renamed = [CRITIC, { ...PLANNER, name: 'The Organiser' }];
    const day = pinDay((d) => homeOption(d, 'part:p9', { parts, serverPrompts }) !== null);
    const firstText = homeOption(day, 'part:p9', { parts, serverPrompts })!.text;
    mountStore({ parts, serverPrompts });
    mockRoute.key = 'part:p9';
    await renderScreen();
    expect(screen.getByText(firstText)).toBeTruthy();

    // A key nothing resolves: the frozen option must go, not wait for a key that replaces it.
    mockRoute.key = 'gone';
    await screen.rerender(<PromptDetail />);

    expect(screen.getByText(CLOSED)).toBeTruthy();
    expect(screen.queryByText(firstText)).toBeNull();

    const renamedText = homeOption(day, 'part:p9', { parts: renamed, serverPrompts })?.text;
    expect(renamedText).toBeDefined();
    expect(renamedText).not.toBe(firstText);
    await act(async () => store.setState({ parts: renamed }));
    mockRoute.key = 'part:p9';
    await screen.rerender(<PromptDetail />);

    expect(screen.getByText(renamedText!)).toBeTruthy();
    expect(screen.queryByText(firstText)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenLastCalledWith(null, recordOpts(renamedText!, { kind: 'part', id: 'p9' }, 'part:p9'));

    mockRoute.key = 's1';
    await screen.rerender(<PromptDetail />);

    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(screen.queryByText(renamedText!)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenLastCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }, 's1'));
  });
});
