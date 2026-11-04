import type React from 'react';
import { act, render } from '@testing-library/react-native';
import { AccessibilityInfo, Text } from 'react-native';
import { withTiming } from 'react-native-reanimated';
import { Motion } from '../../../design-tokens/motion';
import { useReduceMotionLive } from '../../../hooks/useReduceMotionLive';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';
import { PendingTakePeek } from '../PendingTakePeek';
import { pendingPeekContent } from '../peekSurfaceState';

// goodparts-gdq: the real preference sequence, not a mocked hook. The peek mounts after Stop,
// long after the app first read the setting. It used to read null on its first frame, snap in,
// and then animate from shown to shown when the setting arrived: no entrance on a device.
jest.mock('../../consent/CollectionConsentNote', () => ({ CollectionConsentNoteAuto: () => null }));
jest.mock('../../../theme/ThemeContext', () => ({
  useTheme: () => ({
    colors: { surfaceCard: '#fff', hairline: '#eee', accent: '#c4956a', error: '#c45b4a', textPrimary: '#222', textSecondary: '#555', textOnPrimary: '#fff' },
    type: jest.requireActual('../../../design-tokens/typography').makeTypography(jest.requireActual('../../../design-tokens/colors').Colors),
  }),
}));
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { ...actual, __esModule: true, default: actual.default, withTiming: jest.fn((value: number) => value) };
});
const timing = withTiming as jest.Mock;

const take: PendingTranscription = { jobId: 'j1', durationSec: 12, promptId: null, createdAt: 1_000, status: 'transcribing' };

function AppShell({ children }: { children?: React.ReactNode }) {
  useReduceMotionLive();
  return (
    <>
      <Text>shell</Text>
      {children}
    </>
  );
}

const peek = () => (
  <PendingTakePeek content={pendingPeekContent(take, 0)} onRetry={jest.fn()} onDiscard={jest.fn()} onDismiss={jest.fn()} />
);

it('enters on the standard transition when the setting was already known before it mounted', async () => {
  // The app's first read answers; the next one is slow, as a fresh native call is, and the
  // peek must not wait on it.
  jest
    .spyOn(AccessibilityInfo, 'isReduceMotionEnabled')
    .mockResolvedValueOnce(false)
    .mockReturnValue(new Promise(() => {}));
  const view = await render(<AppShell />);
  await act(async () => {});
  timing.mockClear();

  // The shell stays mounted; only the peek is new.
  await view.rerender(<AppShell>{peek()}</AppShell>);
  expect(timing).toHaveBeenCalledWith(1, expect.objectContaining({ duration: Motion.gentle }));
});
