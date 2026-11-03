import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import PartsSettingsScreen from '../../../../app/settings/parts';
import { useJournalStore } from '../../../store/journalStore';
import { selectMergeCandidates } from '../../part/mergeCandidates';
import { selectRenameSuggestions } from '../renamePrompts';
import * as Sentry from '@sentry/react-native';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: mockReplace }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../part/mergeUndo', () => ({ offerMergeUndo: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../part/mergeCandidates', () => ({
  ...jest.requireActual('../../part/mergeCandidates'),
  selectMergeCandidates: jest.fn(),
}));
jest.mock('../renamePrompts', () => ({ selectRenameSuggestions: jest.fn() }));
jest.mock('../../consent/CollectionConsentNote', () => ({
  CollectionConsentNoteAuto: () => {
    const { Text } = require('react-native');
    return <Text>collection note</Text>;
  },
}));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const mockStore = useJournalStore as unknown as jest.Mock & { getState: () => unknown };
let identity = { uid: 'u1', epoch: 1 };
mockStore.getState = () => ({ sessionIdentity: () => identity });
const a = { id: 'a', name: 'The Planner', roleCategory: 'manager' };
const b = { id: 'b', name: 'The Organizer', roleCategory: 'manager' };
const prompt = { id: 'p1', payload: { suggestedName: 'The Planner' } };
const KEEP_SEPARATE_LABEL = 'Keep separate: The Planner and The Organizer. You won’t be asked again.';
const KEEP_NAME_LABEL = 'Keep this name: The Organizer. You won’t be asked again.';

let actions: Record<string, jest.Mock>;

function setup(parts: unknown[], opts: { duplicates?: unknown[]; renames?: unknown[] } = {}) {
  actions = {
    mergeParts: jest.fn().mockResolvedValue(undefined),
    resolvePrompt: jest.fn().mockResolvedValue(undefined),
    renamePart: jest.fn(),
    getUndoableMerge: jest.fn(),
    undoMerge: jest.fn(),
  };
  (selectMergeCandidates as jest.Mock).mockReturnValue(opts.duplicates ?? []);
  (selectRenameSuggestions as jest.Mock).mockReturnValue(opts.renames ?? []);
  mockStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({ parts, serverPrompts: [], ...actions }),
  );
}

const buttonsOf = (spy: jest.SpyInstance, call = 0) => spy.mock.calls[call][2] as AlertButton[];

beforeEach(() => {
  jest.clearAllMocks();
  identity = { uid: 'u1', epoch: 1 };
});

describe('PartsSettingsScreen', () => {
  it('gives the empty state exactly one action, to the journal', async () => {
    setup([]);
    await render(<PartsSettingsScreen />);
    const buttons = screen.getAllByRole('button').filter((btn) => btn.props.accessibilityLabel !== 'Back');
    expect(buttons).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Start journaling' }));
    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });

  // goodparts-rmr (A11Y-14): every settings sub-screen's title is a heading for the rotor.
  it('presents the screen title as a heading', async () => {
    setup([]);
    await render(<PartsSettingsScreen />);
    expect(screen.getByRole('header', { name: 'Parts' })).toBeTruthy();
  });

  it('confirms a duplicate merge destructively before merging', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }] });
    await render(<PartsSettingsScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Merge The Planner and The Organizer' }));

    expect(actions.mergeParts).not.toHaveBeenCalled();
    expect(buttonsOf(spy)[1]).toEqual(expect.objectContaining({ text: 'Merge', style: 'destructive' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());
    await waitFor(() => expect(actions.mergeParts).toHaveBeenCalledWith('a', 'b', 'The Planner', 'u1'));
    spy.mockRestore();
  });

  it('shows a failed merge inline under the row', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }] });
    actions.mergeParts.mockRejectedValue(new Error('rpc'));
    await render(<PartsSettingsScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Merge The Planner and The Organizer' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());

    await waitFor(() => expect(screen.getByText(/couldn’t merge these parts/)).toBeTruthy());
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  // GOO-918: a named merge needs the collection grant, so the switch sits over the duplicates too.
  it('offers the collection switch over possible duplicates, with no renames listed', async () => {
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }] });
    await render(<PartsSettingsScreen />);
    expect(screen.getAllByText('collection note')).toHaveLength(1);
  });

  it('shows one collection switch for both duplicates and renames', async () => {
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }], renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    await render(<PartsSettingsScreen />);
    expect(screen.getAllByText('collection note')).toHaveLength(1);
  });

  it('explains a duplicate merge refused for the grant without reporting it', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const refusal = new CollectionGrantRequiredError('missing');
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }] });
    actions.mergeParts.mockRejectedValue(refusal);
    await render(<PartsSettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Merge The Planner and The Organizer' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());
    await waitFor(() => expect(screen.getByText(refusal.message)).toBeTruthy());
    expect(Sentry.captureException).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('shows a failed dismiss inline', async () => {
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }] });
    actions.resolvePrompt.mockRejectedValue(new Error('rpc'));
    await render(<PartsSettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: KEEP_SEPARATE_LABEL }));
    await waitFor(() => expect(screen.getByText('We couldn’t save that. Please try again.')).toBeTruthy());
  });

  it('marks the rename-collision merge destructive and reports its failure inline', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    actions.renamePart.mockResolvedValue({ collision: true, collisionPartId: 'a' });
    actions.mergeParts.mockRejectedValue(new Error('rpc'));
    await render(<PartsSettingsScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Rename The Organizer to The Planner' }));
    await waitFor(() => expect(spy).toHaveBeenCalled());

    expect(buttonsOf(spy)[1]).toEqual(expect.objectContaining({ text: 'Merge', style: 'destructive' }));
    await act(async () => buttonsOf(spy)[1].onPress?.());
    await waitFor(() => expect(screen.getByText(/couldn’t merge these parts/)).toBeTruthy());
    spy.mockRestore();
  });

  it('does not merge a duplicate when the account changed while the confirm was open', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }] });
    await render(<PartsSettingsScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Merge The Planner and The Organizer' }));
    identity = { uid: 'u2', epoch: 2 };
    await act(async () => buttonsOf(spy)[1].onPress?.());

    expect(actions.mergeParts).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('neither retires nor reports a duplicate merge when the account changes during it', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { duplicates: [{ prompt, primary: a, secondary: b }] });
    actions.mergeParts
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
      })
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
        throw new Error('rpc');
      });
    await render(<PartsSettingsScreen />);

    for (let call = 0; call < 2; call++) {
      identity = { uid: 'u1', epoch: 1 };
      await fireEvent.press(screen.getByRole('button', { name: 'Merge The Planner and The Organizer' }));
      await act(async () => buttonsOf(spy, call)[1].onPress?.());
      await waitFor(() => expect(actions.mergeParts).toHaveBeenCalledTimes(call + 1));
    }

    expect(actions.resolvePrompt).not.toHaveBeenCalled();
    expect(screen.queryByText(/couldn’t merge these parts/)).toBeNull();
    spy.mockRestore();
  });

  it('drops a rename that lands on a different account, without offering a merge', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    actions.renamePart.mockImplementation(async () => {
      identity = { uid: 'u2', epoch: 2 };
      return { collision: true, collisionPartId: 'a' };
    });
    await render(<PartsSettingsScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Rename The Organizer to The Planner' }));
    await waitFor(() => expect(actions.renamePart).toHaveBeenCalled());

    expect(spy).not.toHaveBeenCalled();
    expect(actions.resolvePrompt).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('does not run the rename-collision merge across an account change', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    actions.renamePart.mockResolvedValue({ collision: true, collisionPartId: 'a' });
    await render(<PartsSettingsScreen />);

    // Switched while the collision alert is open: no merge.
    await fireEvent.press(screen.getByRole('button', { name: 'Rename The Organizer to The Planner' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    identity = { uid: 'u2', epoch: 2 };
    await act(async () => buttonsOf(spy, 0)[1].onPress?.());
    expect(actions.mergeParts).not.toHaveBeenCalled();

    // Switched during the merge, succeeding then failing: no retire, no error.
    actions.mergeParts
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
      })
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
        throw new Error('rpc');
      });
    for (let call = 1; call < 3; call++) {
      identity = { uid: 'u1', epoch: 1 };
      await fireEvent.press(screen.getByRole('button', { name: 'Rename The Organizer to The Planner' }));
      await waitFor(() => expect(spy).toHaveBeenCalledTimes(call + 1));
      await act(async () => buttonsOf(spy, call)[1].onPress?.());
    }
    expect(actions.mergeParts).toHaveBeenCalledTimes(2);
    expect(actions.resolvePrompt).not.toHaveBeenCalled();
    expect(screen.queryByText(/couldn’t merge these parts/)).toBeNull();
    spy.mockRestore();
  });

  // GOO-918: a suggested rename refused for the collection grant says nothing was sent, with the
  // inline collection note over the suggestions.
  it('says a rename refused for the grant sent nothing, under the collection note', async () => {
    const { CollectionGrantRequiredError } = require('../../../services/collectionGrant');
    const refusal = new CollectionGrantRequiredError('missing');
    setup([b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    actions.renamePart.mockRejectedValue(refusal);
    await render(<PartsSettingsScreen />);
    expect(screen.getByText('collection note')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Rename The Organizer to The Planner' }));
    await waitFor(() => expect(screen.getByText(refusal.message)).toBeTruthy());
    expect(screen.queryByText(/couldn’t rename this part/)).toBeNull();
  });

  it('shows a failed rename inline', async () => {
    setup([b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    actions.renamePart.mockRejectedValue(new Error('rpc'));
    await render(<PartsSettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Rename The Organizer to The Planner' }));
    await waitFor(() => expect(screen.getByText(/couldn’t rename this part/)).toBeTruthy());
  });

  it('labels both dismissals as final (decision 024) and shows each reason (GOO-941)', async () => {
    const withReason = { id: 'p2', payload: { suggestedName: 'The Planner', reason: 'Both keep lists.' } };
    setup([a, b], {
      duplicates: [{ prompt: withReason, primary: a, secondary: b }],
      renames: [{ prompt: { id: 'p3', payload: { reason: 'Too generic.' } }, part: b, suggestedName: 'The Planner' }],
    });
    await render(<PartsSettingsScreen />);

    expect(screen.getByRole('button', { name: KEEP_SEPARATE_LABEL })).toHaveTextContent('Keep separate');
    expect(screen.getByRole('button', { name: KEEP_NAME_LABEL })).toHaveTextContent('Keep this name');
    expect(screen.queryByText('Not now')).toBeNull();
    expect(screen.getByText('Both keep lists.')).toBeTruthy();
    expect(screen.getByText('Too generic.')).toBeTruthy();
  });

  it('puts the primary action first in every row, as the inbox and banners do (GOO-941)', async () => {
    setup([a, b], {
      duplicates: [{ prompt, primary: a, secondary: b }],
      renames: [{ prompt: { id: 'p3', payload: null }, part: b, suggestedName: 'The Planner' }],
    });
    await render(<PartsSettingsScreen />);
    const order = screen.getAllByRole('button').map((btn) => btn.props.accessibilityLabel as string);
    const at = (label: string) => order.indexOf(label);
    expect(at('Merge The Planner and The Organizer')).toBeLessThan(at(KEEP_SEPARATE_LABEL));
    expect(at('Rename The Organizer to The Planner')).toBeLessThan(at(KEEP_NAME_LABEL));
  });

  it('heads a rename row with the proposal itself, read as its question', async () => {
    setup([b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    await render(<PartsSettingsScreen />);
    expect(screen.getByLabelText('Rename The Organizer to The Planner?')).toHaveTextContent('The Organizer to The Planner');
    expect(screen.getByText('A name that might fit better.')).toBeTruthy();
  });

  it('keeps a rename suggestion for good, bound to the account that dismissed it', async () => {
    setup([b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    await render(<PartsSettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: KEEP_NAME_LABEL }));
    await waitFor(() => expect(actions.resolvePrompt).toHaveBeenCalledWith('p1', 'dismissed', 'u1'));
  });

  it('backs out of the rename-collision dialog with Cancel, leaving the suggestion open', async () => {
    const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    setup([a, b], { renames: [{ prompt, part: b, suggestedName: 'The Planner' }] });
    actions.renamePart.mockResolvedValue({ collision: true, collisionPartId: 'a' });
    await render(<PartsSettingsScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Rename The Organizer to The Planner' }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(buttonsOf(spy)[0]).toEqual(expect.objectContaining({ text: 'Cancel', style: 'cancel' }));
    await act(async () => buttonsOf(spy)[0].onPress?.());
    expect(actions.resolvePrompt).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: KEEP_NAME_LABEL })).not.toBeDisabled();
    spy.mockRestore();
  });
});
