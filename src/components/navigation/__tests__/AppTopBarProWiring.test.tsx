import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { AppTopBar } from '../AppTopBar';

const mockShowPaywall = jest.fn();
const mockSetPeekHeight = jest.fn();
jest.mock('expo-router', () => ({
  usePathname: () => '/',
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('../../../theme/ThemeContext', () =>
  require('../../journal/__tests__/journalTabMocks').journalTabModuleMocks.themeContext(),
);
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../../primitives', () => {
  const { TouchableOpacity } = jest.requireActual('react-native');
  return {
    LogoMark: () => null,
    IconButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} onPress={onPress} />
    ),
  };
});
jest.mock('../../../revenuecat/provider', () => ({ useRevenueCat: () => ({ isPro: false }) }));
jest.mock('../../recording/RecordingProvider', () => ({
  useRecording: () => ({ showPaywall: mockShowPaywall, takeInFlight: false }),
}));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (select: (state: unknown) => unknown) =>
    select({
      pendingTranscriptions: [],
      resolvePendingTranscription: jest.fn(),
      serverPrompts: [],
      parts: [],
      mentions: [],
      loadsApplied: 1,
    }),
}));
jest.mock('../../../services/recording', () => ({ discardTranscription: jest.fn(), retryTranscription: jest.fn() }));
jest.mock('../PipelineJobsProvider', () => ({ usePipelineJobsContext: () => [] }));
jest.mock('../AppTopBarInsetContext', () => ({
  useAppTopBarInset: () => ({ setPeekHeight: mockSetPeekHeight }),
}));
jest.mock('../ActivityPeekStrip', () => ({ ActivityPeekStrip: () => null }));
jest.mock('../ActivityDrawer', () => ({ ActivityDrawer: () => null }));
jest.mock('../PendingTakePeek', () => ({ PendingTakePeek: () => null }));
jest.mock('../../journal/ProcessingRing', () => ({ ProcessingRing: () => null }));

describe('AppTopBar Pro pill (GOO-776)', () => {
  it('opens the paywall with the upgrade_button source', async () => {
    await render(<AppTopBar />);
    await fireEvent.press(screen.getByLabelText('Open GoodParts Pro'));
    expect(mockShowPaywall).toHaveBeenCalledWith('upgrade_button');
  });
});

describe('AppTopBar row growth (goodparts-v7i, A11Y-13)', () => {
  // The row is minHeight, not height, so large text can grow it. The bar is absolute,
  // so the growth must reach screens through the same peek-height channel (GOO-368).
  it('reports a row that grew past the bar height as extra content offset', async () => {
    await render(<AppTopBar />);
    mockSetPeekHeight.mockClear();
    await fireEvent(screen.getByTestId('app-top-bar-row'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 70 } },
    });
    expect(mockSetPeekHeight).toHaveBeenLastCalledWith(16);
  });
});
