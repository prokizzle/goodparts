import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { MergeCandidateBanner } from '../MergeCandidateBanner';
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

const primary = { id: 'a', name: 'The Critic' };
const secondary = { id: 'b', name: 'Inner Critic' };
const disambiguate = {
  id: 'dp1',
  type: 'disambiguate',
  text: '',
  targetKind: 'part',
  targetId: 'a',
  targetId2: 'b',
  payload: { suggestedName: 'The Critic' },
  priority: 0,
};

let state: Record<string, unknown>;

function setState(over: Record<string, unknown> = {}) {
  state = {
    parts: [primary, secondary],
    serverPrompts: [disambiguate],
    mergeParts: jest.fn().mockResolvedValue(undefined),
    resolvePrompt: jest.fn().mockResolvedValue(undefined),
    getUndoableMerge: jest.fn().mockResolvedValue(null),
    undoMerge: jest.fn().mockResolvedValue(undefined),
    ...over,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
}

async function render() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<MergeCandidateBanner />);
  });
  return renderer;
}

beforeEach(() => {
  jest.clearAllMocks();
  setState();
});

describe('MergeCandidateBanner', () => {
  it('renders nothing when there are no merge candidates', async () => {
    setState({ serverPrompts: [] });
    const renderer = await render();
    expect(renderer.toJSON()).toBeNull();
  });

  it('shows the candidate and merges both parts with the suggested name', async () => {
    const renderer = await render();
    const btn = renderer.root.findByProps({ accessibilityLabel: 'Merge The Critic and Inner Critic' });
    await act(async () => {
      await btn.props.onPress();
    });
    expect(state.mergeParts).toHaveBeenCalledWith('a', 'b', 'The Critic');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'answered');
  });

  it('dismisses by retiring the prompt', async () => {
    const renderer = await render();
    const btn = renderer.root.findByProps({ accessibilityLabel: 'Dismiss this suggestion' });
    await act(async () => {
      await btn.props.onPress();
    });
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'dismissed');
    expect(state.mergeParts).not.toHaveBeenCalled();
  });
});
