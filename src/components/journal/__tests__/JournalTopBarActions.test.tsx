import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { JournalTopBarActions } from '../JournalTopBarActions';

jest.mock('../../../theme/ThemeContext', () =>
  require('./journalTabMocks').journalTabModuleMocks.themeContext(),
);
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));
jest.mock('../ProcessingRing', () => ({ ProcessingRing: () => null }));

const base = {
  isPro: true,
  activityCount: 0,
  inFlightCount: 0,
  failedCount: 0,
  onOpenPro: jest.fn(),
  onOpenSettings: jest.fn(),
  onOpenActivity: jest.fn(),
};

describe('JournalTopBarActions activity badge (GOO-941)', () => {
  it('shows no badge and a bare label when nothing is owed a tap', async () => {
    await render(<JournalTopBarActions {...base} />);
    expect(screen.getByRole('button', { name: 'Activity' })).toBeTruthy();
    expect(screen.queryByText(/^\d/)).toBeNull();
  });

  it('counts open decisions and failures on the badge, and names both in the label', async () => {
    await render(<JournalTopBarActions {...base} activityCount={1} failedCount={1} needsYouCount={2} />);
    expect(
      screen.getByRole('button', { name: 'Activity, 2 decisions waiting, 1 needs attention' }),
    ).toBeTruthy();
    // Hidden from assistive tech: the button's label already says it.
    expect(screen.queryByText('3')).toBeNull();
    expect(screen.getByText('3', { includeHiddenElements: true })).toBeTruthy();
  });

  it('shows decisions alone, with nothing in flight', async () => {
    await render(<JournalTopBarActions {...base} needsYouCount={1} />);
    expect(screen.getByRole('button', { name: 'Activity, 1 decision waiting' })).toBeTruthy();
    expect(screen.getByText('1', { includeHiddenElements: true })).toBeTruthy();
  });
});
