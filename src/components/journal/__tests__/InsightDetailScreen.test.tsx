jest.mock('../InsightPlayButton', () => ({ InsightPlayButton: () => null }));
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import InsightDetail from '../../../../app/insight/[id]';
import { useJournalStore } from '../../../store/journalStore';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useLocalSearchParams: () => ({ id: 'insight-1' }),
  useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  // The real factory over the mock colors is the honest mock: the screen reads
  // theme-merged variants (type.X) from useTheme since GOO-435.
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    accent: '#c4956a', background: '#f4f1ec', surfaceCard: '#fff', hairline: '#eee',
    textPrimary: '#222', textSecondary: '#555', textMuted: '#888',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../ContentMenu', () => ({ ContentMenu: () => null }));
jest.mock('../../ReflectButton', () => ({ ReflectButton: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const mockStore = useJournalStore as unknown as jest.Mock;
const insight = {
  id: 'insight-1',
  type: 'pattern',
  title: 'Rest follows honesty',
  body: 'A short observation.',
  detailBody: 'A fuller explanation.',
  icon: '',
  accentColor: '#c4956a',
  priority: 1,
  isRead: false,
  evidence: [{ id: 'entry-1', title: 'Sunday', summary: 'A pause.', createdAt: new Date('2026-08-09') }],
  parts: [],
};

beforeEach(() => jest.clearAllMocks());

describe('InsightDetail', () => {
  it('marks a cached insight read and opens its cited entry', async () => {
    const markInsightRead = jest.fn();
    const loadInsight = jest.fn();
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [insight],
      markInsightRead,
      loadInsight,
    }));

    await render(<InsightDetail />);

    expect(markInsightRead).toHaveBeenCalledWith('insight-1');
    expect(loadInsight).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Insight text, paragraph 2. Select a phrase to reflect on it.').props.value).toBe('A fuller explanation.');
    await fireEvent.press(screen.getByLabelText('Open the entry: Sunday'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'entry-1' } });
  });

  it('renders citation tokens as parenthetical links with the parentheses outside the link (GOO-1010)', async () => {
    const idA = '11111111-2222-3333-4444-555555555555';
    const idB = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    const cited = {
      ...insight,
      body: `It keeps pulling away [entry:${idA}].`,
      detailBody: `It recurs ([entry:${idA}], [entry:${idB}]) and settles [entry:99999999-8888-7777-6666-555555555555].`,
      evidence: [
        { id: idA, title: 'Sunday scaries', summary: 'A pause.', createdAt: new Date('2026-08-09') },
        { id: idB, title: 'Building a case', summary: 'A wall.', createdAt: new Date('2026-08-10') },
      ],
    };
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [cited],
      markInsightRead: jest.fn(),
      loadInsight: jest.fn(),
    }));

    await render(<InsightDetail />);

    expect(screen.getByText('It keeps pulling away (Sunday scaries).')).toBeTruthy();
    expect(screen.getByText('It recurs (Sunday scaries; Building a case) and settles (an earlier entry).')).toBeTruthy();
    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.props.children)).toEqual([
      'Sunday scaries', 'Sunday scaries', 'Building a case', 'an earlier entry',
    ]);
    await fireEvent.press(links[2]);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: idB } });
  });

  it('wraps no extra parentheses around a citation already inside a parenthetical', async () => {
    const idA = '11111111-2222-3333-4444-555555555555';
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [{
        ...insight,
        body: `It recurs (see [entry:${idA}]).`,
        detailBody: undefined,
        evidence: [{ id: idA, title: 'Sunday scaries', summary: 'A pause.', createdAt: new Date('2026-08-09') }],
      }],
      markInsightRead: jest.fn(),
      loadInsight: jest.fn(),
    }));

    await render(<InsightDetail />);

    expect(screen.getByText('It recurs (see Sunday scaries).')).toBeTruthy();
  });

  it('renders a prose-form citation as a bare linked noun, not a parenthetical (GOO-1010)', async () => {
    const idA = '11111111-2222-3333-4444-555555555555';
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [{
        ...insight,
        body: `In [entry:${idA}], you compared conflict styles.`,
        detailBody: undefined,
        evidence: [{ id: idA, title: 'Morning walk', summary: 'A pause.', createdAt: new Date('2026-08-09') }],
      }],
      markInsightRead: jest.fn(),
      loadInsight: jest.fn(),
    }));

    await render(<InsightDetail />);

    expect(screen.getByText('In Morning walk, you compared conflict styles.')).toBeTruthy();
    expect(screen.getByRole('link').props.children).toBe('Morning walk');
  });

  it('heads the entries behind it with their count and date span (GOO-1007)', async () => {
    const spanned = {
      ...insight,
      evidence: [
        { id: 'entry-1', title: 'Sunday', createdAt: new Date('2026-08-09T12:00:00.000Z') },
        { id: 'entry-2', title: 'Monday', createdAt: new Date('2026-07-06T12:00:00.000Z') },
      ],
    };
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [spanned],
      markInsightRead: jest.fn(),
      loadInsight: jest.fn(),
    }));

    await render(<InsightDetail />);

    expect(screen.getByText('Entries behind this')).toBeTruthy();
    expect(screen.getByText('From 2 entries · Jul 6 – Aug 9')).toBeTruthy();
  });

  it('fetches and marks a cold-linked insight read', async () => {
    const markInsightRead = jest.fn();
    const loadInsight = jest.fn().mockResolvedValue(insight);
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [],
      markInsightRead,
      loadInsight,
    }));

    await render(<InsightDetail />);

    await waitFor(() => expect(screen.getByLabelText('Insight text, paragraph 2. Select a phrase to reflect on it.').props.value).toBe('A fuller explanation.'));
    expect(loadInsight).toHaveBeenCalledWith('insight-1');
    expect(markInsightRead).toHaveBeenCalledWith('insight-1');
  });

  it('settles a not-found answer into the unavailable state with one action', async () => {
    const markInsightRead = jest.fn();
    const loadInsight = jest.fn().mockResolvedValue(null);
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [],
      markInsightRead,
      loadInsight,
    }));

    await render(<InsightDetail />);

    await waitFor(() => expect(screen.getByText('Insight no longer available')).toBeTruthy());
    expect(markInsightRead).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'See current insights' }));
    expect(mockReplace).toHaveBeenCalledWith('/insights');
  });

  it('shows a failed fetch as an error with Retry, not as a missing insight', async () => {
    const markInsightRead = jest.fn();
    const loadInsight = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(insight);
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [],
      markInsightRead,
      loadInsight,
    }));

    await render(<InsightDetail />);

    await waitFor(() => expect(screen.getByText(/Couldn’t load this insight/)).toBeTruthy());
    expect(screen.queryByText('Insight no longer available')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByLabelText('Insight text, paragraph 2. Select a phrase to reflect on it.').props.value).toBe('A fuller explanation.'));
    expect(loadInsight).toHaveBeenCalledTimes(2);
    expect(markInsightRead).toHaveBeenCalledWith('insight-1');
  });

  // The store rejects only a failed load and resolves null for a row that is not there
  // (journalStoreDetailLoaders.test.ts). A Retry that reaches the server and finds nothing is
  // the second case, so it settles as gone rather than offering Retry again.
  it('settles a Retry that finds the insight gone as unavailable, not as another failure', async () => {
    const markInsightRead = jest.fn();
    const loadInsight = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null);
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [],
      markInsightRead,
      loadInsight,
    }));

    await render(<InsightDetail />);
    await waitFor(() => expect(screen.getByText(/Couldn’t load this insight/)).toBeTruthy());

    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('Insight no longer available')).toBeTruthy());
    expect(screen.queryByText(/Couldn’t load this insight/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(loadInsight).toHaveBeenCalledTimes(2);
    expect(markInsightRead).not.toHaveBeenCalled();
  });

  it('starts a fresh fetch for the new account when the account changes mid-load', async () => {
    const markInsightRead = jest.fn();
    const loadInsight = jest.fn()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce(insight);
    const state = { uid: 'u1', insights: [], markInsightRead, loadInsight };
    mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));

    await render(<InsightDetail />);
    expect(loadInsight).toHaveBeenCalledTimes(1);

    state.uid = 'u2';
    await screen.rerender(<InsightDetail />);

    await waitFor(() => expect(screen.getByLabelText('Insight text, paragraph 2. Select a phrase to reflect on it.').props.value).toBe('A fuller explanation.'));
    expect(loadInsight).toHaveBeenCalledTimes(2);
  });

  it('refetches a "no longer available" answer when rows move into the same account', async () => {
    // A merge claim moves the anonymous account's rows in after the sign-in swap, so the uid
    // does not change when they arrive (GOO-523).
    const markInsightRead = jest.fn();
    const loadInsight = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(insight);
    const state = { uid: 'u1', accountDataGeneration: 0, insights: [], markInsightRead, loadInsight };
    mockStore.mockImplementation((selector: (s: unknown) => unknown) => selector(state));

    await render(<InsightDetail />);
    await waitFor(() => expect(screen.getByText('Insight no longer available')).toBeTruthy());

    state.accountDataGeneration = 1;
    await screen.rerender(<InsightDetail />);

    await waitFor(() => expect(screen.getByLabelText('Insight text, paragraph 2. Select a phrase to reflect on it.').props.value).toBe('A fuller explanation.'));
    expect(loadInsight).toHaveBeenCalledTimes(2);
  });

  it('shows a skeleton, not a spinner, while a cold link loads', async () => {
    const loadInsight = jest.fn(() => new Promise(() => {}));
    mockStore.mockImplementation((selector: (state: unknown) => unknown) => selector({
      insights: [],
      markInsightRead: jest.fn(),
      loadInsight,
    }));

    await render(<InsightDetail />);

    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Insight no longer available')).toBeNull();
  });
});
