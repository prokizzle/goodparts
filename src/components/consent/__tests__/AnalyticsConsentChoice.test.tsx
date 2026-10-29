import { Linking, StyleSheet } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { AnalyticsConsentChoice } from '../AnalyticsConsentChoice';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';
import { HEALTH_PRIVACY_URL } from '../../../services/cloudDisclosure';
import { addAppBreadcrumb } from '../../../services/sentry';

jest.mock('../../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const allow = () => screen.getByRole('button', { name: 'Allow' });
const notNow = () => screen.getByRole('button', { name: 'Not now' });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

describe('AnalyticsConsentChoice', () => {
  it('shows the signed disclosure word for word', async () => {
    await render(<AnalyticsConsentChoice onAllow={jest.fn()} onNotNow={jest.fn()} />);
    expect(screen.getByText(ANALYTICS_DISCLOSURE_TEXT, { exact: true })).toBeTruthy();
  });

  it('gives Allow and Not now the same style: equally prominent', async () => {
    await render(<AnalyticsConsentChoice onAllow={jest.fn()} onNotNow={jest.fn()} />);
    expect(StyleSheet.flatten(allow().props.style)).toEqual(StyleSheet.flatten(notNow().props.style));
    const label = (name: string) => StyleSheet.flatten(screen.getByText(name).props.style);
    expect(label('Allow')).toEqual(label('Not now'));
  });

  it('answers through the matching callback', async () => {
    const onAllow = jest.fn();
    const onNotNow = jest.fn();
    await render(<AnalyticsConsentChoice onAllow={onAllow} onNotNow={onNotNow} />);
    await fireEvent.press(allow());
    expect(onAllow).toHaveBeenCalledTimes(1);
    await fireEvent.press(notNow());
    expect(onNotNow).toHaveBeenCalledTimes(1);
  });

  it('holds both answers while one is saved, and says Allow is busy', async () => {
    const onAllow = jest.fn();
    const onNotNow = jest.fn();
    await render(<AnalyticsConsentChoice busy onAllow={onAllow} onNotNow={onNotNow} />);
    expect(allow().props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(notNow().props.accessibilityState).toMatchObject({ disabled: true, busy: false });
    await fireEvent.press(allow());
    await fireEvent.press(notNow());
    expect(onAllow).not.toHaveBeenCalled();
    expect(onNotNow).not.toHaveBeenCalled();
  });

  it('opens the consumer health privacy notice, and notes a link that would not open', async () => {
    await render(<AnalyticsConsentChoice onAllow={jest.fn()} onNotNow={jest.fn()} />);
    const link = screen.getByRole('link', { name: /consumer-health-privacy/ });
    await fireEvent.press(link);
    expect(Linking.openURL).toHaveBeenCalledWith(HEALTH_PRIVACY_URL);

    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('no handler'));
    await fireEvent.press(link);
    await waitFor(() => expect(addAppBreadcrumb).toHaveBeenCalledWith(
      'consent', 'could not open health privacy notice', { error: 'no handler' }, 'warning',
    ));
    jest.mocked(Linking.openURL).mockRejectedValueOnce('odd');
    await fireEvent.press(link);
    await waitFor(() => expect(addAppBreadcrumb).toHaveBeenLastCalledWith(
      'consent', 'could not open health privacy notice', { error: 'odd' }, 'warning',
    ));
  });
});
