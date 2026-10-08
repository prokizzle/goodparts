import { fireEvent, render, screen } from '@testing-library/react-native';

import { ANALYTICS_SHEET_TITLE, AnalyticsConsentSheet } from '../AnalyticsConsentSheet';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';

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

beforeEach(() => jest.clearAllMocks());

describe('AnalyticsConsentSheet', () => {
  it('shows the disclosure under its heading, and moves screen-reader focus there', async () => {
    await render(<AnalyticsConsentSheet visible onAllow={jest.fn()} onNotNow={jest.fn()} />);
    expect(screen.getByRole('header', { name: ANALYTICS_SHEET_TITLE })).toBeTruthy();
    expect(screen.getByText(ANALYTICS_DISCLOSURE_TEXT, { exact: true })).toBeTruthy();
    const target = mockFocusLater.mock.calls[0][0].current as { props: Record<string, unknown> };
    expect(target.props.accessibilityRole).toBe('header');
  });

  it('passes the answers through, and treats a dismissal as Not now', async () => {
    const onAllow = jest.fn();
    const onNotNow = jest.fn();
    await render(<AnalyticsConsentSheet visible onAllow={onAllow} onNotNow={onNotNow} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Allow' }));
    expect(onAllow).toHaveBeenCalledTimes(1);
    await fireEvent(screen.getByTestId('analytics-consent-sheet'), 'requestClose');
    expect(onNotNow).toHaveBeenCalledTimes(1);
  });

  it('holds the answers while one is saved', async () => {
    await render(<AnalyticsConsentSheet visible busy onAllow={jest.fn()} onNotNow={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Allow' }).props.accessibilityState).toMatchObject({ busy: true });
  });

  it('renders nothing while hidden', async () => {
    await render(<AnalyticsConsentSheet visible={false} onAllow={jest.fn()} onNotNow={jest.fn()} />);
    expect(screen.queryByText(ANALYTICS_DISCLOSURE_TEXT)).toBeNull();
  });
});
