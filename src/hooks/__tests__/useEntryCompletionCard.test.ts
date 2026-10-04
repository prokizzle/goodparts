import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import * as Haptics from 'expo-haptics';
import type { EntryFindings } from '../../supabase/entryFindingsMapper';
import { useEntryCompletionCard, type EntryCompletionInput } from '../useEntryCompletionCard';
import { PHASE2_ANNOUNCE_DEBOUNCE_MS } from '../useEntryCompletionFeedback';
import { MAX_FETCHES, WATCH_WINDOW_MS } from '../../components/journal/entryCompletion/refetchSchedule';
import type { NoveltyPrompt } from '../../components/journal/entryCompletion/promptNovelty';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success' },
}));

const T0 = Date.parse('2026-10-01T12:00:00.000Z');

const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
let appNow: AppStateStatus;
let listeners: ((state: AppStateStatus) => void)[];
let announce: jest.SpyInstance;

const prompt = (id: string, over: Partial<NoveltyPrompt> = {}): NoveltyPrompt => ({
  id, type: 'gap_fill', text: `Question ${id}`, targetKind: null, targetId: null, targetId2: null, ...over,
});
const findings = (over: Partial<EntryFindings> = {}): EntryFindings => ({
  entryId: 'e1',
  effectiveAtMs: T0 - 60_000,
  reflection: null,
  subject: null,
  parts: [],
  people: [{ id: 'm1', name: 'Teddy', firstSeenMs: T0 - 86_400_000 }],
  insightIds: [],
  fromTake: true,
  ...over,
});

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

let loadFindings: jest.Mock<Promise<EntryFindings | null>, [string]>;

const running: EntryCompletionInput = {
  enabled: true,
  entries: [{ id: 'e1', status: 'analyzing' }],
  pipelineStatuses: {},
  serverPrompts: [prompt('old')],
  parts: [],
  mentions: [],
  accountKey: 'u1#0',
  isFocused: true,
  takeInFlight: false,
  loadFindings: (id) => loadFindings(id),
};
const enriched = (over: Partial<EntryCompletionInput> = {}): Partial<EntryCompletionInput> => ({
  entries: [{ id: 'e1', status: 'enriched' }],
  ...over,
});

const flush = () => act(async () => {});
const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const appMoves = (state: AppStateStatus) =>
  act(async () => {
    appNow = state;
    listeners.forEach((l) => l(state));
  });

async function mount(initial: Partial<EntryCompletionInput> = {}) {
  let props: EntryCompletionInput = { ...running, ...initial };
  const hook = await renderHook((p: EntryCompletionInput) => useEntryCompletionCard(p), { initialProps: props });
  return {
    result: hook.result,
    unmount: hook.unmount,
    update: async (next: Partial<EntryCompletionInput>) => {
      props = { ...props, ...next };
      await hook.rerender(props);
    },
  };
}

/** Mounted with e1 running, then e1 enriched, with the first read settled. */
async function withCard(found: EntryFindings | null = findings(), over: Partial<EntryCompletionInput> = {}) {
  loadFindings.mockResolvedValue(found);
  const hook = await mount(over);
  await hook.update(enriched(over));
  await flush();
  return hook;
}

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  jest.clearAllMocks();
  appNow = 'active';
  listeners = [];
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => appNow });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, listener) => {
    listeners.push(listener);
    return { remove: () => { listeners = listeners.filter((l) => l !== listener); } } as never;
  });
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  loadFindings = jest.fn();
});
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', originalCurrentState);
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('when the card appears', () => {
  it('shows nothing for an entry already enriched when Home mounted', async () => {
    const hook = await mount(enriched());
    expect(hook.result.current.card).toBeNull();
    expect(loadFindings).not.toHaveBeenCalled();
  });

  it('shows the card when an entry finishes, and reads what it found', async () => {
    const hook = await withCard();
    expect(loadFindings).toHaveBeenCalledWith('e1');
    expect(hook.result.current.card).toEqual({
      entryId: 'e1',
      summary: expect.objectContaining({ title: 'Your entry is ready', lines: ['1 person'] }),
    });
  });

  it('takes the finish from the live pipeline status too', async () => {
    loadFindings.mockResolvedValue(findings());
    const hook = await mount();
    await hook.update({ pipelineStatuses: { e1: { status: 'enriched', finishedAt: T0 - 1000 } } });
    await flush();
    expect(hook.result.current.card?.entryId).toBe('e1');
  });

  it('does nothing on the Firebase fallback', async () => {
    const hook = await mount({ enabled: false });
    await hook.update(enriched());
    expect(hook.result.current.card).toBeNull();
  });

  it('shows the title alone and reports a failed first read, with no entry id', async () => {
    const failure = new Error('boom');
    loadFindings.mockRejectedValue(failure);
    const hook = await mount();
    await hook.update(enriched());
    await flush();
    expect(hook.result.current.card?.summary.lines).toEqual(['Couldn’t load what it found']);
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, { tags: { flow: 'entryCompletionFindings' } });
  });

  it('goes away when the entry is gone', async () => {
    const hook = await withCard(null);
    expect(hook.result.current.card).toBeNull();
  });

  it('waits for the first read before it shows', async () => {
    const slow = deferred<EntryFindings | null>();
    loadFindings.mockReturnValue(slow.promise);
    const hook = await mount();
    await hook.update(enriched());
    expect(hook.result.current.card).toBeNull();
    await act(async () => slow.resolve(findings()));
    expect(hook.result.current.card?.entryId).toBe('e1');
  });

  it('never shows, buzzes or speaks for an imported or backdated entry', async () => {
    const hook = await withCard(findings({ fromTake: false }));
    expect(hook.result.current.card).toBeNull();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('makes no card, haptic or announcement for an entry finishing during a take', async () => {
    loadFindings.mockResolvedValue(findings());
    const hook = await mount({ takeInFlight: true });
    await hook.update(enriched());
    await flush();
    expect(hook.result.current.card).toBeNull();
    expect(loadFindings).not.toHaveBeenCalled();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
    await hook.update({ takeInFlight: false });
    expect(hook.result.current.card).toBeNull();
  });

  it('still finishes into a card across a data generation bump mid-take', async () => {
    loadFindings.mockResolvedValue(findings());
    const hook = await mount();
    await hook.update({ accountKey: 'u1#1' });
    await hook.update(enriched());
    await flush();
    expect(hook.result.current.card?.entryId).toBe('e1');
  });

  it('starts from nothing for another account', async () => {
    loadFindings.mockResolvedValue(findings());
    const hook = await mount();
    await hook.update({ accountKey: 'u2#0' });
    await hook.update(enriched());
    await flush();
    expect(hook.result.current.card).toBeNull();
  });
});

describe('reading again', () => {
  it('reads again when the prompt sync lands, single-flight with one trailing read', async () => {
    const hook = await withCard();
    const slow = deferred<EntryFindings | null>();
    loadFindings.mockReturnValue(slow.promise);
    await hook.update({ serverPrompts: [prompt('old'), prompt('n1')] });
    await hook.update({ serverPrompts: [prompt('old'), prompt('n2')] });
    await hook.update({ serverPrompts: [prompt('old'), prompt('n3')] });
    expect(loadFindings).toHaveBeenCalledTimes(2);
    loadFindings.mockResolvedValue(findings({ insightIds: ['i1'] }));
    await act(async () => slow.resolve(findings()));
    await flush();
    expect(loadFindings).toHaveBeenCalledTimes(3);
    expect(hook.result.current.card?.summary.lines).toEqual(['1 person', 'New insight', '1 new prompt below']);
  });

  it('reads again when the reflection arrives in the store', async () => {
    const hook = await withCard();
    await hook.update(enriched({ entries: [{ id: 'e1', status: 'enriched', analysis: { reflection: 'Rest.' } }] }));
    await flush();
    expect(loadFindings).toHaveBeenCalledTimes(2);
    expect(hook.result.current.card?.summary.lines).toContain('Reflection ready');
  });

  it('reads at the fallback offsets, and not after the window', async () => {
    await withCard();
    await advance(30_000);
    expect(loadFindings).toHaveBeenCalledTimes(2);
    await advance(45_000);
    expect(loadFindings).toHaveBeenCalledTimes(3);
    await advance(45_000);
    expect(loadFindings).toHaveBeenCalledTimes(4);
    await advance(600_000);
    expect(loadFindings).toHaveBeenCalledTimes(4);
  });

  it('never reads more than the cap for one card', async () => {
    const hook = await withCard();
    for (let i = 0; i < MAX_FETCHES + 3; i += 1) {
      await hook.update({ serverPrompts: [prompt(`p${i}`)] });
      await flush();
    }
    expect(loadFindings).toHaveBeenCalledTimes(MAX_FETCHES);
  });

  it('pauses in the background and reads once on return inside the window', async () => {
    await withCard();
    await appMoves('background');
    await advance(60_000);
    expect(loadFindings).toHaveBeenCalledTimes(1);
    await appMoves('active');
    await flush();
    expect(loadFindings).toHaveBeenCalledTimes(2);
  });

  it('does not read on return after the window has closed', async () => {
    const hook = await withCard();
    await appMoves('background');
    jest.setSystemTime(T0 + WATCH_WINDOW_MS + 60_000);
    await appMoves('active');
    await advance(0);
    expect(loadFindings).toHaveBeenCalledTimes(1);
    expect(hook.result.current.card?.summary.pendingLine).toBeNull();
  });

  it('makes no call after unmount', async () => {
    const hook = await withCard();
    await hook.unmount();
    await advance(WATCH_WINDOW_MS);
    expect(loadFindings).toHaveBeenCalledTimes(1);
  });

  it('reads nothing once the card is gone, and nothing after unmount', async () => {
    const hook = await withCard();
    const slow = deferred<EntryFindings | null>();
    loadFindings.mockReturnValue(slow.promise);
    await hook.update({ serverPrompts: [prompt('n1')] });
    await hook.update({ serverPrompts: [prompt('n2')] });
    await hook.unmount();
    await act(async () => slow.resolve(findings()));
    expect(loadFindings).toHaveBeenCalledTimes(2);

    const again = await withCard();
    await act(async () => again.result.current.dismiss());
    await again.update({ serverPrompts: [prompt('n3')] });
    expect(loadFindings).toHaveBeenCalledTimes(3);
  });

  it('drops a read for a card that has since been dismissed', async () => {
    const slow = deferred<EntryFindings | null>();
    loadFindings.mockReturnValue(slow.promise);
    const hook = await mount();
    await hook.update(enriched());
    await act(async () => hook.result.current.dismiss());
    await act(async () => slow.resolve(findings()));
    expect(hook.result.current.card).toBeNull();
  });

  it('reads once for a completion found after its window, and shows it closed', async () => {
    loadFindings.mockResolvedValue(findings());
    const hook = await mount();
    await hook.update({ pipelineStatuses: { e1: { status: 'enriched', finishedAt: T0 - 600_000 } } });
    await flush();
    expect(loadFindings).toHaveBeenCalledTimes(1);
    expect(hook.result.current.card?.summary).toMatchObject({ lines: ['1 person'], pendingLine: null });
  });

  it('starts no read in the background, queued or not, and reads once on return', async () => {
    const hook = await withCard();
    const slow = deferred<EntryFindings | null>();
    loadFindings.mockReturnValue(slow.promise);
    await hook.update({ serverPrompts: [prompt('n1')] });
    await hook.update({ serverPrompts: [prompt('n2')] });
    await appMoves('background');
    loadFindings.mockResolvedValue(findings());
    await act(async () => slow.resolve(findings()));
    expect(loadFindings).toHaveBeenCalledTimes(2);
    await hook.update({ serverPrompts: [prompt('n3')] });
    expect(loadFindings).toHaveBeenCalledTimes(2);
    await appMoves('active');
    await flush();
    expect(loadFindings).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['an empty result', (slow: ReturnType<typeof deferred<EntryFindings | null>>) => slow.resolve(null)],
    ['a failure', (slow: ReturnType<typeof deferred<EntryFindings | null>>) => slow.reject(new Error('late'))],
  ])('keeps %s from the last completion off a re-analysed entry\'s fresh card', async (_name, settle) => {
    const slow = deferred<EntryFindings | null>();
    loadFindings.mockReturnValueOnce(slow.promise).mockResolvedValue(findings({ insightIds: ['i1'] }));
    const hook = await mount();
    await hook.update(enriched());
    await advance(1000);
    await hook.update({ entries: [{ id: 'e1', status: 'analyzing' }] });
    await hook.update(enriched());
    await act(async () => settle(slow));
    await flush();
    expect(loadFindings).toHaveBeenCalledTimes(2);
    expect(hook.result.current.card?.summary.lines).toEqual(['1 person', 'New insight']);
  });

  it('starts over for a newer entry while an older read is out', async () => {
    const slow = deferred<EntryFindings | null>();
    loadFindings.mockReturnValueOnce(slow.promise).mockResolvedValue(findings({ entryId: 'e2' }));
    const hook = await mount({ entries: [{ id: 'e2', status: 'analyzing' }, { id: 'e1', status: 'analyzing' }] });
    await hook.update({ entries: [{ id: 'e2', status: 'analyzing' }, { id: 'e1', status: 'enriched' }] });
    await hook.update({ entries: [{ id: 'e2', status: 'enriched' }, { id: 'e1', status: 'enriched' }] });
    await flush();
    expect(loadFindings.mock.calls).toEqual([['e1'], ['e2']]);
    await act(async () => slow.resolve(findings()));
    expect(hook.result.current.card?.entryId).toBe('e2');
  });
});

describe('when the card goes away', () => {
  it('goes on dismiss', async () => {
    const hook = await withCard();
    await act(async () => hook.result.current.dismiss());
    expect(hook.result.current.card).toBeNull();
  });

  it('goes when its entry is opened another way, and not for another entry', async () => {
    const hook = await withCard();
    await act(async () => hook.result.current.dismissEntry('e9'));
    expect(hook.result.current.card?.entryId).toBe('e1');
    await act(async () => hook.result.current.dismissEntry('e1'));
    expect(hook.result.current.card).toBeNull();
  });

  it('goes when the next take starts', async () => {
    const hook = await withCard();
    await hook.update({ takeInFlight: true });
    expect(hook.result.current.card).toBeNull();
  });

  it('goes when the account changes', async () => {
    const hook = await withCard();
    await hook.update({ accountKey: 'u2#0' });
    expect(hook.result.current.card).toBeNull();
  });

  it('stays through a blur inside the window, and goes on a blur after being seen closed', async () => {
    const hook = await withCard();
    await hook.update({ isFocused: false });
    await hook.update({ isFocused: true });
    expect(hook.result.current.card).not.toBeNull();
    await advance(WATCH_WINDOW_MS);
    expect(hook.result.current.card?.summary.pendingLine).toBeNull();
    await hook.update({ isFocused: false });
    expect(hook.result.current.card).toBeNull();
  });
});

describe('haptic and announcements', () => {
  it('buzzes and speaks counts once, on a focused Home', async () => {
    const hook = await withCard(findings(), {});
    await hook.update({ serverPrompts: [prompt('old')] });
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
    expect(Haptics.notificationAsync).toHaveBeenCalledWith('success');
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Entry ready. 1 person noticed.');
  });

  it('says late items already present with the first announcement, not as an update', async () => {
    await withCard(findings({ reflection: 'Rest.' }));
    await advance(PHASE2_ANNOUNCE_DEBOUNCE_MS);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Entry ready. 1 person noticed. Reflection ready.');
  });

  it('survives a haptics failure', async () => {
    (Haptics.notificationAsync as jest.Mock).mockRejectedValueOnce(new Error('no engine'));
    await withCard();
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('stays silent when Home is not focused at completion, even after returning', async () => {
    const hook = await withCard(findings(), { isFocused: false });
    await hook.update({ isFocused: true, serverPrompts: [prompt('old'), prompt('n1')] });
    await flush();
    await advance(PHASE2_ANNOUNCE_DEBOUNCE_MS);
    expect(hook.result.current.card).not.toBeNull();
    expect(Haptics.notificationAsync).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('coalesces late items into one update, and never repeats one', async () => {
    const hook = await withCard();
    loadFindings.mockResolvedValue(findings({ insightIds: ['i1'] }));
    await hook.update({ serverPrompts: [prompt('old'), prompt('n1')] });
    await flush();
    await advance(1000);
    await hook.update({ serverPrompts: [prompt('old'), prompt('n1'), prompt('n2')] });
    await flush();
    await advance(PHASE2_ANNOUNCE_DEBOUNCE_MS);
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith('Entry update: a new insight, 2 new prompts.');
    await hook.update({ serverPrompts: [prompt('old'), prompt('n1'), prompt('n3')] });
    await flush();
    await advance(PHASE2_ANNOUNCE_DEBOUNCE_MS);
    expect(announce).toHaveBeenCalledTimes(2);
  });

  it('restarts the quiet period when another item joins a pending category', async () => {
    const hook = await withCard();
    await hook.update({ serverPrompts: [prompt('old'), prompt('n1')] });
    await flush();
    await advance(2500);
    await hook.update({ serverPrompts: [prompt('old'), prompt('n1'), prompt('n2')] });
    await flush();
    await advance(500);
    expect(announce).toHaveBeenCalledTimes(1);
    await advance(PHASE2_ANNOUNCE_DEBOUNCE_MS - 500);
    expect(announce).toHaveBeenCalledTimes(2);
    expect(announce).toHaveBeenLastCalledWith('Entry update: 2 new prompts.');
  });

  it('cancels a pending update when the card goes', async () => {
    const hook = await withCard();
    await hook.update({ serverPrompts: [prompt('old'), prompt('n1')] });
    await flush();
    await act(async () => hook.result.current.dismiss());
    await advance(PHASE2_ANNOUNCE_DEBOUNCE_MS);
    expect(announce).toHaveBeenCalledTimes(1);
  });
});
