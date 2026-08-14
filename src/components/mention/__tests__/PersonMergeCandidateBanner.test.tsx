import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { PersonMergeCandidateBanner } from '../PersonMergeCandidateBanner';
import { useJournalStore } from '../../../store/journalStore';

jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  // The real makeTypography over the mock palette is the honest mock: the
  // component reads `type` for themed variants, and hand-writing them would
  // drift from the factory (GOO-435).
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    surfaceCard: '#fff',
    accent: '#c4956a',
    accentDeep: '#a97b52',
    textPrimary: '#222',
    textSecondary: '#555',
    textMuted: '#999',
    white: '#fff',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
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

/**
 * Both handlers await the store call before the next one, and settle `busy` back to null
 * after that — continuations that land in later microtasks. Pressing inside an async `act`
 * flushes them while React is still recording updates, so the second call (`resolvePrompt`)
 * has actually happened by the time we assert and the trailing `setBusy(null)` doesn't
 * escape as an unwrapped update. Import `act` from RTL, never from the deprecated renderer
 * this file was migrated off (GOO-393).
 *
 * MergeCandidateBanner.test.tsx is this file's twin and uses the same helper for the same
 * reason — change one, look at the other.
 */
async function press(label: string) {
  await act(async () => {
    await fireEvent.press(screen.getByLabelText(label));
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  setState();
});

describe('PersonMergeCandidateBanner', () => {
  it('renders nothing when there are no person merge candidates', async () => {
    setState({ serverPrompts: [] });
    await render(<PersonMergeCandidateBanner />);
    expect(screen.toJSON()).toBeNull();
  });

  it('ignores a part disambiguate prompt (wrong targetKind)', async () => {
    setState({ serverPrompts: [{ ...prompt, targetKind: 'part' }] });
    await render(<PersonMergeCandidateBanner />);
    expect(screen.toJSON()).toBeNull();
  });

  it('merges the two people and retires the prompt', async () => {
    await render(<PersonMergeCandidateBanner />);
    await press('Merge Mom and my mother');
    expect(state.mergePersons).toHaveBeenCalledWith('a', 'b');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'answered');
  });

  it('dismisses by retiring the prompt', async () => {
    await render(<PersonMergeCandidateBanner />);
    await press('Dismiss this suggestion');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'dismissed');
    expect(state.mergePersons).not.toHaveBeenCalled();
  });
});
