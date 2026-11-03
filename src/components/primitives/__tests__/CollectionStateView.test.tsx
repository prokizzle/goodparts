import React from 'react';
import { AccessibilityInfo, Platform, StyleSheet } from 'react-native';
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

// goodparts-rmr (DS-05): a failed load replaced the skeleton silently. The title is a heading, the
// state is a live region for TalkBack, and on iOS it speaks itself, once per failure.
describe('a failed load under a screen reader', () => {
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

  it('heads the error state and announces its title and body once', async () => {
    const view = await render(<CollectionStateView {...base} isLoading />);
    expect(announce).not.toHaveBeenCalled();
    await view.rerender(<CollectionStateView {...base} error="boom" />);
    await view.rerender(<CollectionStateView {...base} error="boom" />);
    expect(screen.getByRole('header', { name: 'Couldn’t load your data' })).toBeTruthy();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Couldn’t load your data. Check your connection and try again.');
  });

  // Tabs stay mounted: a store error fails every collection tab at once, and only the one in
  // view should speak, when it comes into view (goodparts-rmr review).
  it('waits until its screen is focused to announce', async () => {
    const view = await render(<CollectionStateView {...base} error="boom" focused={false} />);
    expect(announce).not.toHaveBeenCalled();
    await view.rerender(<CollectionStateView {...base} error="boom" focused />);
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('says nothing while loading or empty', async () => {
    await render(<CollectionStateView {...base} />);
    expect(announce).not.toHaveBeenCalled();
    expect(screen.queryByRole('header')).toBeNull();
  });

  it('holds the refresh banner until its screen is focused', async () => {
    const view = await render(<RefreshErrorBanner onRetry={jest.fn()} focused={false} />);
    expect(announce).not.toHaveBeenCalled();
    await view.rerender(<RefreshErrorBanner onRetry={jest.fn()} focused />);
    expect(announce).toHaveBeenCalledTimes(1);
  });

  it('announces the refresh banner when it appears', async () => {
    await render(<RefreshErrorBanner onRetry={jest.fn()} />);
    expect(announce).toHaveBeenCalledWith('Couldn’t refresh. Showing saved data. Tap to retry.');
  });
});
