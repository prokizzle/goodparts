import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import PartDetail from '../../../../app/part/[id]';
import { useJournalStore } from '../../../store/journalStore';

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ id: 'part-1' }),
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: mockReplace }),
  useFocusEffect: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette, makeRoles } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, roles: makeRoles(palette), type: makeTypography(palette) }) };
});
jest.mock('../../ContentMenu', () => ({ ContentMenu: () => null }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../SuggestNameCard', () => ({ SuggestNameCard: () => null }));
const mockSystemRelationships = jest.fn((_props: unknown) => null);
jest.mock('../../system/SystemRelationships', () => ({ SystemRelationships: (props: unknown) => mockSystemRelationships(props) }));
jest.mock('../DepthConsentRow', () => {
  const { Text } = jest.requireActual('react-native');
  return { DepthConsentRow: ({ partId }: { partId: string }) => <Text>{`depth-consent-row:${partId}`}</Text> };
});
// Stubs that record the props they render with (GOO-609). jest.fn, so clearAllMocks empties them
// before each test and no test can pass on another's render.
const mockVisitButton = jest.fn((_props: unknown) => null);
const mockRecentVisits = jest.fn((_props: unknown): React.ReactElement | null => null);
jest.mock('../../visit/VisitButton', () => ({ VisitButton: (props: unknown) => mockVisitButton(props) }));
jest.mock('../../visit/RecentVisits', () => ({ RecentVisits: (props: unknown) => mockRecentVisits(props) }));
const mockLetterButton = jest.fn((_props: unknown) => null);
const mockRecentLetters = jest.fn((_props: unknown) => null);
jest.mock('../../letter/LetterButton', () => ({ LetterButton: (props: unknown) => mockLetterButton(props) }));
jest.mock('../../letter/RecentLetters', () => ({ RecentLetters: (props: unknown) => mockRecentLetters(props) }));

const mockStore = useJournalStore as unknown as jest.Mock;
const part = {
  id: 'part-1',
  name: 'The Planner',
  canonicalName: 'The Planner',
  roleCategory: 'manager',
  frequency: 12,
  firstSeen: new Date('2026-07-01'),
  lastSeen: new Date('2026-08-01'),
};

function mountStore(overrides: Record<string, unknown> = {}) {
  const state = {
    uid: 'u1',
    accountDataGeneration: 0,
    parts: [part],
    loadPart: jest.fn().mockResolvedValue(null),
    loadPartAppearances: jest.fn().mockResolvedValue([]),
    ...overrides,
  };
  mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));
  return state;
}

beforeEach(() => jest.clearAllMocks());

describe('PartDetail', () => {
  it('shows a failed appearances load as an inline error that retries', async () => {
    const loadPartAppearances = jest.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ entryId: 'e1', quote: 'Keep going', sentiment: null, stance: null, createdAt: '2026-08-01T10:00:00Z' }]);
    mountStore({ loadPartAppearances });

    await render(<PartDetail />);

    await waitFor(() => expect(screen.getByText('Couldn’t load where this part showed up.')).toBeTruthy());
    expect(screen.queryByText('No quotes recorded for this part yet.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    const quote = await screen.findByText('“Keep going”');
    expect(quote.props.numberOfLines).toBe(3);
    expect(loadPartAppearances).toHaveBeenCalledWith('part-1', 100);
  });

  it('shows how the part has been under the stats row and above the Visits, once its quotes are in (GOO-603)', async () => {
    const appearance = (month: string, stance: string, day: number) => ({
      entryId: `e-${month}-${day}`, quote: 'Synthetic words', sentiment: null, stance,
      createdAt: `${month}-${String(day).padStart(2, '0')}T12:00:00`,
    });
    mountStore({
      loadPartAppearances: jest.fn().mockResolvedValue([
        appearance('2026-10', 'curious', 15),
        appearance('2026-10', 'compassionate', 20),
        appearance('2026-09', 'observing', 15),
        appearance('2026-08', 'blended', 20),
        appearance('2026-08', 'blended', 15),
      ]),
    });
    const { Text } = jest.requireActual('react-native');
    mockRecentVisits.mockImplementation(() => <Text>visits-sentinel</Text>);

    await render(<PartDetail />);

    await waitFor(() => expect(screen.getByText('How this part has been')).toBeTruthy());
    expect(screen.getByLabelText('Earlier (Aug–Sep): blended, observing')).toBeTruthy();
    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf('last seen')).toBeLessThan(tree.indexOf('How this part has been'));
    expect(tree.indexOf('How this part has been')).toBeLessThan(tree.indexOf('visits-sentinel'));
    mockRecentVisits.mockImplementation(() => null);
  });

  it('shows no "How this part has been" while its quotes load', async () => {
    mountStore({ loadPartAppearances: jest.fn(() => new Promise(() => {})) });
    await render(<PartDetail />);
    expect(screen.queryByText('How this part has been')).toBeNull();
  });

  it('shows a skeleton while appearances load', async () => {
    mountStore({ loadPartAppearances: jest.fn(() => new Promise(() => {})) });
    await render(<PartDetail />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
  });

  it('gives the empty appearances section one action', async () => {
    mountStore();
    await render(<PartDetail />);
    await waitFor(() => expect(screen.getByText('No quotes recorded for this part yet.')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Back to journal' }));
    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });

  it('renders stat values with tabular numerals', async () => {
    mountStore();
    await render(<PartDetail />);
    expect(StyleSheet.flatten(screen.getByText('12').props.style).fontVariant).toEqual(['tabular-nums']);
  });

  it('shows a failed part fetch as an error that retries, not as "not found"', async () => {
    const loadPart = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(part);
    mountStore({ parts: [], loadPart });
    await render(<PartDetail />);

    await waitFor(() => expect(screen.getByText('Couldn’t load this part.')).toBeTruthy());
    expect(screen.queryByText('Part not found')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('The Planner')).toBeTruthy();
    expect(loadPart).toHaveBeenCalledTimes(2);
  });

  it('still shows "not found" when the part fetch resolves empty', async () => {
    mountStore({ parts: [] });
    await render(<PartDetail />);
    expect(await screen.findByText('Part not found')).toBeTruthy();
  });

  it('starts a fresh part fetch for the new account when the account changes mid-load', async () => {
    const loadPart = jest.fn()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(part);
    const state = mountStore({ parts: [], loadPart });

    await render(<PartDetail />);
    expect(loadPart).toHaveBeenCalledTimes(1);

    state.uid = 'u2';
    await screen.rerender(<PartDetail />);

    expect(await screen.findByText('The Planner')).toBeTruthy();
    expect(loadPart).toHaveBeenCalledTimes(2);
  });

  // A merge claim moves the anonymous account's rows in after the sign-in swap, so the uid does
  // not change when they arrive (GOO-523).
  it('refetches the part and its quotes when rows move into the same account', async () => {
    const loadPart = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(part);
    const loadPartAppearances = jest.fn().mockResolvedValue([]);
    const state = mountStore({ parts: [], loadPart, loadPartAppearances });

    await render(<PartDetail />);
    expect(await screen.findByText('Part not found')).toBeTruthy();

    state.accountDataGeneration = 1;
    await screen.rerender(<PartDetail />);

    expect(await screen.findByText('The Planner')).toBeTruthy();
    expect(loadPart).toHaveBeenCalledTimes(2);
    expect(loadPartAppearances).toHaveBeenCalledTimes(2);
  });

  // The Visit sits beside Reflect, and the part's Visits between the stats and the quotes.
  it('offers a Visit and lists the Visits, both for this part', async () => {
    mountStore();
    await render(<PartDetail />);
    expect(mockVisitButton).toHaveBeenLastCalledWith({ partId: 'part-1', partName: 'The Planner', roleCategory: 'manager' });
    expect(mockRecentVisits).toHaveBeenLastCalledWith({ partId: 'part-1' });
    expect(mockSystemRelationships).toHaveBeenLastCalledWith({ partId: 'part-1' });
  });

  it('shows a skeleton, not a spinner, while an uncached part resolves', async () => {
    mountStore({ parts: [], loadPart: jest.fn(() => new Promise(() => {})) });
    await render(<PartDetail />);
    expect(screen.getAllByLabelText('Loading').length).toBeGreaterThan(0);
    expect(screen.queryByText('Part not found')).toBeNull();
  });
});

// GOO-978: the go-deeper checkbox row sits at the bottom of part detail, after where the part
// showed up, not as the first block under its name.
describe('the go-deeper row on part detail', () => {
  const textsInOrder = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(textsInOrder);
    const children = (node as { children?: unknown } | null)?.children;
    return children ? textsInOrder(children) : [];
  };

  it('renders for this part, below everything else', async () => {
    mountStore();
    await render(<PartDetail />);
    await screen.findByText('No quotes recorded for this part yet.');

    const texts = textsInOrder(screen.toJSON());
    const row = texts.indexOf('depth-consent-row:part-1');
    expect(row).toBe(texts.length - 1);
    expect(row).toBeGreaterThan(texts.indexOf('Where it showed up'));
    expect(row).toBeGreaterThan(texts.indexOf('The Planner'));
  });

  // GOO-987: a long list collapses to three quotes so the row is not pushed far down.
  it('stays last under a collapsed list, which opens on three quotes every time', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      entryId: `e${i}`, quote: `Line ${i}`, sentiment: null, stance: null, createdAt: '2026-08-01T10:00:00Z',
    }));
    mountStore({ loadPartAppearances: jest.fn().mockResolvedValue(many) });
    await render(<PartDetail />);
    await screen.findByText('“Line 0”');

    expect(screen.queryByText('“Line 3”')).toBeNull();
    expect(screen.getByText('Show all (8)')).toBeTruthy();
    const texts = textsInOrder(screen.toJSON());
    expect(texts.indexOf('depth-consent-row:part-1')).toBe(texts.length - 1);
    expect(texts.indexOf('Show all (8)')).toBeLessThan(texts.indexOf('depth-consent-row:part-1'));

    await fireEvent.press(screen.getByRole('button', { name: 'Show all 8 places this part showed up' }));
    expect(screen.getByText('“Line 7”')).toBeTruthy();
    await fireEvent.press(screen.getByText('“Line 7”'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'e7' } });
  });
});

describe('unsent letters on part detail (GOO-787)', () => {
  it('offers a letter to this part, and lists its letters as rows beside the Visits', async () => {
    mountStore();
    await render(<PartDetail />);
    await waitFor(() => expect(mockLetterButton).toHaveBeenCalled());
    expect(mockLetterButton).toHaveBeenLastCalledWith({ kind: 'part', partId: 'part-1', name: 'The Planner' });
    expect(mockRecentLetters).toHaveBeenLastCalledWith({ partId: 'part-1' });
  });

  // Self is not a part (decision 017), and the server refuses a letter to or from one named so.
  it.each(['Self', 'Myself'])('offers no letter on a part named %s', async (name) => {
    mountStore({ parts: [{ ...part, name, canonicalName: name }] });
    await render(<PartDetail />);
    await waitFor(() => expect(mockRecentLetters).toHaveBeenCalled());
    expect(mockLetterButton).not.toHaveBeenCalled();
  });

  it('adds no letter count to the stats', async () => {
    mountStore();
    await render(<PartDetail />);
    expect(screen.queryByText(/letters?\b/i)).toBeNull();
  });
});
