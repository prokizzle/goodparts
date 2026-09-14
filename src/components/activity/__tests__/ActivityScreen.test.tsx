import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import ActivityScreen from '../../../../app/activity/index';
import { useJournalStore } from '../../../store/journalStore';
import { Colors } from '../../../design-tokens/colors';

const mockReplace = jest.fn();
const mockChipTones: string[] = [];

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: mockReplace }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));
jest.mock('../../../hooks/usePipelineJobs', () => ({ usePipelineJobs: () => [] }));
jest.mock('../../../services/recording', () => ({ discardTranscription: jest.fn(), retryTranscription: jest.fn() }));
jest.mock('../../navigation/pendingTakeActions', () => ({ discardPendingTake: jest.fn(), retryPendingTake: jest.fn() }));
jest.mock('../QueueList', () => ({ QueueList: () => null }));
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../journal', () => {
  const { Text: RNText, TouchableOpacity: Touchable } = jest.requireActual('react-native');
  return {
    FilterChip: ({ label, tone, onPress }: { label: string; tone: string; onPress: () => void }) => {
      mockChipTones.push(tone);
      return (
        <Touchable accessibilityRole="button" onPress={onPress}>
          <RNText>{label}</RNText>
        </Touchable>
      );
    },
  };
});
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

// Referenced so the mock factory's JSX has React/RN in scope under every transform.
void Text;
void TouchableOpacity;

const mockStore = useJournalStore as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockChipTones.length = 0;
  mockStore.mockImplementation((selector: (s: unknown) => unknown) =>
    selector({ pendingTranscriptions: [], resolvePendingTranscription: jest.fn() }),
  );
});

describe('ActivityScreen', () => {
  it('uses one neutral tone for every filter chip', async () => {
    await render(<ActivityScreen />);
    expect(mockChipTones.length).toBeGreaterThan(0);
    expect(new Set(mockChipTones)).toEqual(new Set([Colors.textMuted]));
  });

  it('offers "Back to journal" when nothing is tending under All', async () => {
    await render(<ActivityScreen />);
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to journal' }));
    expect(mockReplace).toHaveBeenCalledWith('/journal');
  });

  it('offers "Show all" on an empty filtered view, which resets the filter', async () => {
    await render(<ActivityScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Failed' }));
    expect(screen.queryByRole('button', { name: 'Back to journal' })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByRole('button', { name: 'Back to journal' })).toBeTruthy();
  });
});
