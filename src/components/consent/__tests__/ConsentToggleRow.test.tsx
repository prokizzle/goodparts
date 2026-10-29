import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ConsentToggleRow } from '../ConsentToggleRow';
import { CONSENT_LEARN_MORE_LABEL, CONSENT_ROW_LABEL, CONSENT_ROW_SUMMARY } from '../consentToggleCopy';
import {
  CLOUD_DISCLOSURE_FULL,
  CLOUD_DISCLOSURE_SUMMARY,
  CLOUD_DISCLOSURE_TEXT,
  CLOUD_DISCLOSURE_TITLE,
  HEALTH_PRIVACY_URL,
} from '../../../services/cloudDisclosure';
import { ANALYTICS_DISCLOSURE_TEXT } from '../../../services/analyticsDisclosure';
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

const collectionSwitch = () => screen.getByRole('switch', { name: CONSENT_ROW_LABEL.collection });
const learnMore = (kind: 'collection' | 'analytics') =>
  screen.getByRole('link', { name: `${CONSENT_LEARN_MORE_LABEL}: ${CONSENT_ROW_LABEL[kind]}` });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});

describe('consent row summaries (GOO-918)', () => {
  it('are verbatim excerpts of the signed texts, so they cannot drift from what a grant attests', () => {
    expect(CONSENT_ROW_SUMMARY.collection).toBe(CLOUD_DISCLOSURE_SUMMARY);
    expect(CLOUD_DISCLOSURE_TEXT).toContain(CONSENT_ROW_SUMMARY.collection);
    expect(CONSENT_ROW_SUMMARY.analytics).toBe(
      'They never include journal content, recordings, transcripts, names, prices or session replays, and are never used for advertising or shared with ad networks.',
    );
    expect(ANALYTICS_DISCLOSURE_TEXT).toContain(CONSENT_ROW_SUMMARY.analytics);
  });

  it.each(['collection', 'analytics'] as const)('shows the %s summary under the label, before Learn more', async (kind) => {
    await render(<ConsentToggleRow kind={kind} value={false} onValueChange={jest.fn()} />);
    expect(screen.getByText(CONSENT_ROW_SUMMARY[kind])).toBeTruthy();
    expect(learnMore(kind)).toBeTruthy();
  });
});

describe('ConsentToggleRow', () => {
  it('labels each kind with the row copy Nick chose', () => {
    expect(CONSENT_ROW_LABEL.collection).toBe('Store and analyse your journal in the cloud');
    expect(CONSENT_ROW_LABEL.analytics).toBe('Usage analytics (no content)');
    expect(CONSENT_LEARN_MORE_LABEL).toBe('Learn more');
  });

  it('shows its label and value, and reports a change without deciding what it means', async () => {
    const onValueChange = jest.fn();
    await render(<ConsentToggleRow kind="collection" value={false} onValueChange={onValueChange} />);

    expect(screen.getByText(CONSENT_ROW_LABEL.collection)).toBeTruthy();
    expect(collectionSwitch().props.value).toBe(false);
    await fireEvent(collectionSwitch(), 'valueChange', true);
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  it('holds the switch while disabled, and shows a caption in the error tone when asked', async () => {
    await render(
      <ConsentToggleRow kind="collection" value onValueChange={jest.fn()} disabled caption="Could not save." captionTone="error" />,
    );
    expect(collectionSwitch().props.disabled).toBe(true);
    expect(collectionSwitch().props.value).toBe(true);
    expect(screen.getByText('Could not save.')).toBeTruthy();
  });

  it('takes a label override for a compact surface, keeping the switch named by it', async () => {
    await render(<ConsentToggleRow kind="collection" value={false} onValueChange={jest.fn()} label="Allow cloud storage" />);
    expect(screen.getByRole('switch', { name: 'Allow cloud storage' })).toBeTruthy();
    expect(screen.getByRole('link', { name: `${CONSENT_LEARN_MORE_LABEL}: Allow cloud storage` })).toBeTruthy();
  });

  it('opens the complete signed collection text: title, summary and full text, everything the hash covers', async () => {
    const onValueChange = jest.fn();
    await render(<ConsentToggleRow kind="collection" value={false} onValueChange={onValueChange} />);
    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL)).toBeNull();

    await fireEvent.press(learnMore('collection'));

    expect(screen.getByRole('header', { name: CLOUD_DISCLOSURE_TITLE })).toBeTruthy();
    // The summary is on the row (its one-line excerpt) and on the sheet.
    expect(screen.getAllByText(CLOUD_DISCLOSURE_SUMMARY, { exact: true })).toHaveLength(2);
    expect(screen.getByText(CLOUD_DISCLOSURE_FULL, { exact: true })).toBeTruthy();
    // Every signed string is on the sheet, so a grant made after reading it attests the hashed text.
    for (const part of CLOUD_DISCLOSURE_TEXT.split('\n\n')) {
      expect(screen.getAllByText(part, { exact: true }).length).toBeGreaterThan(0);
    }
    // Reading never answers.
    expect(onValueChange).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByText(CLOUD_DISCLOSURE_FULL)).toBeNull());
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('opens the analytics disclosure whole', async () => {
    await render(<ConsentToggleRow kind="analytics" value={false} onValueChange={jest.fn()} />);
    await fireEvent.press(learnMore('analytics'));
    expect(screen.getByText(ANALYTICS_DISCLOSURE_TEXT, { exact: true })).toBeTruthy();
    expect(screen.queryByText(CLOUD_DISCLOSURE_FULL)).toBeNull();
  });

  it('closes the sheet on a system dismissal too', async () => {
    await render(<ConsentToggleRow kind="analytics" value={false} onValueChange={jest.fn()} />);
    await fireEvent.press(learnMore('analytics'));
    await fireEvent(screen.getByTestId('consent-full-text-sheet'), 'requestClose');
    await waitFor(() => expect(screen.queryByText(ANALYTICS_DISCLOSURE_TEXT)).toBeNull());
  });

  it('moves screen-reader focus to the sheet heading, and back to the link once it closes', async () => {
    await render(<ConsentToggleRow kind="collection" value={false} onValueChange={jest.fn()} />);
    expect(mockFocusLater).not.toHaveBeenCalled();
    await fireEvent.press(learnMore('collection'));
    const target = mockFocusLater.mock.calls[0][0].current as { props: Record<string, unknown> };
    expect(target.props.accessibilityRole).toBe('header');

    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    const back = mockFocusLater.mock.calls.at(-1)?.[0].current as { props: Record<string, unknown> };
    expect(back.props.accessibilityRole).toBe('link');
  });

  it('opens the consumer health privacy notice from the sheet, and notes a failure to open it', async () => {
    jest.mocked(Linking.openURL).mockRejectedValueOnce(new Error('no handler')).mockRejectedValueOnce('odd');
    await render(<ConsentToggleRow kind="collection" value={false} onValueChange={jest.fn()} />);
    await fireEvent.press(learnMore('collection'));
    const link = screen.getByRole('link', { name: /consumer-health-privacy/ });

    await fireEvent.press(link);
    await fireEvent.press(link);

    expect(Linking.openURL).toHaveBeenCalledWith(HEALTH_PRIVACY_URL);
    await waitFor(() => expect(addAppBreadcrumb).toHaveBeenCalledTimes(2));
    expect(addAppBreadcrumb).toHaveBeenCalledWith('consent', 'could not open health privacy notice', { error: 'no handler' }, 'warning');
    expect(addAppBreadcrumb).toHaveBeenCalledWith('consent', 'could not open health privacy notice', { error: 'odd' }, 'warning');
  });
});
