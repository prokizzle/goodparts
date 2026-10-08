import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { Colors } from '../../../design-tokens/colors';
import { CollectionStateView, RefreshErrorBanner } from '../CollectionStateView';

jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});

const base = { isLoading: false, error: null, emptyText: 'Nothing yet.', onRetry: () => {} };

describe('CollectionStateView', () => {
  it('loading renders one skeleton loading region, not a spinner or copy', async () => {
    await render(<CollectionStateView {...base} isLoading />);
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.queryByText('Nothing yet.')).toBeNull();
  });

  it('error renders a Retry in on-primary ink that calls onRetry', async () => {
    const onRetry = jest.fn();
    await render(<CollectionStateView {...base} error="boom" onRetry={onRetry} />);
    expect(screen.getByText('Couldn’t load your data')).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('Retry').props.style).color).toBe(Colors.textOnPrimary);
    await fireEvent.press(screen.getByRole('button'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('empty renders the text with no button by default', async () => {
    await render(<CollectionStateView {...base} />);
    expect(screen.getByText('Nothing yet.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('empty renders one primary action when label and handler are both given', async () => {
    const onAction = jest.fn();
    await render(<CollectionStateView {...base} actionLabel="Record an entry" onAction={onAction} />);
    const label = screen.getByText('Record an entry');
    expect(StyleSheet.flatten(label.props.style).color).toBe(Colors.textOnPrimary);
    await fireEvent.press(screen.getByRole('button'));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('empty renders a tabular, muted detail line under the text when given (GOO-1007)', async () => {
    await render(<CollectionStateView {...base} detailText="4 of 6 entries · 2 of 3 days" />);
    const detail = screen.getByTestId('collection-empty-detail');
    expect(detail.props.children).toBe('4 of 6 entries · 2 of 3 days');
    const style = StyleSheet.flatten(detail.props.style);
    expect(style.fontVariant).toEqual(['tabular-nums']);
    expect(style.color).toBe(Colors.textSecondary);
  });

  it('empty renders no detail line by default', async () => {
    await render(<CollectionStateView {...base} />);
    expect(screen.queryByTestId('collection-empty-detail')).toBeNull();
  });

  it('empty ignores a label without a handler', async () => {
    await render(<CollectionStateView {...base} actionLabel="Record an entry" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('RefreshErrorBanner', () => {
  it('uses errorText on the error tint and retries on press', async () => {
    const onRetry = jest.fn();
    await render(<RefreshErrorBanner onRetry={onRetry} />);
    const text = screen.getByText(/Couldn’t refresh/);
    expect(StyleSheet.flatten(text.props.style).color).toBe(Colors.errorText);
    await fireEvent.press(screen.getByRole('button'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
