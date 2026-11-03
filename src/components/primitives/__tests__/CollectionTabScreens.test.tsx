import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import MentionsTab from '../../../../app/(tabs)/mentions';
import PartsTab from '../../../../app/(tabs)/parts';
import InsightsTab from '../../../../app/(tabs)/insights';
import { useJournalStore } from '../../../store/journalStore';

const mockPush = jest.fn();
const mockNavigate = jest.fn();

jest.mock('expo-router', () => ({
  useRootNavigationState: () => undefined,
  useRoute: () => ({ key: 'route-1', name: '[id]' }),
  useRouter: () => ({ push: mockPush, navigate: mockNavigate, replace: jest.fn(), back: jest.fn() }),
  useIsFocused: () => true,
  useScrollToTop: () => undefined,
}));
jest.mock('../../navigation/AppTopBarInsetContext', () => ({ useAppTopBarContentOffset: () => 0 }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const colors = {
    accent: '#c4956a', accentText: '#7a5534', background: '#f4f1ec', surface: '#eee', surfaceCard: '#fff',
    hairline: '#eee', primary: '#3f5038', textOnPrimary: '#fff', textPrimary: '#222', textSecondary: '#555',
    textMuted: '#888', error: '#b00', errorText: '#900',
  };
  return { useTheme: () => ({ colors, type: makeTypography(colors) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../mention/PersonMergeCandidateBanner', () => ({ PersonMergeCandidateBanner: () => null }));
jest.mock('../../journal', () => ({ FilterChip: () => null }));
jest.mock('../../ContentMenu', () => ({ ContentMenu: () => null }));
jest.mock('../../../services/contentActions', () => ({ insightFields: () => [] }));
jest.mock('../../journal/insightRefs', () => ({ plainEntryRefs: (body: string) => body }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));

const mockStore = useJournalStore as unknown as jest.Mock & { getState: jest.Mock };
const initialize = jest.fn();

function setStore(state: Record<string, unknown>) {
  mockStore.mockReturnValue({
    mentions: [], parts: [], insights: [], entries: [], hasMoreEntries: false, isLoading: false, error: null, ...state,
  });
  mockStore.getState = jest.fn(() => ({ initialize }));
}

const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, unknown>;

beforeEach(() => jest.clearAllMocks());

const TABS = [
  // Regexes: the heading nests a decorative '.' Text, so exact-string queries miss it.
  { name: 'Mentions', Screen: MentionsTab, title: /^Mentions/, count: /^0 mentions/ },
  { name: 'Parts', Screen: PartsTab, title: /^Parts/, count: /^0 parts/ },
  { name: 'Insights', Screen: InsightsTab, title: null, count: null },
] as const;

describe.each(TABS)('$name tab', ({ name, Screen, title, count }) => {
  it('offers a recording action when empty, plus the Parts system navigation', async () => {
    setStore({});
    await render(<Screen />);

    const actions = screen.getAllByRole('button');
    expect(actions).toHaveLength(name === 'Parts' ? 2 : 1);
    if (name === 'Parts') {
      await fireEvent.press(screen.getByLabelText('Explore connections in your system'));
      expect(mockPush).toHaveBeenCalledWith('/system');
    }
    await fireEvent.press(screen.getByText('Record an entry'));
    expect(mockNavigate).toHaveBeenCalledWith('/journal');
  });

  it('renders skeletons, not an empty state, while the first load is in flight', async () => {
    setStore({ isLoading: true });
    await render(<Screen />);

    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Record an entry')).toBeNull();
    if (title) expect(screen.getByText(title)).toBeTruthy();
  });

  it('does not present a failed load as an empty collection', async () => {
    setStore({ error: 'network' });
    await render(<Screen />);

    expect(screen.getByText('Couldn’t load your data')).toBeTruthy();
    expect(screen.queryByText('Record an entry')).toBeNull();
    if (count) expect(screen.queryByText(count)).toBeNull();
    await fireEvent.press(screen.getByText('Retry'));
    expect(initialize).toHaveBeenCalled();
  });
});

describe('populated rows', () => {
  it('mention rows clamp their text and use tabular counts', async () => {
    setStore({ mentions: [{ id: 'm1', name: 'Sam', type: 'person', frequency: 3 }] });
    await render(<MentionsTab />);

    expect(flat(screen.getByText(/^1 mention\./).props.style).fontVariant).toEqual(['tabular-nums']);
    expect(screen.getByText('Sam').props.numberOfLines).toBe(1);
    const meta = screen.getByText(/3 entries/);
    expect(meta.props.numberOfLines).toBe(1);
    expect(flat(meta.props.style).fontVariant).toEqual(['tabular-nums']);
    await fireEvent.press(screen.getByLabelText('Open the Sam mention'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/mention/[id]', params: { id: 'm1' } });
  });

  it('part rows clamp their text and use tabular counts', async () => {
    setStore({ parts: [{ id: 'p1', name: 'The Critic', roleCategory: 'manager', color: '#445566', frequency: 2 }] });
    await render(<PartsTab />);

    expect(flat(screen.getByText(/^1 part\./).props.style).fontVariant).toEqual(['tabular-nums']);
    expect(screen.getByText('The Critic').props.numberOfLines).toBe(1);
    expect(flat(screen.getByText(/2 entries/).props.style).fontVariant).toEqual(['tabular-nums']);
  });

  // GOO-1070: a part or person met once read "1 entries".
  it('says "1 entry" for a part or a person seen once', async () => {
    setStore({
      parts: [{ id: 'p1', name: 'The Critic', roleCategory: 'manager', color: '#445566', frequency: 1 }],
      mentions: [{ id: 'm1', name: 'Sam', type: 'person', frequency: 1 }],
    });
    await render(<PartsTab />);
    expect(screen.getByText('manager · 1 entry')).toBeTruthy();
    expect(screen.queryByText(/1 entries/)).toBeNull();
    await render(<MentionsTab />);
    expect(screen.getByText(/ · 1 entry$/)).toBeTruthy();
    expect(screen.queryByText(/1 entries/)).toBeNull();
  });

  it('insight cards use the theme accent, not the server-supplied colour', async () => {
    setStore({
      insights: [{ id: 'i1', type: 'pattern', title: 'Rest follows honesty', body: 'Body', evidence: [], accentColor: '#ff00ff' }],
    });
    await render(<InsightsTab />);

    expect(flat(screen.getByText('PATTERN').props.style).color).toBe('#7a5534');
    expect(screen.getByText('Rest follows honesty').props.numberOfLines).toBe(2);
    expect(screen.getByText('Body').props.numberOfLines).toBe(4);
    await fireEvent.press(screen.getByLabelText('Open insight: Rest follows honesty'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/insight/[id]', params: { id: 'i1' } });
  });
});

describe('insights progress state (GOO-1007)', () => {
  const BUILDING = 'Patterns show up once you’ve journaled on a few different days.';
  const take = (day: string) => ({ id: day + Math.random(), status: 'enriched', source: 'take', createdAt: new Date(`${day}T12:00:00.000Z`) });

  it('counts progress toward the bar below eligibility, span included', async () => {
    setStore({ entries: [take('2026-09-01'), take('2026-09-01'), take('2026-09-04'), take('2026-09-04')] });
    await render(<InsightsTab />);

    expect(screen.getByText(BUILDING)).toBeTruthy();
    expect(screen.getByText('4 of 6 entries · 2 of 3 days · 3 of 7 days spanned')).toBeTruthy();
    expect(screen.queryByText(/No insights yet/)).toBeNull();
    expect(screen.getByText('Record an entry')).toBeTruthy();
  });

  it('drops the span once it is met, leaving the partial counts', async () => {
    setStore({ entries: [take('2026-09-01'), take('2026-09-08'), take('2026-09-08')] });
    await render(<InsightsTab />);

    expect(screen.getByText('3 of 6 entries · 2 of 3 days')).toBeTruthy();
  });

  it('says it is looking, with no counts, once the account is eligible', async () => {
    setStore({
      entries: ['2026-09-01', '2026-09-01', '2026-09-04', '2026-09-04', '2026-09-08', '2026-09-08'].map(take),
    });
    await render(<InsightsTab />);

    expect(screen.getByText('Looking for patterns across your entries. Nothing stands out yet.')).toBeTruthy();
    expect(screen.queryByText(BUILDING)).toBeNull();
    expect(screen.queryByText(/ of 6 entries/)).toBeNull();
  });

  it('shows no counts while older entries are unloaded and the loaded ones fall short', async () => {
    setStore({ entries: [take('2026-09-01')], hasMoreEntries: true });
    await render(<InsightsTab />);

    expect(screen.getByText('Patterns show up as your entries build up across different days.')).toBeTruthy();
    expect(screen.queryByText(BUILDING)).toBeNull();
    expect(screen.queryByText(/ of 6 entries/)).toBeNull();
  });

  it('shows the date span of the entries behind each insight card', async () => {
    setStore({
      insights: [
        {
          id: 'i1', type: 'pattern', title: 'Rest follows honesty', body: 'Body',
          evidence: [
            { id: 'e1', createdAt: new Date('2026-07-06T12:00:00.000Z') },
            { id: 'e2', createdAt: new Date('2026-10-06T12:00:00.000Z') },
          ],
        },
        { id: 'i2', type: 'pattern', title: 'Uncited', body: 'Other', evidence: [] },
      ],
    });
    await render(<InsightsTab />);

    const span = screen.getByText('From 2 entries · Jul 6 – Oct 6');
    // Two lines: a long span at large text sizes wraps instead of truncating its end date.
    expect(span.props.numberOfLines).toBe(2);
    expect(flat(span.props.style).fontVariant).toEqual(['tabular-nums']);
    expect(screen.getAllByText(/^From /)).toHaveLength(1);
  });

  it('reads the evidence span in the card label, and leaves it out when nothing is cited', async () => {
    setStore({
      insights: [
        {
          id: 'i1', type: 'pattern', title: 'Rest follows honesty', body: 'Body',
          evidence: [{ id: 'e1', createdAt: new Date('2026-07-06T12:00:00.000Z') }],
        },
        { id: 'i2', type: 'pattern', title: 'Uncited', body: 'Other', evidence: [] },
      ],
    });
    await render(<InsightsTab />);

    expect(screen.getByLabelText('Open insight: Rest follows honesty. From 1 entry · Jul 6')).toBeTruthy();
    expect(screen.getByLabelText('Open insight: Uncited')).toBeTruthy();
  });
});
