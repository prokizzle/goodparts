import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { PersonMergeCandidateBanner } from '../PersonMergeCandidateBanner';
import { useJournalStore } from '../../../store/journalStore';

jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: {
      surfaceCard: '#fff',
      accent: '#c4956a',
      accentDeep: '#a97b52',
      textPrimary: '#222',
      textSecondary: '#555',
      textMuted: '#999',
      white: '#fff',
    },
  }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const mockStore = useJournalStore as unknown as jest.Mock;

const mentions = [{ id: 'a', name: 'Mom' }, { id: 'b', name: 'my mother' }];
const prompt = {
  id: 'dp1',
  type: 'disambiguate',
  text: '',
  targetKind: 'person',
  targetId: 'a',
  targetId2: 'b',
  payload: null,
  priority: 0,
};

let state: Record<string, unknown>;

function setState(over: Record<string, unknown> = {}) {
  state = {
    mentions,
    serverPrompts: [prompt],
    mergePersons: jest.fn().mockResolvedValue(undefined),
    resolvePrompt: jest.fn().mockResolvedValue(undefined),
    ...over,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
}

async function render() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<PersonMergeCandidateBanner />);
  });
  return renderer;
}

beforeEach(() => {
  jest.clearAllMocks();
  setState();
});

describe('PersonMergeCandidateBanner', () => {
  it('renders nothing when there are no person merge candidates', async () => {
    setState({ serverPrompts: [] });
    const renderer = await render();
    expect(renderer.toJSON()).toBeNull();
  });

  it('ignores a part disambiguate prompt (wrong targetKind)', async () => {
    setState({ serverPrompts: [{ ...prompt, targetKind: 'part' }] });
    const renderer = await render();
    expect(renderer.toJSON()).toBeNull();
  });

  it('merges the two people and retires the prompt', async () => {
    const renderer = await render();
    const btn = renderer.root.findByProps({ accessibilityLabel: 'Merge Mom and my mother' });
    await act(async () => {
      await btn.props.onPress();
    });
    expect(state.mergePersons).toHaveBeenCalledWith('a', 'b');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'answered');
  });

  it('dismisses by retiring the prompt', async () => {
    const renderer = await render();
    const btn = renderer.root.findByProps({ accessibilityLabel: 'Dismiss this suggestion' });
    await act(async () => {
      await btn.props.onPress();
    });
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'dismissed');
    expect(state.mergePersons).not.toHaveBeenCalled();
  });
});
