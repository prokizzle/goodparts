import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { AppTopBar } from '../AppTopBar';

const mockShowPaywall = jest.fn();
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
  useRecording: () => ({ showPaywall: mockShowPaywall, takeInFlight: false, reviewCloudConsent: jest.fn() }),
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
jest.mock('../AppTopBarInsetContext', () => ({ useAppTopBarInset: () => ({ setPeekHeight: jest.fn() }) }));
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
