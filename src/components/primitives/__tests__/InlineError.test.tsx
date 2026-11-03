import React from 'react';
import { AccessibilityInfo, Platform, StyleSheet, type ViewStyle } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { Colors } from '../../../design-tokens/colors';
import { HitTarget } from '../../../design-tokens/spacing';
import { InlineError } from '../InlineError';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

// The row is NOT `accessible` (that would fold Retry into one iOS element), so
// role queries skip it; its props are read off the rendered root instead.
const root = () => screen.toJSON() as unknown as { props: { accessibilityRole?: string; accessibilityLiveRegion?: string; style: unknown } };

describe('InlineError', () => {
  it('renders the message in errorText inside an alert live region', async () => {
    await render(<InlineError message="Couldn’t save." />);
    expect(root().props.accessibilityRole).toBe('alert');
    expect(root().props.accessibilityLiveRegion).toBe('polite');
    expect(StyleSheet.flatten(screen.getByText('Couldn’t save.').props.style).color).toBe(Colors.errorText);
    expect(screen.queryByRole('button')).toBeNull();
  });

  // For a row that appears while the app may be away (GOO-753): its screen speaks it on return.
  it('drops the live region when liveRegion is false, and stays an alert', async () => {
    await render(<InlineError message="Couldn’t save." liveRegion={false} />);
    expect(root().props.accessibilityRole).toBe('alert');
    expect(root().props.accessibilityLiveRegion).toBeUndefined();
  });

  it('offers a 44pt Retry that calls onRetry', async () => {
    const onRetry = jest.fn();
    await render(<InlineError message="Failed" onRetry={onRetry} />);
    const retry = screen.getByRole('button', { name: 'Retry' });
    expect(StyleSheet.flatten(retry.props.style).minHeight).toBeGreaterThanOrEqual(HitTarget);
    await fireEvent.press(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('accepts a custom retry label and container style', async () => {
    await render(<InlineError message="Failed" onRetry={jest.fn()} retryLabel="Try again" style={{ marginTop: 8 }} />);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(StyleSheet.flatten(root().props.style as ViewStyle)?.marginTop).toBe(8);
  });
});

// goodparts-rmr (A11Y-06): VoiceOver reads neither the alert role nor the live region on its own,
// so the row speaks its message itself on iOS. Callers no longer each wire useAnnounceError.
describe('InlineError under VoiceOver', () => {
  let announce: jest.SpyInstance;
  beforeEach(() => {
    // The preset's AccessibilityInfo is already a jest.fn, so the spy is that same mock and
    // carries calls from earlier tests in this file until cleared.
    announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    announce.mockClear();
    jest.replaceProperty(Platform, 'OS', 'ios');
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('announces its message once when it appears', async () => {
    const view = await render(<InlineError message="Couldn’t save." />);
    await view.rerender(<InlineError message="Couldn’t save." />);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Couldn’t save.');
  });

  it('announces a changed message again', async () => {
    const view = await render(<InlineError message="Couldn’t save." />);
    await view.rerender(<InlineError message="You’re offline." />);
    expect(announce).toHaveBeenLastCalledWith('You’re offline.');
    expect(announce).toHaveBeenCalledTimes(2);
  });

  // GOO-753: a row that can appear while the app is away stays silent; its screen speaks on return.
  it('stays silent when told not to announce, keeping its live region', async () => {
    await render(<InlineError message="Couldn’t save." announce={false} />);
    expect(announce).not.toHaveBeenCalled();
    expect(root().props.accessibilityLiveRegion).toBe('polite');
  });

  it('stays silent when liveRegion is false', async () => {
    await render(<InlineError message="Couldn’t save." liveRegion={false} />);
    expect(announce).not.toHaveBeenCalled();
  });
});
