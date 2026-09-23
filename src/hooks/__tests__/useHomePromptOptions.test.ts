import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type { StoreApi, UseBoundStore } from 'zustand';
import { localDayNumber, useHomePromptOptions } from '../useHomePromptOptions';
import { useJournalStore } from '../../store/journalStore';
import { getOnboardingProfile, type OnboardingProfile } from '../../services/onboardingProfile';
import { findPromptOption, selectHomePromptOptions } from '../../components/journal/homePromptOptions';
import { firstSessionPrompt } from '../../components/journal/firstSessionPrompt';
import { filterRecordAnswerablePrompts, generatePrompts, type PromptSeed } from '../../components/journal/promptGenerator';

// A real zustand store in the journal store's place, so a state change re-renders the hook
// the way the app's store does. The real module pulls in supabase-js and Firebase.
jest.mock('../../store/journalStore', () => {
  const { create } = jest.requireActual('zustand');
  return { useJournalStore: create(() => ({})) };
});
jest.mock('../../services/onboardingProfile', () => ({ getOnboardingProfile: jest.fn() }));

const store = useJournalStore as unknown as UseBoundStore<StoreApi<Record<string, unknown>>>;
const mockGetProfile = getOnboardingProfile as jest.Mock;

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
  selectHomePromptOptions({ serverPrompts: [], generated: generatePrompts([], [], seed), localDay: day, firstSession: null });

/** A day on which the seed changes the daily pick, so "carries the seed" is observable. */
const pinSeedDay = () =>
  pinDay(
    (day) =>
      findPromptOption(emptyStoreOptions(day, seedFor('u1')), 'daily')?.text !==
      findPromptOption(emptyStoreOptions(day, null), 'daily')?.text,
  );

beforeEach(() => {
  jest.restoreAllMocks();
  mockGetProfile.mockReset();
  mockGetProfile.mockResolvedValue(null);
  store.setState(
    { uid: 'u1', parts: [], mentions: [], serverPrompts: [], entries: [], pipelineStatuses: {} },
    true,
  );
});

describe('localDayNumber', () => {
  it('turns at local midnight, not at UTC midnight', () => {
    const now = BASE;
    const offsetMs = new Date(now).getTimezoneOffset() * 60_000;

    expect(localDayNumber(now)).toBe(Math.floor((now - offsetMs) / DAY_MS));
  });
});

describe('useHomePromptOptions', () => {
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

    const { result } = await renderHook(() => useHomePromptOptions());

    expect(result.current.options).toEqual(
      selectHomePromptOptions({ serverPrompts, generated: generatePrompts(parts, mentions), localDay: day, firstSession }),
    );
    expect(result.current.options.map((o) => o.id)).toEqual(['s1', 's3', null]);
  });

  it('is unsettled until the seed read resolves, then carries the seed', async () => {
    const day = pinSeedDay();
    const read = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValue(read.promise);

    const { result } = await renderHook(() => useHomePromptOptions());

    expect(result.current.seedSettled).toBe(false);
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    await act(async () => read.resolve(seedFor('u1')));

    expect(result.current.seedSettled).toBe(true);
    expect(result.current.options).toEqual(emptyStoreOptions(day, seedFor('u1')));
  });

  it('settles when the seed read rejects, with no seed in the options', async () => {
    const day = pinSeedDay();
    const read = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValue(read.promise);

    const { result } = await renderHook(() => useHomePromptOptions());
    expect(result.current.seedSettled).toBe(false);

    await act(async () => read.reject(new Error('storage unavailable')));

    expect(result.current.seedSettled).toBe(true);
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));
  });

  it('ignores a seed read that resolves after the account changed', async () => {
    const day = pinDay(
      (d) =>
        findPromptOption(emptyStoreOptions(d, seedFor('u2')), 'daily')?.text !==
        findPromptOption(emptyStoreOptions(d, null), 'daily')?.text,
    );
    const oldRead = deferred<OnboardingProfile | null>();
    const newRead = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValueOnce(oldRead.promise).mockReturnValueOnce(newRead.promise);
    const { result } = await renderHook(() => useHomePromptOptions());

    await act(async () => store.setState({ uid: 'u2' }));
    expect(mockGetProfile).toHaveBeenCalledTimes(2);
    await act(async () => newRead.resolve(null));
    // A profile the new account would accept, so only the stale-read guard can keep it out.
    await act(async () => oldRead.resolve(seedFor('u2')));

    expect(result.current.seedSettled).toBe(true);
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));
  });

  it('holds the local day until the app comes back to the foreground', async () => {
    // Captures the hook's AppState listener, so the test can play a resume.
    const listeners: ((state: AppStateStatus) => void)[] = [];
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      listeners.push(listener as (state: AppStateStatus) => void);
      return { remove } as never;
    });
    const day = pinDay((d) => findPromptOption(emptyStoreOptions(d, null), 'daily')?.text !== findPromptOption(emptyStoreOptions(d + 1, null), 'daily')?.text);
    const nextDayNow = Date.now() + DAY_MS;
    expect(localDayNumber(nextDayNow)).toBe(day + 1);
    const { result, unmount } = await renderHook(() => useHomePromptOptions());
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    // Midnight passes. A re-render alone, or leaving the foreground, keeps the day the
    // screen was showing, so a card on it still opens the question it shows.
    jest.spyOn(Date, 'now').mockReturnValue(nextDayNow);
    await act(async () => store.setState({ pipelineStatuses: {} }));
    await act(async () => listeners.forEach((l) => l('background')));
    expect(result.current.options).toEqual(emptyStoreOptions(day, null));

    // Back in the foreground, the hook moves to today, as a screen mounted now would.
    await act(async () => listeners.forEach((l) => l('active')));
    expect(result.current.options).toEqual(emptyStoreOptions(day + 1, null));

    await unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('ignores a seed read that rejects after unmount', async () => {
    const read = deferred<OnboardingProfile | null>();
    mockGetProfile.mockReturnValue(read.promise);
    const { result, unmount } = await renderHook(() => useHomePromptOptions());

    await unmount();
    await act(async () => read.reject(new Error('late')));

    expect(result.current.seedSettled).toBe(false);
    expect(mockGetProfile).toHaveBeenCalledTimes(1);
  });
});
