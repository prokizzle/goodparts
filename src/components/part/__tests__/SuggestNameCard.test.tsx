import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { MERGE_FAILED, NAME_TAKEN, RENAME_FAILED, SuggestNameCard } from '../SuggestNameCard';
import { useJournalStore } from '../../../store/journalStore';

jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../supabase/config', () => ({ USE_SUPABASE: true }));
const mockBack = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack }) }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    surface: '#e3ddd4',
    surfaceCard: '#fff',
    hairline: '#eee',
    primary: '#3f5038',
    textPrimary: '#222',
    textSecondary: '#555',
    textMuted: '#999',
    errorText: '#a33',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});

const mockStore = useJournalStore as unknown as jest.Mock & { getState: () => unknown };
let identity = { uid: 'u1', epoch: 1 };
mockStore.getState = () => ({ sessionIdentity: () => identity });
let state: Record<string, jest.Mock>;
let alertSpy: jest.SpyInstance;

function setState(over: Record<string, jest.Mock> = {}) {
  state = {
    suggestPartNames: jest.fn().mockResolvedValue({
      source: 'llm',
      suggestions: [{ name: 'The Planner' }, { name: 'The Worrier' }],
    }),
    renamePart: jest.fn().mockResolvedValue({ collision: false }),
    mergeParts: jest.fn().mockResolvedValue(undefined),
    ...over,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
}

async function pressAsync(label: string) {
  await act(async () => {
    await fireEvent.press(screen.getByLabelText(label));
  });
}

async function renderReady() {
  await render(<SuggestNameCard partId="p1" partName="Old name" entryCount={3} />);
  await pressAsync('Suggest a name for this part');
}

beforeEach(() => {
  jest.clearAllMocks();
  identity = { uid: 'u1', epoch: 1 };
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  setState();
});

afterEach(() => alertSpy.mockRestore());

describe('SuggestNameCard', () => {
  it('points a part with no entries at the screen’s Reflect button', async () => {
    await render(<SuggestNameCard partId="p1" partName="Old name" entryCount={0} />);
    expect(screen.getByText('Reflect on this part to get naming suggestions.')).toBeTruthy();
  });

  it('shows skeleton chips, announced once, while names load', async () => {
    let resolve: (v: unknown) => void = () => {};
    setState({ suggestPartNames: jest.fn(() => new Promise((r) => { resolve = r; })) });
    await render(<SuggestNameCard partId="p1" partName="Old name" entryCount={3} />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Suggest a name for this part'));
    });
    expect(screen.getByLabelText('Finding names')).toBeTruthy();
    // Settle the request so the card's 15s timeout timer is cleared, not leaked.
    await act(async () => {
      resolve({ source: 'insufficient', suggestions: [] });
    });
  });

  it('renders the suggestions as chips', async () => {
    await renderReady();
    expect(screen.getByLabelText('Rename this part to The Planner')).toBeTruthy();
  });

  it('shows a failed rename inline, under the chips, and keeps them tappable', async () => {
    setState({ renamePart: jest.fn().mockRejectedValue(new Error('boom')) });
    await renderReady();
    await pressAsync('Rename this part to The Planner');
    expect(screen.getByText(RENAME_FAILED)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Rename this part to The Worrier')).toBeTruthy();
  });

  it('says inline when the name is taken and no merge target is known', async () => {
    setState({ renamePart: jest.fn().mockResolvedValue({ collision: true, collisionPartId: null }) });
    await renderReady();
    await pressAsync('Rename this part to The Planner');
    expect(screen.getByText(NAME_TAKEN)).toBeTruthy();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('shows a failed merge inline after the user confirms it', async () => {
    setState({
      renamePart: jest.fn().mockResolvedValue({ collision: true, collisionPartId: 'p2' }),
      mergeParts: jest.fn().mockRejectedValue(new Error('boom')),
    });
    await renderReady();
    await pressAsync('Rename this part to The Planner');
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons[1].onPress?.();
    });
    expect(state.mergeParts).toHaveBeenCalledWith('p2', 'p1', 'The Planner');
    expect(screen.getByText(MERGE_FAILED)).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('merges and leaves when the collision is confirmed in the same session', async () => {
    setState({ renamePart: jest.fn().mockResolvedValue({ collision: true, collisionPartId: 'p2' }) });
    await renderReady();
    await pressAsync('Rename this part to The Planner');
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons[1].onPress?.();
    });
    expect(state.mergeParts).toHaveBeenCalledWith('p2', 'p1', 'The Planner');
    expect(mockBack).toHaveBeenCalled();
  });

  it('does not merge when the account changed while the collision alert was open', async () => {
    setState({ renamePart: jest.fn().mockResolvedValue({ collision: true, collisionPartId: 'p2' }) });
    await renderReady();
    await pressAsync('Rename this part to The Planner');
    identity = { uid: 'u2', epoch: 2 };
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      buttons[1].onPress?.();
    });
    expect(state.mergeParts).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    // The lock was released, so the chips are tappable again.
    expect(screen.getByLabelText('Rename this part to The Worrier').props.accessibilityState?.disabled).not.toBe(true);
  });

  it('neither navigates nor reports when the account changes during the merge', async () => {
    const mergeParts = jest
      .fn()
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
      })
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
        throw new Error('boom');
      });
    setState({
      renamePart: jest.fn().mockResolvedValue({ collision: true, collisionPartId: 'p2' }),
      mergeParts,
    });
    await renderReady();
    for (let call = 0; call < 2; call++) {
      identity = { uid: 'u1', epoch: 1 };
      await pressAsync('Rename this part to The Planner');
      const buttons = alertSpy.mock.calls[call][2] as AlertButton[];
      await act(async () => {
        buttons[1].onPress?.();
      });
    }
    expect(mergeParts).toHaveBeenCalledTimes(2);
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.queryByText(MERGE_FAILED)).toBeNull();
  });

  it('drops a rename result or failure that lands on a different account', async () => {
    const renamePart = jest
      .fn()
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
        return { collision: true, collisionPartId: 'p2' };
      })
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
        throw new Error('boom');
      });
    setState({ renamePart });
    await renderReady();
    await pressAsync('Rename this part to The Planner');
    expect(alertSpy).not.toHaveBeenCalled();

    identity = { uid: 'u1', epoch: 1 };
    await pressAsync('Rename this part to The Planner');
    expect(renamePart).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(RENAME_FAILED)).toBeNull();
  });

  it('clears the inline error when the suggestions are dismissed', async () => {
    setState({ renamePart: jest.fn().mockRejectedValue(new Error('boom')) });
    await renderReady();
    await pressAsync('Rename this part to The Planner');
    await pressAsync('Dismiss suggestions');
    expect(screen.queryByText(RENAME_FAILED)).toBeNull();
  });
});
