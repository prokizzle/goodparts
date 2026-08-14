import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { TranscriptionConsentModal } from '../TranscriptionConsentModal';

jest.mock('../../../theme/ThemeContext', () => {
  // The honest mock for `type`: the real makeTypography over the mock palette,
  // so the component sees exactly the shape production hands it (GOO-435).
  const { Colors } = jest.requireActual<typeof import('../../../design-tokens/colors')>(
    '../../../design-tokens/colors',
  );
  const { makeTypography } = jest.requireActual<
    typeof import('../../../design-tokens/typography')
  >('../../../design-tokens/typography');
  const colors = {
    ...Colors,
    textPrimary: '#222',
    textSecondary: '#555',
    primary: '#3f5038',
    textOnPrimary: '#fff',
    surfaceCard: '#fff',
  };
  return {
    useTheme: () => ({ colors, type: makeTypography(colors) }),
  };
});

// The two controls are only ever reached by their accessibility labels. The label is the
// contract a screen reader depends on; the visible copy on each button ("Continue with cloud"
// / "Keep it on my device") is presentation, free to be reworded without breaking anyone.
// Querying by label rather than by visible text keeps this file testing the contract.
const ACCEPT = 'Use cloud transcription';
const DECLINE = 'Keep transcription on device';

describe('TranscriptionConsentModal', () => {
  it('fires onAccept (not onDecline) when the accept button is pressed', async () => {
    const onAccept = jest.fn();
    const onDecline = jest.fn();
    await render(
      <TranscriptionConsentModal visible onAccept={onAccept} onDecline={onDecline} />,
    );
    await fireEvent.press(screen.getByLabelText(ACCEPT));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).not.toHaveBeenCalled();
  });

  it('fires onDecline (not onAccept) when the decline button is pressed', async () => {
    const onAccept = jest.fn();
    const onDecline = jest.fn();
    await render(
      <TranscriptionConsentModal visible onAccept={onAccept} onDecline={onDecline} />,
    );
    await fireEvent.press(screen.getByLabelText(DECLINE));
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });
});
