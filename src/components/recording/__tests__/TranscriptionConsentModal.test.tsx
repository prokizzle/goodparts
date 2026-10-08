import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

import { TranscriptionConsentModal } from '../TranscriptionConsentModal';
import { ON_DEVICE_TRANSCRIPTION_SELECTABLE } from '../../../services/transcription/transcriberConfig';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_FULL_TITLE,
  CLOUD_DISCLOSURE_LINK_LABEL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TITLE,
} from '../../../services/cloudDisclosure';

const mockFocusLater = jest.fn((_ref: { current: unknown }) => () => {});
jest.mock('../../../utils/accessibilityFocus', () => ({
  focusAccessibilityLater: (ref: { current: unknown }) => mockFocusLater(ref),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));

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
// v1 (GOO-574): with no second engine to fall back to, declining means "not this take", and
// the label says so. Derived from the same constant the component reads, so flipping it back
// moves this test with it rather than leaving a stale string to chase.
const DECLINE = ON_DEVICE_TRANSCRIPTION_SELECTABLE
  ? 'Keep transcription on device'
  : 'Do not transcribe this recording';

const seeDetails = () => screen.getByRole('link', { name: CLOUD_DISCLOSURE_LINK_LABEL });
const back = () => screen.getByRole('button', { name: 'Back' });

async function renderModal(visible = true) {
  const onAccept = jest.fn();
  const onDecline = jest.fn();
  const view = await render(
    <TranscriptionConsentModal visible={visible} onAccept={onAccept} onDecline={onDecline} />,
  );
  const rerender = (next: boolean) =>
    view.rerender(<TranscriptionConsentModal visible={next} onAccept={onAccept} onDecline={onDecline} />);
  return { onAccept, onDecline, rerender };
}

function expectSummaryView() {
  expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_TITLE })).toBeTruthy();
  expect(screen.getByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toBeTruthy();
  expect(screen.queryByText(CLOUD_DISCLOSURE_FULL)).toBeNull();
}

beforeEach(() => jest.clearAllMocks());

describe('TranscriptionConsentModal, layered disclosure (GOO-1003)', () => {
  it('opens on the hashed title and summary, not the full text', async () => {
    await renderModal();

    expectSummaryView();
    expect(screen.getByLabelText(ACCEPT)).toBeTruthy();
    expect(screen.getByLabelText(DECLINE)).toBeTruthy();
  });

  it('swaps the full text in place, focuses its heading, and Back returns, without granting or declining', async () => {
    const { onAccept, onDecline } = await renderModal();

    await fireEvent.press(seeDetails());

    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_FULL_TITLE })).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_FULL, { exact: true })).toBeTruthy();
    expect(screen.queryByText(CLOUD_DISCLOSURE_SUMMARY)).toBeNull();
    expect(mockFocusLater).toHaveBeenCalledTimes(1);

    await fireEvent.press(back());

    expectSummaryView();
    expect(onAccept).not.toHaveBeenCalled();
    expect(onDecline).not.toHaveBeenCalled();
  });

  it('treats the platform back action on the full text as Back, not as a decline', async () => {
    const { onAccept, onDecline } = await renderModal();
    await fireEvent.press(seeDetails());

    await fireEvent(screen.getByTestId('transcription-consent-modal'), 'requestClose');

    expectSummaryView();
    expect(onDecline).not.toHaveBeenCalled();
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('declines on the platform back action from the summary', async () => {
    const { onAccept, onDecline } = await renderModal();

    await fireEvent(screen.getByTestId('transcription-consent-modal'), 'requestClose');

    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it('grants from the summary after the full text was read', async () => {
    const { onAccept, onDecline } = await renderModal();
    await fireEvent.press(seeDetails());
    await fireEvent.press(back());

    await fireEvent.press(screen.getByLabelText(ACCEPT));

    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).not.toHaveBeenCalled();
  });

  it('does not move focus on first open, and returns it to See details after Back', async () => {
    await renderModal();
    expect(mockFocusLater).not.toHaveBeenCalled();

    await fireEvent.press(seeDetails());
    await fireEvent.press(back());

    // Heading on the way in, the link on the way back: never the unmounted Back control.
    expect(mockFocusLater).toHaveBeenCalledTimes(2);
    expect(mockFocusLater.mock.calls[1][0].current).toBeTruthy();
  });

  it('returns focus to See details after the platform back action on the full text', async () => {
    await renderModal();
    await fireEvent.press(seeDetails());

    await fireEvent(screen.getByTestId('transcription-consent-modal'), 'requestClose');

    expect(mockFocusLater).toHaveBeenCalledTimes(2);
  });

  it('starts each view at the top: the scroll view is fresh on every swap', async () => {
    await renderModal();
    const summaryScroll = screen.getByTestId('transcription-consent-scroll');

    await fireEvent.press(seeDetails());
    const fullScroll = screen.getByTestId('transcription-consent-scroll');
    expect(fullScroll).not.toBe(summaryScroll);

    await fireEvent.press(back());
    expect(screen.getByTestId('transcription-consent-scroll')).not.toBe(fullScroll);
  });

  it('opens on the summary again after being hidden on the full text', async () => {
    const { rerender } = await renderModal();
    await fireEvent.press(seeDetails());

    await rerender(false);
    await rerender(true);

    expectSummaryView();
  });
});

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
