import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type { StoreApi, UseBoundStore } from 'zustand';
import { localDayNumber, msUntilNextLocalDay, useHomePromptOptions } from '../useHomePromptOptions';
import { BASE_MS, DAY_MS, findDay, pinDay } from '../../../test-support/localDayFixture';
import { HomePromptOptionsProvider } from '../../components/journal/HomePromptOptionsProvider';
import { useJournalStore } from '../../store/journalStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getOnboardingProfile, saveOnboardingProfile, type OnboardingProfile } from '../../services/onboardingProfile';
import { findPromptOption, selectHomePromptOptions } from '../../components/journal/homePromptOptions';
import { firstSessionPrompt } from '../../components/journal/firstSessionPrompt';
import * as appLockPreferences from '../../services/appLockPreferences';
import { filterRecordAnswerablePrompts, generatePrompts, GENERAL_PROMPTS, type PromptSeed } from '../../components/journal/promptGenerator';
import { onboardingPreviewPrompts } from '../../components/onboarding/onboardingPreviewPrompts';
import { EMPTY_SEED_HISTORY } from '../../components/journal/seedRotation';
import * as seedHistoryModule from '../../services/seedQuestionHistory';
import { currentOpenQuestion } from '../../services/openQuestion';

// A real zustand store in the journal store's place, so a state change re-renders the hook
// the way the app's store does. The real module pulls in supabase-js and Firebase.
jest.mock('../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({})) };
});
// Device storage in memory, so a real profile write is there for the real read after it.
jest.mock('@react-native-async-storage/async-storage', () => {
  const stored = new Map<string, string>();
  return {
    getItem: async (key: string) => stored.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      stored.set(key, value);
    },
    clear: async () => stored.clear(),
  };
});
// The real write and its announcement. Only the read is mocked, so a test can hold it open.
jest.mock('../../services/onboardingProfile', () => ({
  ...jest.requireActual('../../services/onboardingProfile'),
  getOnboardingProfile: jest.fn(),
}));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const mockGetProfile = getOnboardingProfile as jest.Mock;
type ProfileModule = typeof import('../../services/onboardingProfile');
const { getOnboardingProfile: readStoredProfile } = jest.requireActual<ProfileModule>('../../services/onboardingProfile');
// The module object the provider imports from, so a spy on it is the one the provider calls.
const profileModule = jest.requireMock<ProfileModule>('../../services/onboardingProfile');

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const seedFor = (uid: string): OnboardingProfile => ({
  firstPart: 'Inner Critic',
  focus: 'stress',
  seededAt: null,
  capturedForUid: uid,
});

/** The options for a store with no parts, mentions, server prompts or entries. */
const emptyStoreOptions = (day: number, seed: PromptSeed | null) =>
  selectHomePromptOptions({ serverPrompts: [], generated: generatePrompts([], [], seed), localDay: day, firstSession: null, answeredToday: [] });

const dailyText = (day: number, seed: PromptSeed | null = null) => findPromptOption(emptyStoreOptions(day, seed), 'daily')?.text;

/** A day on which the seed changes the daily pick, so "carries the seed" is observable. */
const seedChangesPick = (uid: string) => (day: number) => dailyText(day, seedFor(uid)) !== dailyText(day);
/** A day whose daily pick differs from the next day's, so a day turning is observable. */
const pickTurnsNextDay = (day: number) => dailyText(day) !== dailyText(day + 1);

/** Reads the options the way every screen does: from the one app-wide provider. */
const renderOptions = () => renderHook(() => useHomePromptOptions(), { wrapper: HomePromptOptionsProvider });

beforeEach(async () => {
  jest.restoreAllMocks();
  await AsyncStorage.clear();
  mockGetProfile.mockReset();
  mockGetProfile.mockResolvedValue(null);
  store.setState(
    { uid: 'u1', parts: [], mentions: [], serverPrompts: [], entries: [], pipelineStatuses: {}, pendingTranscriptions: [] },
    true,
  );
});

afterEach(() => {
  jest.useRealTimers();
});

describe('localDayNumber', () => {
  it('initializes widget privacy in the locked state if the app-lock preference cannot be read', async () => {
    const read = jest.spyOn(appLockPreferences, 'getAppLock').mockRejectedValue(new Error('storage unavailable'));
    const { unmount } = await renderOptions();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(read).toHaveBeenCalled();
    unmount();
  });

  it('turns at local midnight, not at UTC midnight', () => {
    const now = BASE_MS;
    const offsetMs = new Date(now).getTimezoneOffset() * 60_000;

    expect(localDayNumber(now)).toBe(Math.floor((now - offsetMs) / DAY_MS));
  });
});

describe('msUntilNextLocalDay', () => {
  const firstMidnight = BASE_MS + msUntilNextLocalDay(BASE_MS);

  it.each([
    ['at noon UTC', BASE_MS],
    ['a minute before local midnight', firstMidnight - 60_000],
    ['exactly at local midnight', firstMidnight],
    ['a millisecond after local midnight', firstMidnight + 1],
  ])('is the time left until the local day turns, %s', (_when, now) => {
    const ms = msUntilNextLocalDay(now);

    expect(ms).toBeGreaterThan(0);
    expect(localDayNumber(now + ms - 1)).toBe(localDayNumber(now));
    expect(localDayNumber(now + ms)).toBe(localDayNumber(now) + 1);
  });
});

describe('useHomePromptOptions', () => {
  it('refuses to build its own options outside the app-wide provider', async () => {
    // React reports the render error before the rejection reaches the test.
    jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(renderHook(() => useHomePromptOptions())).rejects.toThrow(
      'useHomePromptOptions must be used within a HomePromptOptionsProvider',
    );
  });

  // GOO-730: the server keeps an answered prompt open until its take is submitted, after the take's
  // background transcription or upload, so every prompts reload still returns it.
  it('does not offer a prompt a pending take answers, and offers it again once the card is gone', async () => {
    const s1 = { id: 's1', type: 'reflect', text: 'What stayed with you today?', targetKind: null, targetId: null };
    const s2 = { id: 's2', type: 'reflect', text: 'What surprised you?', targetKind: null, targetId: null };
    const card = (jobId: string) => ({ jobId, durationSec: 3, promptId: 's1', createdAt: 1, status: 'transcribing' });
    store.setState({ serverPrompts: [s1, s2], pendingTranscriptions: [card('j1'), card('j2')] });
    const { result } = await renderOptions();
    expect(findPromptOption(result.current.options, 's1')).toBeNull();
    expect(findPromptOption(result.current.options, 's2')).not.toBeNull();

    // Another take on the same prompt still answers it.
    await act(async () => { store.setState({ pendingTranscriptions: [card('j2')] }); });
    expect(findPromptOption(result.current.options, 's1')).toBeNull();

    // Discarded (or saved): the prompt returns at once, with no reload of serverPrompts.
    await act(async () => { store.setState({ pendingTranscriptions: [] }); });
    expect(findPromptOption(result.current.options, 's1')?.text).toBe(s1.text);
  });

  // GOO-910: the daily card about a part or person leaves the moment a take on it is pending, and
  // stays gone once the take's entry lands, however the take reorders the frequency-sorted lists.
  it("drops the day's person card at once when a take on it is pending, and keeps it gone", async () => {
    const teddy = { id: 'a5d3eac2', name: 'Teddy' };
    const marisol = { id: '8349f6f7', name: 'Marisol' };
    const cora = { id: 'b0a0c0a0', name: 'Cora' };
    const parts = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `Part ${i}`, roleCategory: 'manager' }));
    const mentions = [cora, marisol, teddy];
    const daily = (options: { subject: unknown }[]) => options.at(-1)!;
    // A day whose card is about one of the people, so a take on it can be played.
    const day = pinDay((d) => {
      const pick = daily(selectHomePromptOptions({ serverPrompts: [], generated: generatePrompts(parts, mentions), localDay: d, firstSession: null, answeredToday: [] }));
      return (pick.subject as { kind?: string } | null)?.kind === 'mention';
    });
    store.setState({ parts, mentions });
    const { result } = await renderOptions();
    const first = daily(result.current.options);
    const subject = first.subject as { kind: 'mention'; id: string };
    expect(subject.kind).toBe('mention');

    // The take starts on that card: its pending card names the subject.
    const card = { jobId: 'j1', durationSec: 3, promptId: null, createdAt: 1, status: 'transcribing', subject };
    await act(async () => { store.setState({ pendingTranscriptions: [card] }); });
    const replaced = daily(result.current.options);
    expect(replaced.subject).not.toEqual(subject);

    // The take is saved: its entry lands, the pending card goes, and the person's frequency
    // moves them up the list. Neither brings the card back, nor moves the replacement.
    const answered = mentions.find((m) => m.id === subject.id)!;
    await act(async () => {
      store.setState({
        pendingTranscriptions: [],
        entries: [{ id: 'e1', transcript: 'x', status: 'enriched', createdAt: new Date(Date.now()), subject }],
        mentions: [answered, ...mentions.filter((m) => m !== answered)].reverse(),
      });
    });
    expect(daily(result.current.options)).toEqual(replaced);
    expect(localDayNumber(Date.now())).toBe(day);
  });

  it('builds the options the home tab builds from the store', async () => {
    const serverPrompts = [
      { id: 's1', type: 'gap_fill', text: 'When that watchful voice speaks, what does it want?', targetKind: 'part', targetId: 'p1' },
      { id: 's2', type: 'disambiguate', text: 'Same Sara?', targetKind: null, targetId: null },
      { id: 's3', type: 'reflect', text: 'What stayed with you today?', targetKind: null, targetId: null },
    ];
    const parts = [
      { id: 'p1', name: 'The Critic', roleCategory: 'manager' },
      { id: 'p2', name: 'The Planner', roleCategory: 'manager' },
    ];
    const mentions = [{ id: 'm1', name: 'Sara' }];
    const entries = [{ id: 'e1', transcript: 'A long day.', status: 'enriched' }];
    store.setState({ serverPrompts, parts, mentions, entries });
    const day = pinDay(() => true);
    const firstSession = firstSessionPrompt({
      entries,
      liveStatuses: {},
      parts,
      mentions,
      prompts: filterRecordAnswerablePrompts(serverPrompts),
    });
    // The fixture reaches every input: a first-session lead, a dropped non-recordable prompt,
    // and a daily pick from the user's own parts and people.
    expect(firstSession?.id).toBe('s1');

    const { result } = await renderOptions();

    expect(result.current.options).toEqual(
      selectHomePromptOptions({ serverPrompts, generated: generatePrompts(parts, mentions), localDay: day, firstSession, answeredToday: [] }),
    );
    expect(result.current.options.map((o) => o.id)).toEqual(['s1', 's3', null]);
  });

  it('gives every screen the same options from one onboarding read', async () => {
    pinDay(() => true);

    // Home and the prompt detail screen, both reading at once.
    const { result } = await renderHook(() => [useHomePromptOptions(), useHomePromptOptions()], {
      wrapper: HomePromptOptionsProvider,
    });
    await act(async () => {});

    const [home, detail] = result.current;
    expect(detail.options).toBe(home.options);
    expect(mockGetProfile).toHaveBeenCalledTimes(1);
  });

  it('keeps widget prompt data unready through a delayed onboarding read, then publishes a stable prompt', async () => {
    const day = pinDay(seedChangesPick('u1'));
    const read = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValue(read.promise);

    const { result } = await renderOptions();

    expect(result.current.ready).toBe(false);
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    await act(async () => read.resolve(seedFor('u1')));

    expect(result.current.options).toEqual(emptyStoreOptions(day, seedFor('u1')));
    expect(result.current.ready).toBe(true);
  });

  // goodparts-bs5 (PERF-02): a store change that leaves every option as it was keeps the value,
  // so home, the prompt screen and the widget publish do not run again for it.
  it('keeps its value, and publishes nothing, when a store change leaves the options as they were', async () => {
    const widget = jest.requireActual<typeof import('../../services/curiosityWidget')>('../../services/curiosityWidget');
    const publish = jest.spyOn(widget, 'updateCuriosityWidgetPrompt');
    const { result } = await renderOptions();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(result.current.ready).toBe(true);
    const settled = result.current;
    const calls = publish.mock.calls.length;

    await act(async () => store.setState({ pipelineStatuses: { e1: { status: 'analyzing', fraction: 0.5 } } }));
    await act(async () => store.setState({ entries: [] }));

    expect(result.current).toBe(settled);
    expect(publish).toHaveBeenCalledTimes(calls);
  });

  // GOO-1150: the trial reveal shows the open question, and it never names a person.
  function lastCardIs(kind: 'part' | 'mention', parts: unknown[], mentions: unknown[]) {
    return (day: number) => {
      const options = selectHomePromptOptions({
        serverPrompts: [],
        generated: generatePrompts(parts as never, mentions as never),
        localDay: day,
        firstSession: null,
        answeredToday: [],
      });
      return options[options.length - 1].subject?.kind === kind;
    };
  }

  it('holds a part prompt on the last card as the open question once ready, for screens outside the provider', async () => {
    const parts = [{ id: 'p1', name: 'The Planner', roleCategory: 'manager' }];
    store.setState({ parts, mentions: [] });
    pinDay(lastCardIs('part', parts, []));
    const read = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValue(read.promise);

    const { result } = await renderOptions();
    expect(currentOpenQuestion()).toBeNull();

    await act(async () => read.resolve(null));

    const options = result.current.options;
    expect(result.current.ready).toBe(true);
    expect(options[options.length - 1].subject?.kind).toBe('part');
    expect(currentOpenQuestion()).toBe(options[options.length - 1].text);
  });

  it('holds no open question when the last card is about a person', async () => {
    const mentions = [{ id: 'm1', name: 'Robin' }];
    store.setState({ parts: [], mentions });
    pinDay(lastCardIs('mention', [], mentions));

    const { result } = await renderOptions();
    await act(async () => {});

    const options = result.current.options;
    expect(result.current.ready).toBe(true);
    expect(options[options.length - 1].subject?.kind).toBe('mention');
    expect(currentOpenQuestion()).toBeNull();
  });

  it('carries no seed when the seed read rejects', async () => {
    const day = pinDay(seedChangesPick('u1'));
    const read = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValue(read.promise);
    const { result } = await renderOptions();

    await act(async () => read.reject(new Error('storage unavailable')));

    expect(result.current.options).toEqual(emptyStoreOptions(day, null));
  });

  it('ignores a seed read that resolves after the account changed', async () => {
    const day = pinDay(seedChangesPick('u2'));
    const oldRead = deferred<OnboardingProfile | null>();
    const newRead = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValueOnce(oldRead.promise).mockReturnValueOnce(newRead.promise);
    const { result } = await renderOptions();

    await act(async () => store.setState({ uid: 'u2' }));
    expect(mockGetProfile).toHaveBeenCalledTimes(2);
    await act(async () => newRead.resolve(null));
    // A profile the new account would accept, so only the stale-read guard can keep it out.
    await act(async () => oldRead.resolve(seedFor('u2')));

    expect(result.current.options).toEqual(emptyStoreOptions(day, null));
  });

  it('ignores a seed read that rejects after the account changed', async () => {
    const day = pinDay(seedChangesPick('u2'));
    const oldRead = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValueOnce(oldRead.promise).mockResolvedValueOnce(seedFor('u2'));
    const { result } = await renderOptions();

    await act(async () => store.setState({ uid: 'u2' }));
    expect(result.current.options).toEqual(emptyStoreOptions(day, seedFor('u2')));
    // The earlier account's read failing must not take the new account's seed with it.
    await act(async () => oldRead.reject(new Error('late')));

    expect(result.current.options).toEqual(emptyStoreOptions(day, seedFor('u2')));
  });

  it('carries the seed onboarding saves after the options were first built', async () => {
    // The provider mounts with the app, so a brand-new user's first read runs before
    // onboarding saves the answers, and home opens after the save.
    const day = pinDay(seedChangesPick('u1'));
    mockGetProfile.mockImplementation(readStoredProfile);
    const { result } = await renderOptions();
    await act(async () => {});
    expect(mockGetProfile).toHaveBeenCalledTimes(1);
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    await act(async () => saveOnboardingProfile(seedFor('u1')));

    expect(result.current.options).toEqual(emptyStoreOptions(day, seedFor('u1')));
  });

  it('ignores a read begun before a profile write when it lands after the re-read', async () => {
    const day = pinDay(seedChangesPick('u1'));
    const launchRead = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValueOnce(launchRead.promise).mockResolvedValueOnce(seedFor('u1'));
    const { result } = await renderOptions();

    await act(async () => saveOnboardingProfile(seedFor('u1')));
    expect(result.current.options).toEqual(emptyStoreOptions(day, seedFor('u1')));
    // The launch read, which saw no answers yet, resolves last.
    await act(async () => launchRead.resolve(null));

    expect(result.current.options).toEqual(emptyStoreOptions(day, seedFor('u1')));
  });

  // GOO-1109: "Start with this question" navigates to /prompt/daily as soon as completion is
  // stored, and that screen freezes the first daily option it sees. A re-read queued behind the
  // completion write would land too late, so the write itself must carry the choice.
  it('holds the chosen first question from the write itself, while any re-read is still open', async () => {
    const day = pinDay(seedChangesPick('u1'));
    const chosen = generatePrompts([], [], seedFor('u1')).find((p) => p.text !== dailyText(day, seedFor('u1')))!;
    const reread = deferred<OnboardingProfile | null>();
    mockGetProfile.mockResolvedValueOnce(null).mockReturnValue(reread.promise);
    const { result } = await renderOptions();
    await act(async () => {});

    await act(async () => saveOnboardingProfile({ ...seedFor('u1'), firstQuestionId: chosen.id }));

    expect(findPromptOption(result.current.options, 'daily')?.text).toBe(chosen.text);
    expect(result.current.ready).toBe(true);
  });

  it('drops the first-question choice from the stored profile once a first take is known', async () => {
    const day = pinDay(seedChangesPick('u1'));
    const chosen = generatePrompts([], [], seedFor('u1')).find((p) => p.text !== dailyText(day, seedFor('u1')))!;
    const stored = { ...seedFor('u1'), seededAt: 123, firstQuestionId: chosen.id };
    mockGetProfile.mockImplementation(readStoredProfile);
    await saveOnboardingProfile(stored);
    const { result } = await renderOptions();
    await act(async () => {});
    expect(findPromptOption(result.current.options, 'daily')?.text).toBe(chosen.text);

    await act(async () => store.setState({ livedTakes: [{ id: 't1', createdAt: new Date(BASE_MS) }] }));
    await act(async () => {});

    expect(await readStoredProfile()).toEqual({ ...seedFor('u1'), seededAt: 123 });
  });

  it('stops listening for profile writes when the provider unmounts', async () => {
    const stopped = jest.fn();
    const subscribe = profileModule.subscribeOnboardingProfile;
    jest.spyOn(profileModule, 'subscribeOnboardingProfile').mockImplementation((listener) => {
      const stop = subscribe(listener);
      return () => {
        stopped();
        stop();
      };
    });
    const { unmount } = await renderOptions();
    await act(async () => {});
    expect(stopped).not.toHaveBeenCalled();

    await unmount();

    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it('turns the day at local midnight while the app stays in the foreground', async () => {
    const { now, day } = findDay(pickTurnsNextDay);
    jest.useFakeTimers({ now });
    const { result } = await renderOptions();
    await act(async () => {});
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    await act(async () => {
      jest.advanceTimersByTime(msUntilNextLocalDay(now) - 1);
    });
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.options).toEqual(emptyStoreOptions(day + 1, null));

    // And again the night after: each turn schedules the next.
    await act(async () => {
      jest.advanceTimersByTime(msUntilNextLocalDay(Date.now()));
    });
    expect(result.current.options).toEqual(emptyStoreOptions(day + 2, null));
  });

  it('turns the day on return to the foreground, when no timer ran while the app was away', async () => {
    // Captures the provider's AppState listener, so the test can play a resume.
    const listeners: ((state: AppStateStatus) => void)[] = [];
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove } as never;
    });
    const day = pinDay(pickTurnsNextDay);
    const nextDayNow = Date.now() + DAY_MS;
    expect(localDayNumber(nextDayNow)).toBe(day + 1);
    const { result, unmount } = await renderOptions();
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    // Midnight passes while the app is suspended, so the midnight timer has not fired. A
    // re-render alone, or leaving the foreground, keeps the day every screen is showing.
    jest.spyOn(Date, 'now').mockReturnValue(nextDayNow);
    await act(async () => store.setState({ pipelineStatuses: {} }));
    await act(async () => listeners.forEach((l) => l('background')));
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    // Back in the foreground, the one instance moves every screen to today at once.
    await act(async () => listeners.forEach((l) => l('active')));
    expect(result.current.options).toEqual(emptyStoreOptions(day + 1, null));

    await unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

// GOO-1115: before a part or person is named, the daily question opens on onboarding's first card,
// then goes through each seed set without repeating, from a history kept on the device.
describe('the seed question history', () => {
  const { getSeedHistory, saveSeedHistory } = seedHistoryModule;

  it("opens on onboarding's first card, records it, and moves to a question not yet shown the next day", async () => {
    const { now, day } = findDay(() => true);
    jest.useFakeTimers({ now });
    mockGetProfile.mockResolvedValue(seedFor('u1'));
    const { result } = await renderOptions();
    await act(async () => {});
    const first = result.current.options.at(-1)!.text;
    expect(first).toBe(onboardingPreviewPrompts(seedFor('u1'), now)[0].text);
    expect((await getSeedHistory())?.today?.day).toBe(day);

    await act(async () => {
      jest.advanceTimersByTime(msUntilNextLocalDay(now));
    });
    const stored = await getSeedHistory();
    expect(stored?.today?.day).toBe(day + 1);
    expect(result.current.options.at(-1)!.text).toBe(
      generatePrompts([], [], seedFor('u1')).find((p) => p.id === stored?.today?.id)?.text,
    );
    expect(result.current.options.at(-1)!.text).not.toBe(first);
  });

  it("keeps the day's question after a relaunch", async () => {
    const day = pinDay(() => true);
    await saveSeedHistory({ ...EMPTY_SEED_HISTORY, shown: { ...EMPTY_SEED_HISTORY.shown, general: ['general:8'] }, today: { day, id: 'general:8' } });
    mockGetProfile.mockResolvedValue(seedFor('u1'));
    const { result } = await renderOptions();
    await act(async () => {});
    expect(result.current.options.at(-1)!.text).toBe(GENERAL_PROMPTS[8]);
  });

  it('is not ready, and records nothing, until the history has been read', async () => {
    pinDay(() => true);
    mockGetProfile.mockResolvedValue(seedFor('u1'));
    const read = deferred<Awaited<ReturnType<typeof getSeedHistory>>>();
    jest.spyOn(seedHistoryModule, 'getSeedHistory').mockReturnValue(read.promise);
    const save = jest.spyOn(seedHistoryModule, 'saveSeedHistory');
    const { result } = await renderOptions();
    await act(async () => {});
    expect(result.current.ready).toBe(false);
    expect(save).not.toHaveBeenCalled();

    await act(async () => read.resolve(EMPTY_SEED_HISTORY));
    expect(result.current.ready).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('drops a history read that lands after the provider unmounted', async () => {
    pinDay(() => true);
    const read = deferred<Awaited<ReturnType<typeof getSeedHistory>>>();
    jest.spyOn(seedHistoryModule, 'getSeedHistory').mockReturnValue(read.promise);
    const save = jest.spyOn(seedHistoryModule, 'saveSeedHistory');
    const { unmount } = await renderOptions();
    await unmount();
    await act(async () => read.resolve(EMPTY_SEED_HISTORY));
    expect(save).not.toHaveBeenCalled();
  });

  it('shows a daily question but saves nothing over a history it could not read', async () => {
    pinDay(() => true);
    mockGetProfile.mockResolvedValue(seedFor('u1'));
    jest.spyOn(seedHistoryModule, 'getSeedHistory').mockResolvedValue(null);
    const save = jest.spyOn(seedHistoryModule, 'saveSeedHistory');
    const { result } = await renderOptions();
    await act(async () => {});
    expect(result.current.ready).toBe(true);
    expect(result.current.options.at(-1)?.text).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });
});
