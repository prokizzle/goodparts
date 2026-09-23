import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import PromptDetail from '../../../../app/prompt/[key]';
import { useJournalStore } from '../../../store/journalStore';
import { getOnboardingProfile, type OnboardingProfile } from '../../../services/onboardingProfile';
import { localDayNumber } from '../../../hooks/useHomePromptOptions';
import { findPromptOption, selectHomePromptOptions } from '../homePromptOptions';
import { generatePrompts, type PromptOption, type PromptPart, type PromptSeed } from '../promptGenerator';

const mockPush = jest.fn();
const mockBack = jest.fn();
// Mutable, so a test can hand the same screen instance a new key, as a parameter update in
// place does.
let mockKey = 'daily';
type BeginRecordOpts = { onStart?: () => void; promptText?: string; subject?: unknown };
// Like the provider, a dispatched start runs opts.onStart, which is how the screen learns that
// a take started here.
const dispatchStart = (_id: string | null, opts?: BeginRecordOpts) => {
  opts?.onStart?.();
  return true;
};
const mockBeginRecord = jest.fn(dispatchStart);
const mockRefreshPermission = jest.fn();
let mockMicGranted: boolean | null = true;
// Props of the last MicrophoneAccess render, or null when it has not rendered since the reset.
const mockMicAccessProps: { current: Record<string, unknown> | null } = { current: null };
const IDLE_RECORDING = { recording: false, takeInFlight: false, error: null as string | null, hint: null as string | null };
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
jest.mock('../../../services/onboardingProfile', () => ({ getOnboardingProfile: jest.fn() }));
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ ...mockRecordingStore(), beginRecord: mockBeginRecord }),
}));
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

const DAY_MS = 86_400_000;
const BASE = Date.UTC(2026, 8, 1, 12);

/** Pins the clock to the first day from BASE whose local day number passes `ok`. */
function pinDay(ok: (day: number) => boolean): number {
  for (let i = 0; i < 60; i += 1) {
    const now = BASE + i * DAY_MS;
    const day = localDayNumber(now);
    if (ok(day)) {
      jest.spyOn(Date, 'now').mockReturnValue(now);
      return day;
    }
  }
  throw new Error('No day in range fits the fixture');
}

/** Renders the screen and lets the onboarding-seed read settle. */
async function renderScreen() {
  await render(<PromptDetail />);
  await act(async () => {});
}

/** Every rendered text, top to bottom, for asserting what comes before what on the screen. */
const textsInOrder = () => screen.queryAllByText(/\S/).map((node) => String(node.props.children));
const recordButton = () => screen.getByRole('button', { name: 'Record' });
/** What Record hands beginRecord for a prompt: its text and subject, and the started-here hook. */
const recordOpts = (promptText: string, subject: unknown) => ({ promptText, subject, onStart: expect.any(Function) });

const ANSWERED = 'This prompt has been answered';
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
  it('keeps a stopped take’s status on screen after its prompt retires', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockKey = 's1';
    await renderScreen();
    await fireEvent.press(recordButton());

    // finalizeRecording reports the stop first and a failed enqueue after it; the provider has
    // retired the prompt by then.
    await act(async () => {
      (store.getState().retireServerPrompt as (id: string) => void)('s1');
      mockRecordingStore.setState({ error: 'Transcription failed' });
    });

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.getByText('Transcription failed')).toBeTruthy();
  });

  it('records against the option’s id, text and subject', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockKey = 's1';
    await renderScreen();

    await fireEvent.press(recordButton());

    expect(mockBeginRecord).toHaveBeenCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }));
  });

  it('shows a blocked start once, directly under Record', async () => {
    const hint = 'Voice model is preparing';
    mockBeginRecord.mockImplementation(() => {
      mockRecordingStore.setState({ hint });
      return false;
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
// been answered only for a server prompt that retired after a take started here.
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
  it('(a) waits for the onboarding seed before resolving a local key', async () => {
    const seed: OnboardingProfile = { firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 'u1' };
    const day = pinDay((d) => homeOption(d, 'daily', { seed })?.text !== homeOption(d, 'daily')?.text);
    const seedText = homeOption(day, 'daily', { seed })!.text;
    const generalText = homeOption(day, 'daily')!.text;
    expect(seedText).not.toBe(generalText);
    let resolveSeed: (p: OnboardingProfile) => void = () => {};
    mockGetProfile.mockReturnValue(new Promise<OnboardingProfile>((r) => { resolveSeed = r; }));

    await render(<PromptDetail />);

    expect(screen.queryByText(seedText)).toBeNull();
    expect(screen.queryByText(generalText)).toBeNull();
    expect(screen.queryByText(ANSWERED)).toBeNull();
    expect(screen.queryByText(CLOSED)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
    expect(screen.getByLabelText('Loading')).toBeTruthy();

    await act(async () => resolveSeed(seed));

    // Had the general pick rendered in between, it would have been frozen and would still show.
    expect(screen.getByText(seedText)).toBeTruthy();
    expect(screen.queryByText(generalText)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(seedText, null));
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
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(p9Text, { kind: 'part', id: 'p9' }));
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
    expect(mockBeginRecord).toHaveBeenCalledWith(null, recordOpts(dailyText, null));
  });

  it('(c) says a server prompt was answered once it retires after a take started here', async () => {
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockKey = 's1';
    await renderScreen();
    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    await fireEvent.press(recordButton());

    await act(async () => (store.getState().retireServerPrompt as (id: string) => void)('s1'));

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByText(CLOSED)).toBeNull();
    expect(screen.queryByText(UNNAMED_PART_PROMPT.text)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record' })).toBeNull();
  });

  it('(c) counts a take the consent sheet held and then started', async () => {
    // The provider holds the take for the consent sheet and returns false; accepting starts it
    // and runs the same onStart.
    let resumeHeldTake = () => {};
    mockBeginRecord.mockImplementation((_id, opts) => {
      resumeHeldTake = () => opts?.onStart?.();
      return false;
    });
    mountStore({ serverPrompts: [UNNAMED_PART_PROMPT], parts: [CRITIC] });
    mockKey = 's1';
    await renderScreen();
    await fireEvent.press(recordButton());

    await act(async () => resumeHeldTake());
    await act(async () => (store.getState().retireServerPrompt as (id: string) => void)('s1'));

    expect(screen.getByText(ANSWERED)).toBeTruthy();
    expect(screen.queryByText(CLOSED)).toBeNull();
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
    expect(mockBeginRecord).toHaveBeenCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }));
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
    expect(mockBeginRecord).toHaveBeenLastCalledWith(null, recordOpts(renamedText!, { kind: 'part', id: 'p9' }));

    mockKey = 's1';
    await screen.rerender(<PromptDetail />);

    expect(screen.getByText(UNNAMED_PART_PROMPT.text)).toBeTruthy();
    expect(screen.queryByText(renamedText!)).toBeNull();
    await fireEvent.press(recordButton());
    expect(mockBeginRecord).toHaveBeenLastCalledWith('s1', recordOpts(UNNAMED_PART_PROMPT.text, { kind: 'part', id: 'p1' }));
  });
});
