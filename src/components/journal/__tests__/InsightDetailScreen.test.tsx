import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import InsightDetail from '../../../../app/insight/[id]';
import { useJournalStore } from '../../../store/journalStore';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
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
    expect(screen.getByText('A fuller explanation.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Open the entry: Sunday'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'entry-1' } });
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

    await waitFor(() => expect(screen.getByText('A fuller explanation.')).toBeTruthy());
    expect(loadInsight).toHaveBeenCalledWith('insight-1');
    expect(markInsightRead).toHaveBeenCalledWith('insight-1');
  });
});
