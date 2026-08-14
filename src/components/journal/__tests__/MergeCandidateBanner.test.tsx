import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { MergeCandidateBanner } from '../MergeCandidateBanner';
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

const MERGE = 'Merge The Critic and Inner Critic';
const DISMISS = 'Dismiss this suggestion';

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

beforeEach(() => {
  jest.clearAllMocks();
  setState();
});

/**
 * Presses inside an async `act` rather than leaving `fireEvent.press` bare, which is the
 * usual RTL form. Both handlers keep working after their first `await` — the merge only
 * reaches `resolvePrompt` once `mergeParts` has settled, and both land a `setBusy(null)` in
 * a `finally`. The async `act` drains those trailing microtasks while the act environment is
 * still open, so the late state update is not reported as an unwrapped one. Import `act`
 * from RTL, never from the deprecated renderer this file was migrated off (GOO-393).
 *
 * PersonMergeCandidateBanner.test.tsx is this file's twin and uses the same helper for the
 * same reason — change one, look at the other.
 */
async function press(label: string) {
  await act(async () => {
    await fireEvent.press(screen.getByLabelText(label));
  });
}

describe('MergeCandidateBanner', () => {
  it('renders nothing when there are no merge candidates', async () => {
    setState({ serverPrompts: [] });
    await render(<MergeCandidateBanner />);
    expect(screen.toJSON()).toBeNull();
  });

  it('shows the candidate and merges both parts with the suggested name', async () => {
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    expect(state.mergeParts).toHaveBeenCalledWith('a', 'b', 'The Critic');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'answered');
  });

  it('dismisses by retiring the prompt', async () => {
    await render(<MergeCandidateBanner />);
    await press(DISMISS);
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'dismissed');
    expect(state.mergeParts).not.toHaveBeenCalled();
  });
});
