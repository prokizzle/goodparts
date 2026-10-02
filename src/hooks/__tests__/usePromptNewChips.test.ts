import { AppState, type AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { usePromptNewChips, type PromptNewChipsInput } from '../usePromptNewChips';
import type { NoveltyPrompt } from '../../components/journal/entryCompletion/promptNovelty';

const prompt = (id: string, text = `Question ${id}`): NoveltyPrompt => ({
  id, type: 'gap_fill', text, targetKind: null, targetId: null, targetId2: null,
});

const BASE: PromptNewChipsInput = {
  enabled: true,
  isFocused: true,
  loaded: true,
  serverPrompts: [prompt('a'), prompt('b')],
  accountKey: 'u1#0',
};

async function mount(initial: Partial<PromptNewChipsInput> = {}) {
  let props = { ...BASE, ...initial };
  const hook = await renderHook((p: PromptNewChipsInput) => usePromptNewChips(p), { initialProps: props });
  return {
    ids: () => [...hook.result.current],
    update: async (next: Partial<PromptNewChipsInput>) => {
      props = { ...props, ...next };
      await hook.rerender(props);
    },
  };
}

const originalCurrentState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!;
let appNow: AppStateStatus;
let listeners: ((state: AppStateStatus) => void)[];
const appMoves = (state: AppStateStatus) =>
  act(async () => {
    appNow = state;
    for (const l of listeners) l(state);
  });

beforeEach(() => {
  appNow = 'active';
  listeners = [];
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => appNow });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, listener) => {
    listeners.push(listener);
    return { remove: () => { listeners = listeners.filter((l) => l !== listener); } } as never;
  });
});
afterEach(() => {
  Object.defineProperty(AppState, 'currentState', originalCurrentState);
  jest.restoreAllMocks();
});

describe('usePromptNewChips', () => {
  it('marks nothing on the first view after a load', async () => {
    const hook = await mount();
    expect(hook.ids()).toEqual([]);
  });

  it('marks a prompt that arrives while Home is open, but not one re-inserted with the same question', async () => {
    const hook = await mount();
    await hook.update({ serverPrompts: [prompt('a2', 'Question a'), prompt('c'), prompt('b')] });
    expect(hook.ids()).toEqual(['c']);
  });

  it('clears the mark once Home has been left', async () => {
    const hook = await mount();
    await hook.update({ serverPrompts: [prompt('a'), prompt('c')] });
    await hook.update({ isFocused: false });
    await hook.update({ isFocused: true });
    expect(hook.ids()).toEqual([]);
  });

  it('clears the mark once the app has gone to the background on Home', async () => {
    const hook = await mount();
    await hook.update({ serverPrompts: [prompt('a'), prompt('c')] });
    expect(hook.ids()).toEqual(['c']);
    await appMoves('background');
    await appMoves('active');
    expect(hook.ids()).toEqual([]);
  });

  it('marks a prompt that arrived while Home was away', async () => {
    const hook = await mount();
    await hook.update({ isFocused: false });
    await hook.update({ serverPrompts: [prompt('a'), prompt('d')] });
    await hook.update({ isFocused: true });
    expect(hook.ids()).toEqual(['d']);
  });

  it('waits for a load and a focused Home before it seeds', async () => {
    const hook = await mount({ loaded: false, isFocused: false });
    await hook.update({ isFocused: true });
    await hook.update({ isFocused: false });
    expect(hook.ids()).toEqual([]);
    await hook.update({ loaded: true, isFocused: true, serverPrompts: [prompt('a'), prompt('e')] });
    expect(hook.ids()).toEqual([]);
  });

  it('starts over when the account changes', async () => {
    const hook = await mount();
    await hook.update({ accountKey: 'u2#0', serverPrompts: [prompt('x')] });
    expect(hook.ids()).toEqual([]);
    await hook.update({ serverPrompts: [prompt('x'), prompt('y')] });
    expect(hook.ids()).toEqual(['y']);
  });

  it('marks nothing on the Firebase fallback', async () => {
    const hook = await mount({ enabled: false });
    await hook.update({ serverPrompts: [prompt('z')] });
    expect(hook.ids()).toEqual([]);
  });
});
