import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import ManagePart from '../../../../app/settings/part/[id]';
import { useJournalStore } from '../../../store/journalStore';
import { accountDataKey, useResetOnAccountChange } from '../../../hooks/useResetOnAccountChange';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';
import { CONSENT_ROW_LABEL } from '../../consent/consentToggleCopy';

const mockBack = jest.fn();
let mockIdentity = { uid: 'u1', epoch: 1 };
jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ id: 'a' }),
  useRouter: () => ({ back: mockBack }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../../hooks/useResetOnAccountChange', () => ({
  ...jest.requireActual('../../../hooks/useResetOnAccountChange'),
  useResetOnAccountChange: jest.fn(),
}));
jest.mock('../../../supabase/journal', () => ({ loadParts: jest.fn(() => new Promise(() => {})) }));
jest.mock('../../../store/journalStore', () => {
  const store = jest.fn() as jest.Mock & { getState: () => unknown };
  store.getState = () => ({ sessionIdentity: () => mockIdentity });
  return { useJournalStore: store };
});
// GOO-918: the collection gate, as the screen sees it. Granted unless a test says otherwise.
const mockGate: {
  status: 'granted' | 'missing' | 'unknown' | 'checking';
  check: jest.Mock;
  grant: jest.Mock;
  granting: boolean;
  grantFailed: boolean;
} = {
  status: 'granted',
  check: jest.fn(async () => mockGate.status),
  grant: jest.fn(async () => true),
  granting: false,
  grantFailed: false,
};
jest.mock('../../../hooks/useCollectionGrant', () => ({ useCollectionGrant: () => mockGate }));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});

const mockStore = useJournalStore as unknown as jest.Mock;
const a = { id: 'a', name: 'The Planner', roleCategory: 'manager' };
const b = { id: 'b', name: 'The Organizer', roleCategory: 'manager' };

let actions: Record<string, jest.Mock>;

function setup(parts: unknown[], loadPart: jest.Mock = jest.fn()) {
  actions = {
    loadPart,
    renamePart: jest.fn(),
    deletePart: jest.fn(),
    mergeParts: jest.fn().mockResolvedValue(undefined),
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({ parts, uid: 'u1', accountDataGeneration: 0, ...actions }),
  );
}

const buttonsOf = (spy: jest.SpyInstance, call = 0) => spy.mock.calls[call][2] as AlertButton[];

beforeEach(() => {
  jest.clearAllMocks();
  mockIdentity = { uid: 'u1', epoch: 1 };
  mockGate.status = 'granted';
});

describe('ManagePart without the collection grant (GOO-918)', () => {
  it('shows the inline note with the collection switch, and turning it on grants', async () => {
    mockGate.status = 'missing';
    setup([a, b]);
    await render(<ManagePart />);
    await waitFor(() => expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy());
    await fireEvent(screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection }), 'valueChange', true);
    expect(mockGate.grant).toHaveBeenCalledTimes(1);
  });

  it('keeps the typed name and shows no failure line when the rename is refused for the grant', async () => {
    setup([a, b]);
    actions.renamePart.mockRejectedValue(new CollectionGrantRequiredError('missing'));
    await render(<ManagePart />);
    await fireEvent.changeText(screen.getByLabelText('Part name'), 'The Dreamer');
    await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(actions.renamePart).toHaveBeenCalled());
    expect(screen.queryByText('Could not rename this part. Please try again.')).toBeNull();
    expect(screen.getByDisplayValue('The Dreamer')).toBeTruthy();
  });

  it('shows no failure line when a named merge is refused for the grant', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b]);
    actions.renamePart.mockResolvedValue({ collision: true, collisionPartId: 'b' });
    actions.mergeParts.mockRejectedValue(new CollectionGrantRequiredError('missing'));
    await render(<ManagePart />);
    await fireEvent.changeText(screen.getByLabelText('Part name'), 'The Organizer');
    await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());
    expect(actions.mergeParts).toHaveBeenCalled();
    expect(screen.queryByText('Could not merge these parts. Please try again.')).toBeNull();
    spy.mockRestore();
  });
});

describe('ManagePart', () => {
  it('shows a skeleton loading region, not a spinner, while the part loads', async () => {
    setup([], jest.fn(() => new Promise(() => {})));
    await render(<ManagePart />);
    expect(screen.getByLabelText(/Loading/i)).toBeTruthy();
  });

  it('offers Retry when loading the part fails, and loads it on retry', async () => {
    const loadPart = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(a);
    setup([], loadPart);
    await render(<ManagePart />);

    await waitFor(() => expect(screen.getByText(/Couldn’t load this part/)).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(screen.getByDisplayValue('The Planner')).toBeTruthy());
    expect(loadPart).toHaveBeenCalledTimes(2);
  });

  it('restarts a pending lookup for the new account when the account changes', async () => {
    const loadPart = jest.fn()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(a);
    setup([], loadPart);
    await render(<ManagePart />);
    expect(loadPart).toHaveBeenCalledTimes(1);

    const calls = (useResetOnAccountChange as jest.Mock).mock.calls;
    // Keyed on the data generation as well as the uid, so a merge landing under the same uid
    // restarts the lookup too (GOO-523).
    expect(calls[calls.length - 1][0]).toBe(accountDataKey('u1', 0));
    const reset = calls[calls.length - 1][1] as () => void;
    await act(async () => reset());

    await waitFor(() => expect(screen.getByDisplayValue('The Planner')).toBeTruthy());
    expect(loadPart).toHaveBeenCalledTimes(2);
  });

  it('says the part is missing when the lookup finds nothing', async () => {
    setup([b], jest.fn().mockResolvedValue(null));
    await render(<ManagePart />);
    await waitFor(() => expect(screen.getByText('Part not found')).toBeTruthy());
  });

  it('confirms a rename-collision merge destructively', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b]);
    actions.renamePart.mockResolvedValue({ collision: true, collisionPartId: 'b' });
    await render(<ManagePart />);

    await fireEvent.changeText(screen.getByLabelText('Part name'), 'The Organizer');
    await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(spy).toHaveBeenCalled());

    expect(buttonsOf(spy)[1]).toEqual(expect.objectContaining({ text: 'Merge', style: 'destructive' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());
    await waitFor(() => expect(actions.mergeParts).toHaveBeenCalledWith('b', 'a', 'The Organizer'));
    expect(mockBack).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('shows a failed rename inline under Save', async () => {
    setup([a, b]);
    actions.renamePart.mockRejectedValue(new Error('rpc'));
    await render(<ManagePart />);

    await fireEvent.changeText(screen.getByLabelText('Part name'), 'The Dreamer');
    await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => expect(screen.getByText('Could not rename this part. Please try again.')).toBeTruthy());
  });

  it('confirms a picker merge destructively and reports failure inside the picker', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b]);
    actions.mergeParts.mockRejectedValue(new Error('rpc'));
    await render(<ManagePart />);

    await fireEvent.press(screen.getByRole('button', { name: /Merge another part/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Merge The Organizer into The Planner' }));

    expect(buttonsOf(spy)[1]).toEqual(expect.objectContaining({ text: 'Merge', style: 'destructive' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());
    await waitFor(() => expect(screen.getByText('Could not merge these parts. Please try again.')).toBeTruthy());
    spy.mockRestore();
  });

  it('shows a failed delete inline', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b]);
    actions.deletePart.mockRejectedValue(new Error('rpc'));
    await render(<ManagePart />);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete this part' }));
    expect(buttonsOf(spy)[1]).toEqual(expect.objectContaining({ text: 'Delete', style: 'destructive' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());

    await waitFor(() => expect(screen.getByText('Could not delete this part. Please try again.')).toBeTruthy());
    expect(mockBack).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('deletes and leaves when the confirm is answered in the same session', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b]);
    actions.deletePart.mockResolvedValue(undefined);
    await render(<ManagePart />);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete this part' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());

    expect(actions.deletePart).toHaveBeenCalledWith('a');
    expect(mockBack).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('does not delete when the session changed while the confirm was open', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b]);
    await render(<ManagePart />);

    await fireEvent.press(screen.getByRole('button', { name: 'Delete this part' }));
    mockIdentity = { uid: 'u2', epoch: 2 };
    await act(async () => buttonsOf(spy)[1].onPress?.());

    expect(actions.deletePart).not.toHaveBeenCalled();
    expect(mockBack).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('neither navigates nor reports when the session changes during the delete', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b]);
    await render(<ManagePart />);

    for (const outcome of ['resolve', 'reject'] as const) {
      mockIdentity = { uid: 'u1', epoch: 1 };
      actions.deletePart.mockImplementationOnce(async () => {
        mockIdentity = { uid: 'u2', epoch: 2 };
        if (outcome === 'reject') throw new Error('rpc');
      });
      spy.mockClear();
      await fireEvent.press(screen.getByRole('button', { name: 'Delete this part' }));
      await act(async () => buttonsOf(spy)[1].onPress?.());
    }

    expect(actions.deletePart).toHaveBeenCalledTimes(2);
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.queryByText('Could not delete this part. Please try again.')).toBeNull();
    spy.mockRestore();
  });
});
