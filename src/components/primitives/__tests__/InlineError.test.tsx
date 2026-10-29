import React from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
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
