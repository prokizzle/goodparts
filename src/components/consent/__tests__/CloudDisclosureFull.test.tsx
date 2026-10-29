import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { CloudDisclosureFull, CloudDisclosureFullSheet } from '../CloudDisclosureFull';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_FULL_TITLE,
  HEALTH_PRIVACY_URL,
} from '../../../services/cloudDisclosure';
import { addAppBreadcrumb } from '../../../services/sentry';

const mockFocusLater = jest.fn((_ref: { current: unknown }) => () => {});
jest.mock('../../../utils/accessibilityFocus', () => ({
  focusAccessibilityLater: (ref: { current: unknown }) => mockFocusLater(ref),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const heading = () => screen.getByRole('header', { name: CLOUD_DISCLOSURE_FULL_TITLE });
const privacyLink = () => screen.getByRole('link', { name: /consumer-health-privacy/ });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

describe('CloudDisclosureFull', () => {
  it('shows the full disclosure word for word under its heading', async () => {
    await render(<CloudDisclosureFull closeLabel="Back" onClose={jest.fn()} />);

    expect(heading()).toBeTruthy();
    expect(screen.getByText(CLOUD_DISCLOSURE_FULL, { exact: true })).toBeTruthy();
  });

  it('moves screen-reader focus to the heading on mount', async () => {
    await render(<CloudDisclosureFull closeLabel="Back" onClose={jest.fn()} />);

    expect(mockFocusLater).toHaveBeenCalledTimes(1);
    // The ref holds the heading's host instance: the same element, carrying the heading's props.
    const target = mockFocusLater.mock.calls[0][0].current as { props: Record<string, unknown> };
    expect(target.props.accessibilityRole).toBe('header');
    expect(target.props.children).toBe(CLOUD_DISCLOSURE_FULL_TITLE);
  });

  it('closes from its labelled control', async () => {
    const onClose = jest.fn();
    await render(<CloudDisclosureFull closeLabel="Back" onClose={onClose} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens the consumer health privacy notice', async () => {
    await render(<CloudDisclosureFull closeLabel="Close" onClose={jest.fn()} />);

    await fireEvent.press(privacyLink());

    expect(Linking.openURL).toHaveBeenCalledWith(HEALTH_PRIVACY_URL);
    expect(addAppBreadcrumb).not.toHaveBeenCalled();
  });

  it('leaves a breadcrumb when the privacy notice cannot be opened', async () => {
    (Linking.openURL as jest.Mock).mockRejectedValueOnce(new Error('no handler'));
    await render(<CloudDisclosureFull closeLabel="Close" onClose={jest.fn()} />);

    await fireEvent.press(privacyLink());

    await waitFor(() =>
      expect(addAppBreadcrumb).toHaveBeenCalledWith(
        'consent',
        'could not open health privacy notice',
        { error: 'no handler' },
        'warning',
      ),
    );
  });

  it('records a non-Error rejection as text', async () => {
    (Linking.openURL as jest.Mock).mockRejectedValueOnce('refused');
    await render(<CloudDisclosureFull closeLabel="Close" onClose={jest.fn()} />);

    await fireEvent.press(privacyLink());

    await waitFor(() =>
      expect(addAppBreadcrumb).toHaveBeenCalledWith(
        'consent',
        'could not open health privacy notice',
        { error: 'refused' },
        'warning',
      ),
    );
  });
});

describe('CloudDisclosureFullSheet', () => {
  it('renders nothing while hidden', async () => {
    await render(<CloudDisclosureFullSheet visible={false} onClose={jest.fn()} />);

    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL_TITLE)).toBeNull();
  });

  it('shows the full disclosure with a Close control while visible', async () => {
    const onClose = jest.fn();
    await render(<CloudDisclosureFullSheet visible onClose={onClose} />);

    expect(heading()).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on the platform back action', async () => {
    const onClose = jest.fn();
    await render(<CloudDisclosureFullSheet visible onClose={onClose} />);

    await fireEvent(screen.getByTestId('cloud-disclosure-sheet'), 'requestClose');

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
