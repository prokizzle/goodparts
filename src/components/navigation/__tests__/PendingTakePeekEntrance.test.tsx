import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { withTiming } from 'react-native-reanimated';
import { Motion } from '../../../design-tokens/motion';
import { useReduceMotionLive } from '../../../hooks/useReduceMotionLive';

import { PendingTakePeek } from '../PendingTakePeek';
import { pendingPeekContent } from '../peekSurfaceState';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';

jest.mock('../../consent/CollectionConsentNote', () => ({
  CollectionConsentNoteAuto: () => {
    const { Text } = require('react-native');
    return <Text>collection note</Text>;
  },
}));

jest.mock('../../../theme/ThemeContext', () => ({
  useTheme: () => ({
    // The real themed scale: the component spreads its tokens (goodparts-v7i).
    type: jest.requireActual('../../../design-tokens/typography').makeTypography(jest.requireActual('../../../design-tokens/colors').Colors),
    colors: {
      surfaceCard: '#fff',
      hairline: '#eee',
      accent: '#c4956a',
      error: '#c45b4a',
      textPrimary: '#222',
      textSecondary: '#555',
      textOnPrimary: '#fff',
    },
  }),
}));

const take = (over: Partial<PendingTranscription> = {}): PendingTranscription => ({
  jobId: 'j1',
  durationSec: 12,
  promptId: null,
  createdAt: 1_000,
  status: 'transcribing',
  ...over,
});

jest.mock('../../../hooks/useReduceMotionLive', () => ({ useReduceMotionLive: jest.fn() }));
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { ...actual, __esModule: true, default: actual.default, withTiming: jest.fn((value: number) => value) };
});
const reduceMotion = useReduceMotionLive as jest.Mock;
const timing = withTiming as jest.Mock;
const content = pendingPeekContent(take(), 0);
const peek = () => <PendingTakePeek content={content} onRetry={jest.fn()} onDiscard={jest.fn()} onDismiss={jest.fn()} />;

beforeEach(() => jest.clearAllMocks());

// goodparts-jss (MOT-02): the stopped take enters at the top as the sheet slides away below.
it('fades the take in on the standard transition when motion is allowed', async () => {
  reduceMotion.mockReturnValue(false);
  await render(peek());
  expect(timing).toHaveBeenCalledWith(1, expect.objectContaining({ duration: Motion.gentle }));
  expect(screen.getByTestId('pending-take-peek')).toBeTruthy();
});

it.each([true, null])('is simply there when Reduce Motion reads %s', async (setting) => {
  reduceMotion.mockReturnValue(setting);
  await render(peek());
  expect(timing).not.toHaveBeenCalledWith(1, expect.anything());
});
