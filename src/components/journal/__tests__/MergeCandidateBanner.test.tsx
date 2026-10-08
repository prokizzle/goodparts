import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import {
  DISMISS_FAILED_MESSAGE,
  MERGE_FAILED_MESSAGE,
  MergeCandidateBanner,
} from '../MergeCandidateBanner';
import { useJournalStore } from '../../../store/journalStore';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';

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
jest.mock('../../consent/CollectionConsentNote', () => ({
  CollectionConsentNoteAuto: () => {
    const { Text } = require('react-native');
    return <Text>collection note</Text>;
  },
}));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: () => unknown };
let identity = { uid: 'u1', epoch: 1 };
mockStore.getState = () => ({ sessionIdentity: () => identity });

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
const DISMISS = 'Keep separate: The Critic and Inner Critic. You won’t be asked again.';

let state: Record<string, unknown>;
let alertSpy: jest.SpyInstance;

function setState(over: Record<string, unknown> = {}) {
  state = {
    parts: [primary, secondary],
    mentions: [],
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
  identity = { uid: 'u1', epoch: 1 };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  setState();
});

afterEach(() => alertSpy.mockRestore());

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

/** Presses a button of the confirmation Alert (0 = Cancel, 1 = destructive confirm). */
async function answerConfirm(index: 0 | 1) {
  const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
  await act(async () => {
    buttons[index].onPress?.();
  });
}

describe('MergeCandidateBanner', () => {
  // GOO-918: a named merge needs the collection grant. The refusal is expected, not a fault: it is
  // not reported, it says nothing was sent, and the note beside it offers the switch.
  it.each(['missing', 'unknown'] as const)('explains a merge refused for the grant (%s) and offers the switch', async (status) => {
    const refusal = new CollectionGrantRequiredError(status);
    setState({ mergeParts: jest.fn().mockRejectedValue(refusal) });
    await render(<MergeCandidateBanner />);
    expect(screen.queryByText('collection note')).toBeNull();
    await press(MERGE);
    await answerConfirm(1);
    expect(screen.getByText(refusal.message)).toBeTruthy();
    expect(screen.queryByText(MERGE_FAILED_MESSAGE)).toBeNull();
    expect(screen.getByText('collection note')).toBeTruthy();
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(state.resolvePrompt).not.toHaveBeenCalled();
  });

  it('drops the note when a later merge fails for another reason', async () => {
    const mergeParts = jest
      .fn()
      .mockRejectedValueOnce(new CollectionGrantRequiredError('missing'))
      .mockRejectedValueOnce(new Error('rpc'));
    setState({ mergeParts });
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    await answerConfirm(1);
    alertSpy.mockClear();
    await press(MERGE);
    await answerConfirm(1);
    expect(screen.queryByText('collection note')).toBeNull();
    expect(screen.getByText(MERGE_FAILED_MESSAGE)).toBeTruthy();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when there are no merge candidates', async () => {
    setState({ serverPrompts: [] });
    await render(<MergeCandidateBanner />);
    expect(screen.toJSON()).toBeNull();
  });

  it('asks destructively before merging, because a merge folds two parts', async () => {
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    expect(alertSpy).toHaveBeenCalledWith('Merge parts?', expect.any(String), expect.any(Array), {
      cancelable: true,
    });
    expect((alertSpy.mock.calls[0][2] as AlertButton[])[1]).toMatchObject({ text: 'Merge', style: 'destructive' });
    expect(state.mergeParts).not.toHaveBeenCalled();
  });

  it('merges both parts with the suggested name once confirmed', async () => {
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    await answerConfirm(1);
    expect(state.mergeParts).toHaveBeenCalledWith('a', 'b', 'The Critic', 'u1');
    expect(state.resolvePrompt).toHaveBeenCalledWith('dp1', 'answered', 'u1');
  });

  it('does not merge when the confirmation is cancelled', async () => {
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    await answerConfirm(0);
    expect(state.mergeParts).not.toHaveBeenCalled();
  });

  it('does not merge when the account changed while the confirmation was open', async () => {
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    identity = { uid: 'u2', epoch: 2 };
    await answerConfirm(1);
    expect(state.mergeParts).not.toHaveBeenCalled();
  });

  it('neither retires the prompt nor reports when the account changes during the merge', async () => {
    const mergeParts = jest.fn().mockImplementationOnce(async () => {
      identity = { uid: 'u2', epoch: 2 };
    });
    setState({ mergeParts });
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    await answerConfirm(1);
    expect(state.resolvePrompt).not.toHaveBeenCalled();

    identity = { uid: 'u1', epoch: 1 };
    alertSpy.mockClear();
    mergeParts.mockImplementationOnce(async () => {
      identity = { uid: 'u2', epoch: 2 };
      throw new Error('boom');
    });
    await press(MERGE);
    await answerConfirm(1);
    expect(screen.queryByText(MERGE_FAILED_MESSAGE)).toBeNull();
  });

  it('shows a failed merge inline next to the actions, not as a second alert', async () => {
    const failure = new Error('boom');
    setState({ mergeParts: jest.fn().mockRejectedValue(failure) });
    await render(<MergeCandidateBanner />);
    expect(screen.queryByText(MERGE_FAILED_MESSAGE)).toBeNull();
    await press(MERGE);
    await answerConfirm(1);
    expect(screen.getByText(MERGE_FAILED_MESSAGE)).toBeTruthy();
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).toHaveBeenCalledWith(failure);
    expect(state.resolvePrompt).not.toHaveBeenCalled();
  });

  it('silently ignores an expected session mismatch from a merge', async () => {
    setState({ mergeParts: jest.fn().mockRejectedValue(new Error('session_mismatch [code=28000]')) });
    await render(<MergeCandidateBanner />);
    await press(MERGE);
    await answerConfirm(1);
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(screen.queryByText(MERGE_FAILED_MESSAGE)).toBeNull();
  });

  it('shows a failed dismiss inline and clears it when the user tries again', async () => {
    const resolvePrompt = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
    setState({ resolvePrompt });
    await render(<MergeCandidateBanner />);
    await press(DISMISS);
    expect(screen.getByText(DISMISS_FAILED_MESSAGE)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
    await press(DISMISS);
    expect(screen.queryByText(DISMISS_FAILED_MESSAGE)).toBeNull();
    expect(resolvePrompt).toHaveBeenCalledTimes(2);
  });

  it('binds dismissal to the account that offered the prompt', async () => {
    const failure = new Error('offline');
    const resolvePrompt = jest.fn().mockImplementation(async () => {
      identity = { uid: 'u2', epoch: 2 };
      throw failure;
    });
    setState({ resolvePrompt });
    await render(<MergeCandidateBanner />);

    await press(DISMISS);

    expect(resolvePrompt).toHaveBeenCalledWith('dp1', 'dismissed', 'u1');
    expect(screen.queryByText(DISMISS_FAILED_MESSAGE)).toBeNull();
  });

  it('silently ignores an expected session mismatch from dismissal', async () => {
    setState({ resolvePrompt: jest.fn().mockRejectedValue(new Error('session_mismatch')) });
    await render(<MergeCandidateBanner />);
    await press(DISMISS);
    expect(Sentry.captureException).not.toHaveBeenCalled();
    expect(screen.queryByText(DISMISS_FAILED_MESSAGE)).toBeNull();
  });

  it('labels the dismissal as final, because a kept-separate pair is never asked again (decision 024)', async () => {
    await render(<MergeCandidateBanner />);
    expect(screen.getByText('Keep separate')).toBeTruthy();
    expect(screen.queryByText('Not now')).toBeNull();
  });

  it('shows the model’s reason when the payload has one (GOO-941)', async () => {
    setState({ serverPrompts: [{ ...disambiguate, payload: { reason: 'Both step in when you feel judged.' } }] });
    await render(<MergeCandidateBanner />);
    expect(screen.getByText('Both step in when you feel judged.')).toBeTruthy();
  });

  it('renders as before when there is no reason or no payload at all', async () => {
    setState({ serverPrompts: [{ ...disambiguate, payload: null }] });
    await render(<MergeCandidateBanner />);
    expect(screen.getByText(/The Critic/)).toBeTruthy();
    expect(screen.queryByText(/judged/)).toBeNull();
  });

  it('hides "View all" when this is the only decision', async () => {
    await render(<MergeCandidateBanner />);
    expect(screen.queryByText(/View all/)).toBeNull();
  });

  it('"View all N" opens the activity screen at the Needs you inbox', async () => {
    const rename = { ...disambiguate, id: 'rn', type: 'rename', targetId2: null, payload: { suggestedName: 'The Judge' } };
    setState({ serverPrompts: [disambiguate, rename] });
    await render(<MergeCandidateBanner />);
    expect(screen.getByText('View all 2')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('View all 2 decisions that need you'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/activity', params: { focus: 'needs-you' } });
  });
});
