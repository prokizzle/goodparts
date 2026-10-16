import React from 'react';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { DISMISS_FAILED, MERGE_FAILED, PersonMergeCandidateBanner } from '../PersonMergeCandidateBanner';
import { useJournalStore } from '../../../store/journalStore';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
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
    textOnPrimary: '#fff',
    errorText: '#a33',
    white: '#fff',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: () => unknown };
let identity = { uid: 'u1', epoch: 1 };
mockStore.getState = () => ({ sessionIdentity: () => identity });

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
let alertSpy: jest.SpyInstance;

function setState(over: Record<string, unknown> = {}) {
  state = {
    mentions,
    parts: [],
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

/** Presses a button of the confirmation Alert (0 = Cancel, 1 = destructive confirm). */
async function answerConfirm(index: 0 | 1) {
  const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
  await act(async () => {
    buttons[index].onPress?.();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  identity = { uid: 'u1', epoch: 1 };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  setState();
});

afterEach(() => alertSpy.mockRestore());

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

  it('asks before merging, because a merge cannot be undone', async () => {
    await render(<PersonMergeCandidateBanner />);
    await press('Same person: Mom and my mother');
    expect(alertSpy).toHaveBeenCalledWith(
      'Merge these people?',
      expect.stringContaining('can’t be undone'),
      expect.any(Array),
      { cancelable: true },
    );
    expect(state.mergePersons).not.toHaveBeenCalled();
  });

  it('merges the two people and retires the prompt once confirmed', async () => {
    await render(<PersonMergeCandidateBanner />);
    await press('Same person: Mom and my mother');
    await answerConfirm(1);
    expect(state.mergePersons).toHaveBeenCalledWith('a', 'b', 'u1');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'answered', 'u1');
  });

  it('does not merge when the confirmation is cancelled', async () => {
    await render(<PersonMergeCandidateBanner />);
    await press('Same person: Mom and my mother');
    await answerConfirm(0);
    expect(state.mergePersons).not.toHaveBeenCalled();
  });

  it('does not merge when the account changed while the confirmation was open', async () => {
    await render(<PersonMergeCandidateBanner />);
    await press('Same person: Mom and my mother');
    identity = { uid: 'u2', epoch: 2 };
    await answerConfirm(1);
    expect(state.mergePersons).not.toHaveBeenCalled();
  });

  it('neither retires the prompt nor reports when the account changes during the merge', async () => {
    const mergePersons = jest
      .fn()
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
      })
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
        throw new Error('boom');
      });
    setState({ mergePersons });
    await render(<PersonMergeCandidateBanner />);
    await press('Same person: Mom and my mother');
    await answerConfirm(1);
    expect(state.resolvePrompt).not.toHaveBeenCalled();

    identity = { uid: 'u1', epoch: 1 };
    alertSpy.mockClear();
    await press('Same person: Mom and my mother');
    await answerConfirm(1);
    expect(mergePersons).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(MERGE_FAILED)).toBeNull();
  });

  it('shows a failed merge inline, next to the buttons', async () => {
    setState({ mergePersons: jest.fn().mockRejectedValue(new Error('boom')) });
    await render(<PersonMergeCandidateBanner />);
    await press('Same person: Mom and my mother');
    await answerConfirm(1);
    expect(screen.getByText(MERGE_FAILED)).toBeTruthy();
    expect(alertSpy).toHaveBeenCalledTimes(1);
  });

  it('dismisses by retiring the prompt, without asking', async () => {
    await render(<PersonMergeCandidateBanner />);
    await press('Different people: Mom and my mother. You won’t be asked again.');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'dismissed', 'u1');
    expect(state.mergePersons).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('announces the dismissal as "Marked as different people" (GOO-1063)', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await render(<PersonMergeCandidateBanner />);
    await press('Different people: Mom and my mother. You won’t be asked again.');
    expect(announce).toHaveBeenCalledWith('Marked as different people');
    expect(announce).not.toHaveBeenCalledWith('Kept separate');
    announce.mockRestore();
  });

  it('shows a failed dismiss inline', async () => {
    setState({ resolvePrompt: jest.fn().mockRejectedValue(new Error('boom')) });
    await render(<PersonMergeCandidateBanner />);
    await press('Different people: Mom and my mother. You won’t be asked again.');
    expect(screen.getByText(DISMISS_FAILED)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('labels the dismissal as final (decision 024)', async () => {
    await render(<PersonMergeCandidateBanner />);
    expect(screen.getByText('Different people')).toBeTruthy();
    expect(screen.queryByText('Not now')).toBeNull();
  });

  it('asks whether they are the same person, not whether to merge (GOO-1063)', async () => {
    await render(<PersonMergeCandidateBanner />);
    expect(screen.getByRole('button', { name: 'Same person: Mom and my mother' })).toHaveTextContent('Same person');
    expect(
      screen.getByRole('button', { name: 'Different people: Mom and my mother. You won’t be asked again.' }),
    ).toHaveTextContent('Different people');
    expect(screen.queryByText('Merge')).toBeNull();
    expect(screen.queryByText('Keep separate')).toBeNull();
  });

  it('shows the reason a relationship-guard prompt carries (GOO-941)', async () => {
    setState({
      serverPrompts: [{ ...prompt, payload: { reason: 'Both are your mother.', source: 'relationship_guard' } }],
    });
    await render(<PersonMergeCandidateBanner />);
    expect(screen.getByText('Both are your mother.')).toBeTruthy();
  });

  it('hides "View all" when this is the only decision', async () => {
    await render(<PersonMergeCandidateBanner />);
    expect(screen.queryByText(/View all/)).toBeNull();
  });

  it('"View all N" opens the activity screen at the Needs you inbox', async () => {
    setState({
      mentions: [...mentions, { id: 'c', name: 'Dad' }, { id: 'd', name: 'my father' }],
      serverPrompts: [prompt, { ...prompt, id: 'dp2', targetId: 'c', targetId2: 'd' }],
    });
    await render(<PersonMergeCandidateBanner />);
    await fireEvent.press(screen.getByLabelText('View all 2 decisions that need you'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/activity', params: { focus: 'needs-you' } });
  });
});
