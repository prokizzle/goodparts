import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import PromptDetail from '../../../../app/prompt/[key]';
import { useJournalStore } from '../../../store/journalStore';
import { getOnboardingProfile, type OnboardingProfile } from '../../../services/onboardingProfile';
import { pinDay } from '../../../hooks/__tests__/localDayFixture';
import { HomePromptOptionsProvider } from '../HomePromptOptionsProvider';
import { findPromptOption, selectHomePromptOptions } from '../homePromptOptions';
import { generatePrompts, type PromptOption, type PromptPart, type PromptSeed } from '../promptGenerator';

const mockPush = jest.fn();
const mockBack = jest.fn();
// Mutable, so a test can hand the same screen instance a new key, as a parameter update in
// place does.
let mockKey = 'daily';
type BeginRecordOpts = {
  onStart?: () => void;
  onRefused?: (reason: string) => void;
  promptText?: string;
  subject?: unknown;
  promptKey?: string;
};
// A dispatched start. Like the provider, it runs opts.onStart, which is how the screen learns
// that its tap dispatched. The take's own state (the key it answers, `recording`) is the
// provider's, and each test plays it on mockRecordingStore.
const dispatchStart = (_id: string | null, opts?: BeginRecordOpts) => {
  opts?.onStart?.();
  return true;
};
/** A start a gate refuses. Like the provider, it says which gate through opts.onRefused. */
const refuseStart = (reason: string, opts?: BeginRecordOpts) => {
  opts?.onRefused?.(reason);
  return false;
};
const mockBeginRecord = jest.fn(dispatchStart);
const mockRefreshPermission = jest.fn();
let mockMicGranted: boolean | null = true;
// Props of the last MicrophoneAccess render, or null when it has not rendered since the reset.
const mockMicAccessProps: { current: Record<string, unknown> | null } = { current: null };
const IDLE_RECORDING = {
  recording: false,
  takeInFlight: false,
  activePromptKey: null as string | null,
  error: null as string | null,
  hint: null as string | null,
  takeOutcomes: {} as Record<string, 'saved' | 'failed'>,
};
// useRecording() reads this store, so a hint the flow raises re-renders the screen as the
// provider's context does.
const mockRecordingStore = create(() => ({ ...IDLE_RECORDING }));

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ key: mockKey }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
// A real zustand store in the journal store's place, so a state change inside act re-renders
// the screen the way the app's store does. The real module pulls in supabase-js and Firebase.
jest.mock('../../../store/journalStore', () => {
  const { create: createStore } = jest.requireActual('zustand');
  return { useJournalStore: createStore(() => ({})) };
});
jest.mock('../../../services/onboardingProfile', () => ({
  getOnboardingProfile: jest.fn(),
  subscribeOnboardingProfile: () => () => {},
}));
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ ...mockRecordingStore(), beginRecord: mockBeginRecord }),
}));
// The opt-in Listen control (GOO-739) checks for a live take; the real service pulls in native storage.
jest.mock('../../../services/recording', () => ({ isRecordingActive: () => false }));
jest.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({ allGranted: mockMicGranted, refresh: mockRefreshPermission }),
}));
// The real component asks the OS; the stub only records what the screen handed it.
jest.mock('../../permissions/MicrophoneAccess', () => ({
  MicrophoneAccess: (props: Record<string, unknown>) => {
    mockMicAccessProps.current = props;
    return null;
  },
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const mockGetProfile = getOnboardingProfile as jest.Mock;

type ServerPromptFixture = { id: string; type: string; text: string; targetKind: string | null; targetId: string | null };
const serverPrompt = (id: string, text: string, targetKind: string | null = null, targetId: string | null = null): ServerPromptFixture => ({
  id,
  type: 'gap_fill',
  text,
  targetKind,
  targetId,
});
const appearance = (quote: string, createdAt: string) => ({ entryId: `e-${createdAt}`, quote, sentiment: null, stance: null, createdAt });

function mountStore(patch: Record<string, unknown> = {}) {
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
      retireServerPrompt: (id: string) =>
        store.setState((s) => ({ serverPrompts: (s.serverPrompts as ServerPromptFixture[]).filter((p) => p.id !== id) })),
      ...patch,
    },
    true,
  );
}

/** What the home tab resolves `key` to for this store content on `day`. */
function homeOption(
  day: number,
  key: string,
  { parts = [], serverPrompts = [], seed = null }: { parts?: PromptPart[]; serverPrompts?: ServerPromptFixture[]; seed?: PromptSeed | null } = {},
): PromptOption | null {
  return findPromptOption(
    selectHomePromptOptions({ serverPrompts, generated: generatePrompts(parts, [], seed), localDay: day, firstSession: null }),
    key,
  );
}

/** Renders the screen under the app-wide options instance, as app/_layout.tsx mounts it. */
const renderUnsettled = () => render(<PromptDetail />, { wrapper: HomePromptOptionsProvider });

/** Renders the screen and lets the onboarding-seed read settle. */
async function renderScreen() {
  await renderUnsettled();
  await act(async () => {});
}

/** Every rendered text, top to bottom, for asserting what comes before what on the screen. */
const textsInOrder = () => screen.queryAllByText(/\S/).map((node) => String(node.props.children));
const recordButton = () => screen.getByRole('button', { name: 'Record' });
/** What Record hands beginRecord for a prompt: its text, its subject and its card key, and the
 *  hooks that hear how the tap went. */
const recordOpts = (promptText: string, subject: unknown, promptKey: string) => ({
  promptText,
  subject,
  promptKey,
  onStart: expect.any(Function),
  onRefused: expect.any(Function),
});

/** Drops `key` from the provider's outcomes, as a start dispatched for it does. */
const forgetOutcome = (outcomes: Record<string, 'saved' | 'failed'>, key: string | null) =>
  Object.fromEntries(Object.entries(outcomes).filter(([k]) => k !== key));
/** The provider's side of a take: a start dispatched for `key` (null: a take for no card). Like the
 *  provider, the attempt starts from no status and forgets the key's last save outcome. */
const takeOpens = (key: string | null) =>
  act(async () =>
    mockRecordingStore.setState((s) => ({
      activePromptKey: key, takeInFlight: true, error: null, hint: null, takeOutcomes: forgetOutcome(s.takeOutcomes, key),
    })));
/** Native capture comes up. */
const takeRecords = () => act(async () => mockRecordingStore.setState({ recording: true }));
/** A take that really started stops. The provider retires the server prompt it answered in the
 *  same render, and `status` is what the flow reports about the stop (a hint, or an error). Unless
 *  `settled` is false, the take's save outcome lands in the same render: failed when the stop
 *  reports an error, saved otherwise (in the app it lands a render or more later; see takeSettles). */
const takeStops = (
  retiredId: string | null,
  status: { error?: string; hint?: string } = {},
  { settled = true }: { settled?: boolean } = {},
) =>
  act(async () => {
    mockRecordingStore.setState((s) => {
      const key = s.activePromptKey;
      const takeOutcomes = settled && key !== null
        ? { ...s.takeOutcomes, [key]: status.error ? 'failed' as const : 'saved' as const }
        : s.takeOutcomes;
      return { recording: false, takeInFlight: false, activePromptKey: null, ...status, takeOutcomes };
    });
    if (retiredId) (store.getState().retireServerPrompt as (id: string) => void)(retiredId);
  });
/** recording.ts reports a stopped take's save outcome, under the key it was started with. */
const takeSettles = (key: string, saved: boolean, status: { error?: string } = {}) =>
  act(async () =>
    mockRecordingStore.setState((s) => ({ ...status, takeOutcomes: { ...s.takeOutcomes, [key]: saved ? 'saved' : 'failed' } })));
/** suggest-prompts replaces the whole open set after every enriched entry, answered or not. */
const promptsReplaced = (serverPrompts: ServerPromptFixture[] = []) => act(async () => store.setState({ serverPrompts }));

const ANSWERED = 'This prompt has been answered';
const SAVE_FAILED = 'Could not save your recording. Try again.';
const CLOSED = 'This question isn’t open anymore';
const NONE_LINE = "Say whatever comes. There's no wrong answer.";
const QUOTES_HEAD = "What you've said before";
const CRITIC = { id: 'p1', name: 'The Critic', roleCategory: 'manager', description: 'Pushes so you are never caught out.' };
const PLANNER = { id: 'p9', name: 'The Planner', roleCategory: 'manager', description: 'Keeps a list for everything.', frequency: 4 };
const UNNAMED_PART_PROMPT = serverPrompt('s1', 'When that watchful voice speaks up, what does it want?', 'part', 'p1');

beforeEach(() => {
  jest.clearAllMocks();
  jest.restoreAllMocks();
  mockKey = 'daily';
  mockMicGranted = true;
  mockMicAccessProps.current = null;
  mockRecordingStore.setState({ ...IDLE_RECORDING }, true);
  mockBeginRecord.mockImplementation(dispatchStart);
  mockGetProfile.mockReset();
  mockGetProfile.mockResolvedValue(null);
  mountStore();
});

describe('PromptDetail, context matched to the prompt', () => {
  it('shows the profile of the part a local prompt names, with a link to it', async () => {
    const parts = [PLANNER];
    const loadPartAppearances = jest.fn().mockResolvedValue([appearance('I need a plan for this.', '2026-08-30')]);
    mountStore({ parts, loadPartAppearances });
    const day = pinDay((d) => homeOption(d, 'part:p9', { parts }) !== null);
    mockKey = 'part:p9';

    await renderScreen();

    expect(screen.getByText(homeOption(day, 'part:p9', { parts })!.text)).toBeTruthy();
    expect(screen.getByText('The Planner · came up 4 times')).toBeTruthy();
    expect(screen.getByText('The Planner')).toBeTruthy();
    expect(screen.getByText('Manager')).toBeTruthy();
    expect(screen.getByText('Keeps a list for everything.')).toBeTruthy();
    expect(await screen.findByText('“I need a plan for this.”')).toBeTruthy();
    expect(loadPartAppearances).toHaveBeenCalledWith('p9', 20);

    await fireEvent.press(screen.getByRole('link', { name: 'See this part' }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/part/[id]', params: { id: 'p9' } });
  });

  it('shows only the user’s quotes for a server prompt that does not name its part', async () => {
    const loadPartAppearances = jest.fn().mockResolvedValue([
      appearance('I should have caught that.', '2026-08-01'),
      appearance('Nothing is ever enough.', '2026-09-01'),
    ]);
    mountStore({ parts: [{ ...CRITIC, summary: 'Keeps score of every slip.' }], serverPrompts: [UNNAMED_PART_PROMPT], loadPartAppearances });
    mockKey = 's1';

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

  it('offers Retry when the quotes fail to load, rather than showing none', async () => {
    const loadPartAppearances = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([appearance('Nothing is ever enough.', '2026-09-01')]);
    mountStore({ parts: [CRITIC], serverPrompts: [UNNAMED_PART_PROMPT], loadPartAppearances });
    mockKey = 's1';

    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('“Nothing is ever enough.”')).toBeTruthy();
    expect(loadPartAppearances).toHaveBeenCalledTimes(2);
  });

  it('shows the entry a first-session prompt is about', async () => {
    const transcript = `${'I kept replaying the meeting. '.repeat(10)}And then I went for a walk.`;
    mountStore({ entries: [{ id: 'e1', title: 'The long meeting', transcript, status: 'enriched' }] });
    pinDay(() => true);
    mockKey = 'entry:e1';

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
    mockKey = 's2';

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
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/mention/[id]', params: { id: 'm1' } });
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
    mockKey = 's2';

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
    mockKey = 's1';

    await renderScreen();

    expect(await screen.findByText(NONE_LINE)).toBeTruthy();
    expect(screen.queryByText(QUOTES_HEAD)).toBeNull();
    expect(loadPartAppearances).toHaveBeenCalledWith('p1', 20);
  });

  it('falls back to the encouragement line when the first entry is gone', async () => {
    mountStore({ entries: [{ id: 'e1', title: 'The long meeting', transcript: 'It ran long.', status: 'enriched' }] });
    pinDay(() => true);
    mockKey = 'entry:e1';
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
    mockKey = 's1';

    await renderScreen();

    const texts = textsInOrder();
    expect(texts.indexOf(UNNAMED_PART_PROMPT.text)).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf(UNNAMED_PART_PROMPT.text)).toBeLessThan(texts.indexOf('From your recent entries'));
  });

  it('says an unknown prompt is not open, without claiming an answer, with a way back and nothing to record', async () => {
    mockKey = 'retired-prompt';

    await renderScreen();

    expect(screen.getByText(CLOSED)).toBeTruthy();
    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe('PromptDetail, recording', () => {
  it('keeps a stopped take’s hint on screen with the answered state', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockKey = 's1';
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
    mockKey = 's1';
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
    mockKey = 's1';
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

  // GOO-726: drawn under Record is not enough for someone who cannot see it.
  it('announces a blocked start to a screen reader, on every refused tap', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    const hint = 'Voice model is preparing';
    mockBeginRecord.mockImplementation((_id, opts) => {
      mockRecordingStore.setState({ hint });
      return refuseStart('model', opts);
    });
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());
    await fireEvent.press(recordButton());

    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith(hint);
  });

  it('announces the error a dispatched start fails with', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The take is in flight from the tap's render, as the provider dispatches it.
    mockBeginRecord.mockImplementation((id, opts) => {
      mockRecordingStore.setState({ takeInFlight: true, activePromptKey: 'daily' });
      return dispatchStart(id, opts);
    });
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());
    expect(announce).not.toHaveBeenCalled();
    await act(async () =>
      mockRecordingStore.setState({ error: 'Could not start recording', takeInFlight: false, activePromptKey: null }),
    );

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  // The consent sheet holds the take, so the tap is refused with nothing to say yet; its Accept
  // dispatches the take through opts.onStart, and a start that then fails is still spoken.
  it('announces the error a take the consent sheet held fails with, after Accept', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    let held: BeginRecordOpts | undefined;
    mockBeginRecord.mockImplementation((_id, opts) => {
      held = opts;
      return refuseStart('consent', opts);
    });
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());
    // Accept dispatches the held take: in flight from this render, as on a tap.
    await act(async () => {
      mockRecordingStore.setState({ takeInFlight: true, activePromptKey: 'daily' });
      held?.onStart?.();
    });
    expect(announce).not.toHaveBeenCalled();
    await act(async () =>
      mockRecordingStore.setState({ error: 'Could not start recording', takeInFlight: false, activePromptKey: null }),
    );

    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenLastCalledWith('Could not start recording');
  });

  // PR #554 (Copilot): the paywall and the consent sheet raise no status, so what shows under
  // Record in the render after the tap is what an earlier take left. It is not this tap's to
  // speak. (The provider now also clears it as the attempt begins; this mock keeps it, so the
  // screen's own rule is what is tested.)
  it.each([
    ['the paywall', 'paywall', { hint: 'Recording stopped because GoodParts was interrupted. Saving your entry…' }],
    ['the consent sheet', 'consent', { error: SAVE_FAILED }],
  ])('announces nothing when %s refuses the tap, whatever an earlier take left', async (_by, reason, leftover) => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockRecordingStore.setState(leftover);
    mockBeginRecord.mockImplementation((_id, opts) => refuseStart(reason, opts));
    pinDay(() => true);
    await renderScreen();

    await fireEvent.press(recordButton());

    expect(mockBeginRecord).toHaveBeenCalledTimes(1);
    expect(announce).not.toHaveBeenCalled();
  });

  it('cannot stop a live take: Record is disabled during one', async () => {
    mockRecordingStore.setState({ recording: true, takeInFlight: true });
    pinDay(() => true);
    await renderScreen();

    expect(recordButton()).toBeDisabled();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).not.toHaveBeenCalled();
    expect(mockMicAccessProps.current).toBeNull();
  });

  it('asks for the mic above Record, keeps Record disabled, and shows no status without access', async () => {
    mockMicGranted = false;
    mockRecordingStore.setState({ hint: 'Voice model is preparing' });
    pinDay(() => true);
    await renderScreen();

    expect(mockMicAccessProps.current).toEqual({ onGranted: mockRefreshPermission });
    expect(recordButton()).toBeDisabled();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).not.toHaveBeenCalled();
    expect(screen.queryByText('Voice model is preparing')).toBeNull();
  });
});

// Within one visit to a key (a run of renders with the same key), the screen shows the first
// option the key resolved to once the seed read settled, local or server. It says a prompt has
// been answered only after a take for it really recorded and stopped (see "a take for this
// prompt" below).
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
    mockKey = 's1';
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
    mockKey = 's1';

    await renderUnsettled();

    expect(screen.getByRole('header').props.children).toBe(UNNAMED_PART_PROMPT.text);
    expect(screen.queryByLabelText('Loading')).toBeNull();
    expect(recordButton()).toBeEnabled();
  });

  it('(b) keeps a local part option when the pool changes under it', async () => {
    const before = [CRITIC, PLANNER];
    const after = [...before, { id: 'p3', name: 'The Pleaser', roleCategory: 'protector' }];
    const day = pinDay((d) => homeOption(d, 'part:p9', { parts: before }) !== null && homeOption(d, 'part:p9', { parts: after }) === null);
    const p9Text = homeOption(day, 'part:p9', { parts: before })!.text;
    mountStore({ parts: before });
    mockKey = 'part:p9';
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
    mockKey = 's1';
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
    mockKey = 's1';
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
    mockKey = 's1';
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
    mockKey = 's1';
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
    mockKey = 'part:p9';
    await renderScreen();
    expect(screen.getByText(firstText)).toBeTruthy();

    // A key nothing resolves: the frozen option must go, not wait for a key that replaces it.
    mockKey = 'gone';
    await screen.rerender(<PromptDetail />);

    expect(screen.getByText(CLOSED)).toBeTruthy();
    expect(screen.queryByText(firstText)).toBeNull();

    const renamedText = homeOption(day, 'part:p9', { parts: renamed, serverPrompts })?.text;
    expect(renamedText).toBeDefined();
    expect(renamedText).not.toBe(firstText);
    await act(async () => store.setState({ parts: renamed }));
    mockKey = 'part:p9';
    await screen.rerender(<PromptDetail />);

    expect(screen.getByText(renamedText!)).toBeTruthy();
    expect(screen.queryByText(firstText)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenLastCalledWith(null, recordOpts(renamedText!, { kind: 'part', id: 'p9' }, 'part:p9'));

    mockKey = 's1';
    await screen.rerender(<PromptDetail />);

    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(screen.queryByText(renamedText!)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenLastCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }, 's1'));
  });
});

// A take for this screen's key is this screen's take, whichever screen started it: Record is
// disabled while it runs (the recording sheet owns stop), and once it has really recorded and
// stopped, its server prompt (or the first-session lead) is answered, with no Record left to
// answer it twice. A tap that never becomes a take leaves the question open with Record.
describe('PromptDetail, a take for this prompt', () => {
  beforeEach(() => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockKey = 's1';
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
    ['cloud consent is declined', 'consent', {}],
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
  it.each(['paywall', 'consent'])(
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
    mockKey = 'entry:e1';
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

  it('keeps a local prompt open after its take, as home keeps its card', async () => {
    mountStore();
    mockKey = 'daily';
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
    mockKey = 's1';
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
