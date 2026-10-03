import React from 'react';
import { ScrollView, Text, TouchableOpacity } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import ActivityScreen from '../../../../app/activity/index';
import { useJournalStore } from '../../../store/journalStore';
import { Colors } from '../../../design-tokens/colors';
import { Spacing } from '../../../design-tokens/spacing';

const mockReplace = jest.fn();
const mockChipTones: string[] = [];
let mockParams: { focus?: string } = {};
let mockNeedsYouCount = 0;
let mockTransitionEnd: (() => void) | null = null;
let mockOnEmptied: (() => void) | undefined;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: mockReplace }),
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({
    addListener: (event: string, cb: () => void) => {
      if (event === 'transitionEnd') mockTransitionEnd = cb;
      return () => {
        mockTransitionEnd = null;
      };
    },
  }),
}));
const mockFocusLater = jest.fn();
jest.mock('../../../utils/accessibilityFocus', () => ({ focusAccessibilityLater: (ref: unknown) => mockFocusLater(ref) }));
jest.mock('../needsYou/useNeedsYouCount', () => ({ useNeedsYouCount: () => mockNeedsYouCount }));
jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: () => false }));
// The section's own behaviour is NeedsYouSection.test.tsx's; here it is a layout target.
jest.mock('../needsYou/NeedsYouSection', () => {
  const { forwardRef } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    NeedsYouSection: forwardRef((props: { onLayout: () => void; onEmptiedAfterAction?: () => void }, ref: unknown) => {
      mockOnEmptied = props.onEmptiedAfterAction;
      return <View testID="needs-you" ref={ref} onLayout={props.onLayout} />;
    }),
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 40, bottom: 0, left: 0, right: 0 }) }));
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
  mockParams = {};
  mockNeedsYouCount = 0;
  mockTransitionEnd = null;
  mockOnEmptied = undefined;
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

  it('heads the job queue as its own section (GOO-941)', async () => {
    await render(<ActivityScreen />);
    expect(screen.getByRole('header', { name: 'In the background' })).toBeTruthy();
  });

  it('does not call the screen settled while decisions are open above the queue', async () => {
    mockNeedsYouCount = 2;
    await render(<ActivityScreen />);
    expect(screen.queryByText('All settled')).toBeNull();
    expect(screen.getByText('Nothing processing')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back to journal' })).toBeNull();
  });

  it('moves focus to the queue heading when the last decision goes after an action', async () => {
    await render(<ActivityScreen />);
    await act(() => mockOnEmptied?.());
    expect(mockFocusLater).toHaveBeenCalledTimes(1);
    expect(mockFocusLater.mock.calls[0][0].current).toBeTruthy();
  });

  describe('?focus=needs-you (GOO-941)', () => {
    const layout = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: 320, height } } });
    let scrollTo: jest.SpyInstance;
    const focus = mockFocusLater;

    beforeEach(() => {
      scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => {});
    });
    afterEach(() => {
      scrollTo.mockRestore();
    });

    it('scrolls to the section once it has content, once per arrival', async () => {
      mockParams = { focus: 'needs-you' };
      await render(<ActivityScreen />);
      // Hidden (still loading): nothing to scroll to yet.
      await fireEvent(screen.getByTestId('needs-you'), 'layout', layout(120, 0));
      expect(scrollTo).not.toHaveBeenCalled();

      await fireEvent(screen.getByTestId('needs-you'), 'layout', layout(120, 300));
      await fireEvent(screen.getByTestId('needs-you'), 'layout', layout(120, 260));
      expect(scrollTo).toHaveBeenCalledTimes(1);
      // Clear of the status bar: the content container is padded by the top inset.
      expect(scrollTo).toHaveBeenCalledWith({ y: 120 - 40 - Spacing.sm, animated: true });
      // Screen-reader focus follows to the section heading (the ref the section forwards).
      expect(focus).toHaveBeenCalledTimes(1);
      expect(focus.mock.calls[0][0].current).toBeTruthy();
    });

    it('moves focus again once the push transition ends, which VoiceOver would otherwise win', async () => {
      mockParams = { focus: 'needs-you' };
      await render(<ActivityScreen />);
      await act(() => mockTransitionEnd?.());
      expect(focus).not.toHaveBeenCalled();
      await fireEvent(screen.getByTestId('needs-you'), 'layout', layout(120, 300));
      await act(() => mockTransitionEnd?.());
      expect(focus).toHaveBeenCalledTimes(2);
      expect(focus.mock.calls[1][0]).toBe(focus.mock.calls[0][0]);
    });

    it('leaves the scroll alone on an ordinary visit', async () => {
      await render(<ActivityScreen />);
      await fireEvent(screen.getByTestId('needs-you'), 'layout', layout(120, 300));
      await act(() => mockTransitionEnd?.());
      expect(scrollTo).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
    });
  });
});
