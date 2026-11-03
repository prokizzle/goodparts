import React from 'react';
import { Alert, StyleSheet, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import MentionDetail from '../../../../app/mention/[id]';
import { useJournalStore } from '../../../store/journalStore';
import { Colors } from '../../../design-tokens/colors';
import { CollectionGrantRequiredError } from '../../../services/collectionGrant';
import { COLLECTION_NOTE_COPY } from '../../consent/collectionNoteCopy';

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ id: 'm1' }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../ContentMenu', () => ({ ContentMenu: () => null }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
const mockPicker = jest.fn((_props: Record<string, unknown>) => null);
jest.mock('../RelationshipPicker', () => ({ RelationshipPicker: (props: Record<string, unknown>) => mockPicker(props) }));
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
// Off Supabase, so the person delete (GOO-1041) stays out of these tests: MentionDetailDelete has it.
jest.mock('../../../supabase/config', () => ({}));
jest.mock('../../../supabase/entryDeleteReviewReads', () => ({ readRemainingLibraryRows: jest.fn() }));
// Stubs that record the props they render with (GOO-787).
const mockLetterButton = jest.fn((_props: unknown) => null);
const mockRecentLetters = jest.fn((_props: unknown) => null);
jest.mock('../../letter/LetterButton', () => ({ LetterButton: (props: unknown) => mockLetterButton(props) }));
jest.mock('../../letter/RecentLetters', () => ({ RecentLetters: (props: unknown) => mockRecentLetters(props) }));
jest.mock('../mentionRename', () => ({
  isRenameDirty: () => true,
  planRename: () => ({ action: 'collision', collisionId: 'm2', existingLabel: 'Sam' }),
}));

const mockStore = useJournalStore as unknown as jest.Mock;
const mention = {
  id: 'm1',
  name: 'Sammy',
  canonicalName: 'Sammy',
  type: 'person',
  relationship: 'friend',
  valence: 0.8,
  frequency: 7,
  firstMentioned: new Date('2026-07-01'),
  lastMentioned: new Date('2026-08-01'),
};

function mountStore(overrides: Record<string, unknown> = {}) {
  const state = {
    uid: 'u1',
    accountDataGeneration: 0,
    mentions: [mention],
    loadMention: jest.fn().mockResolvedValue(null),
    loadMentionAppearances: jest.fn().mockResolvedValue([]),
    loadRelatedParts: jest.fn().mockResolvedValue([]),
    renamePerson: jest.fn().mockResolvedValue({}),
    mergePersons: jest.fn().mockResolvedValue(undefined),
    sessionIdentity: () => identity,
    ...overrides,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  (mockStore as unknown as { getState: () => unknown }).getState = () => state;
  return state;
}

let identity = { uid: 'u1', epoch: 1 };

beforeEach(() => {
  jest.clearAllMocks();
  identity = { uid: 'u1', epoch: 1 };
  mockGate.status = 'granted';
});

const pickerProps = () => mockPicker.mock.calls[mockPicker.mock.calls.length - 1][0];

describe('MentionDetail without the collection grant (GOO-918)', () => {
  it('shows the inline note, and holds the relationship picker with the note inside it', async () => {
    mockGate.status = 'missing';
    mountStore();
    await render(<MentionDetail />);
    expect(screen.getByText(COLLECTION_NOTE_COPY.missing)).toBeTruthy();
    expect(pickerProps().blocked).toBe(true);
    expect(pickerProps().notice).toBeTruthy();
  });

  it('leaves the relationship picker open to choices under a grant', async () => {
    mountStore();
    await render(<MentionDetail />);
    expect(screen.queryByText(COLLECTION_NOTE_COPY.missing)).toBeNull();
    expect(pickerProps().blocked).toBe(false);
  });

  it('keeps the editor and the typed name, with no alert, when the rename is refused for the grant', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mountStore({ renamePerson: jest.fn().mockRejectedValue(new CollectionGrantRequiredError('missing')) });
    await render(<MentionDetail />);
    await fireEvent.press(screen.getByRole('button', { name: 'Rename Sammy' }));
    await fireEvent.changeText(screen.getByLabelText('Mention name'), 'Sam');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByDisplayValue('Sam')).toBeTruthy());
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('raises no alert when a relationship change is refused for the grant', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const updatePersonRelationship = jest.fn().mockRejectedValue(new CollectionGrantRequiredError('missing'));
    mountStore({ updatePersonRelationship });
    await render(<MentionDetail />);
    await act(async () => (pickerProps().onSelect as (v: string) => void)('climbing partner'));
    expect(updatePersonRelationship).toHaveBeenCalledWith('m1', 'climbing partner');
    expect(alert).not.toHaveBeenCalled();
    alert.mockRestore();
  });
});

async function openMergeAlert(alertSpy: jest.SpyInstance): Promise<AlertButton[]> {
  // The editor stays open after a collision, so a second round goes straight to Save.
  const openEditor = screen.queryByRole('button', { name: 'Rename Sammy' });
  if (openEditor) await fireEvent.press(openEditor);
  await fireEvent.changeText(screen.getByLabelText('Mention name'), 'Sam');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(alertSpy).toHaveBeenCalled());
  return alertSpy.mock.calls[alertSpy.mock.calls.length - 1][2] as AlertButton[];
}

describe('MentionDetail', () => {
  // goodparts-bs5 (PERF-10): the rows are a FlatList, so a full page of appearances does not all
  // mount with the push animation. The cap note still follows them.
  it('mounts the first appearances as a list window, not all of a full page', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({ entryId: `e${i}`, context: `Synthetic walk ${i}`, createdAt: '2026-08-01T10:00:00Z' }));
    mountStore({ loadMentionAppearances: jest.fn().mockResolvedValue(page) });
    await render(<MentionDetail />);

    expect(await screen.findByText('Synthetic walk 0')).toBeTruthy();
    expect(screen.getByText('Showing the 100 most recent.')).toBeTruthy();
    const mounted = screen.queryAllByText(/^Synthetic walk \d+$/).length;
    expect(mounted).toBeGreaterThanOrEqual(12);
    expect(mounted).toBeLessThan(100);
  });

  it('shows a failed appearances load as an inline error that retries', async () => {
    const loadMentionAppearances = jest.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ entryId: 'e1', context: 'Walked the dog together', createdAt: '2026-08-01T10:00:00Z' }]);
    mountStore({ loadMentionAppearances });

    await render(<MentionDetail />);

    await waitFor(() => expect(screen.getByText('Couldn’t load where this mention came up.')).toBeTruthy());
    expect(screen.queryByText('No entries recorded for this mention yet.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    const context = await screen.findByText('Walked the dog together');
    expect(context.props.numberOfLines).toBe(3);
  });

  it('shows a failed mention fetch as an error that retries, not as "not found"', async () => {
    const loadMention = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(mention);
    mountStore({ mentions: [], loadMention });
    await render(<MentionDetail />);

    await waitFor(() => expect(screen.getByText('Couldn’t load this mention.')).toBeTruthy());
    expect(screen.queryByText('Mention not found')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Sammy')).toBeTruthy();
    expect(loadMention).toHaveBeenCalledTimes(2);
  });

  it('still shows "not found" when the mention fetch resolves empty', async () => {
    mountStore({ mentions: [] });
    await render(<MentionDetail />);
    expect(await screen.findByText('Mention not found')).toBeTruthy();
  });

  it('starts a fresh mention fetch for the new account when the account changes mid-load', async () => {
    const loadMention = jest.fn()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(mention);
    const state = mountStore({ mentions: [], loadMention });

    await render(<MentionDetail />);
    expect(loadMention).toHaveBeenCalledTimes(1);

    state.uid = 'u2';
    await screen.rerender(<MentionDetail />);

    expect(await screen.findByText('Sammy')).toBeTruthy();
    expect(loadMention).toHaveBeenCalledTimes(2);
  });

  // A merge claim moves the anonymous account's rows in after the sign-in swap, so the uid does
  // not change when they arrive (GOO-523).
  it('refetches the mention and both lists when rows move into the same account', async () => {
    const loadMention = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(mention);
    const loadMentionAppearances = jest.fn().mockResolvedValue([]);
    const loadRelatedParts = jest.fn().mockResolvedValue([]);
    const state = mountStore({ mentions: [], loadMention, loadMentionAppearances, loadRelatedParts });

    await render(<MentionDetail />);
    expect(await screen.findByText('Mention not found')).toBeTruthy();

    state.accountDataGeneration = 1;
    await screen.rerender(<MentionDetail />);

    expect(await screen.findByText('Sammy')).toBeTruthy();
    expect(loadMention).toHaveBeenCalledTimes(2);
    expect(loadMentionAppearances).toHaveBeenCalledTimes(2);
    expect(loadRelatedParts).toHaveBeenCalledTimes(2);
  });

  it('shows a failed related-parts load instead of hiding it', async () => {
    const loadRelatedParts = jest.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ id: 'p1', name: 'The Planner', roleCategory: 'manager', color: null }]);
    mountStore({ loadRelatedParts });

    await render(<MentionDetail />);

    await waitFor(() => expect(screen.getByText('Couldn’t load the related parts.')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await fireEvent.press(await screen.findByLabelText('Open the The Planner part'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/part/[id]', params: { id: 'p1' } });
  });

  it('gives the empty appearances section one action and a skeleton while loading', async () => {
    let resolveLoad: (rows: unknown[]) => void = () => {};
    mountStore({ loadMentionAppearances: jest.fn(() => new Promise((r) => { resolveLoad = r; })) });
    await render(<MentionDetail />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();

    resolveLoad([]);
    await fireEvent.press(await screen.findByRole('button', { name: 'Back to journal' }));
    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });

  it('paints the valence chip in a neutral tone and stats in tabular numerals', async () => {
    mountStore();
    await render(<MentionDetail />);
    expect(StyleSheet.flatten(screen.getByText('7').props.style).fontVariant).toEqual(['tabular-nums']);
    // valence 0.8 reads "warm"; it used to paint the chip in `success`.
    // The screen is a FlatList (goodparts-bs5). Its host node also carries the header and footer as
    // React elements, whose owners hold the whole fiber tree and theme; they render as children too.
    const ELEMENT_PROPS = new Set(['ListHeaderComponent', 'ListFooterComponent', '_owner']);
    const tree = JSON.stringify(screen.toJSON(), (key, value: unknown) => (ELEMENT_PROPS.has(key) ? undefined : value));
    expect(tree).not.toContain(Colors.success);
  });

  it('marks the Merge confirmation destructive', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const state = mountStore();
    await render(<MentionDetail />);

    await fireEvent.press(screen.getByRole('button', { name: 'Rename Sammy' }));
    await fireEvent.changeText(screen.getByLabelText('Mention name'), 'Sam');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    const buttons = alertSpy.mock.calls[0][2] as AlertButton[];
    expect(buttons[1]).toMatchObject({ text: 'Merge', style: 'destructive' });
    await act(async () => buttons[1].onPress?.());
    expect(state.mergePersons).toHaveBeenCalledWith('m2', 'm1');
    alertSpy.mockRestore();
  });

  it('does not merge when the account changed while the merge alert was open', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const state = mountStore();
    await render(<MentionDetail />);

    const buttons = await openMergeAlert(alertSpy);
    identity = { uid: 'u2', epoch: 2 };
    await act(async () => buttons[1].onPress?.());

    expect(state.mergePersons).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it('neither leaves nor reports when the account changes during the merge', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const mergePersons = jest
      .fn()
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
      })
      .mockImplementationOnce(async () => {
        identity = { uid: 'u2', epoch: 2 };
        throw new Error('rpc');
      });
    mountStore({ mergePersons });
    await render(<MentionDetail />);

    for (let round = 0; round < 2; round++) {
      identity = { uid: 'u1', epoch: 1 };
      alertSpy.mockClear();
      const buttons = await openMergeAlert(alertSpy);
      await act(async () => buttons[1].onPress?.());
      expect(alertSpy).toHaveBeenCalledTimes(1);
    }

    expect(mergePersons).toHaveBeenCalledTimes(2);
    expect(mockBack).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });
});

describe('unsent letters on person detail (GOO-787)', () => {
  beforeEach(() => {
    mockLetterButton.mockClear();
    mockRecentLetters.mockClear();
  });

  it('offers a letter to a person, and lists their letters', async () => {
    mountStore();
    await render(<MentionDetail />);
    await waitFor(() => expect(mockLetterButton).toHaveBeenCalled());
    expect(mockLetterButton).toHaveBeenLastCalledWith({ kind: 'person', personId: 'm1', name: 'Sammy' });
    expect(mockRecentLetters).toHaveBeenLastCalledWith({ personId: 'm1' });
  });

  it('offers no letter to a pet, a place or a situation', async () => {
    mountStore({ mentions: [{ ...mention, type: 'pet' }] });
    await render(<MentionDetail />);
    await screen.findByText('Sammy');
    expect(mockLetterButton).not.toHaveBeenCalled();
    expect(mockRecentLetters).not.toHaveBeenCalled();
  });
});
