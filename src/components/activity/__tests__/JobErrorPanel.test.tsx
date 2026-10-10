import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import { JobErrorPanel } from '../JobErrorPanel';
import type { PipelineJob } from '../../../data/pipeline';

const mockRetryEntry = jest.fn();

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: { retryEntry: typeof mockRetryEntry }) => unknown) =>
    selector({ retryEntry: mockRetryEntry }),
}));

jest.mock('../../../theme/ThemeContext', () => {
  const { ColorsDark } = jest.requireActual<typeof import('../../../design-tokens/colors')>(
    '../../../design-tokens/colors',
  );
  const { makeTypography } = jest.requireActual<typeof import('../../../design-tokens/typography')>(
    '../../../design-tokens/typography',
  );
  return { useTheme: () => ({ colors: ColorsDark, type: makeTypography(ColorsDark) }) };
});

const mockIcon = jest.fn();
jest.mock('../../GoodPartsIcon', () => ({
  GoodPartsIcon: (props: unknown) => {
    mockIcon(props);
    return null;
  },
}));

const job = { id: 'job-1', error: 'The analysis stopped.' } as PipelineJob;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('JobErrorPanel', () => {
  it('draws the retry icon in the themed on-primary ink, not a literal white', async () => {
    const { ColorsDark } = jest.requireActual('../../../design-tokens/colors');
    await render(<JobErrorPanel job={job} />);
    expect(mockIcon).toHaveBeenCalledWith(expect.objectContaining({ color: ColorsDark.textOnPrimary }));
  });

  it('shows a failed retry inline in the card instead of a system Alert', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockRetryEntry.mockRejectedValueOnce(new Error('Network down'));
    await render(<JobErrorPanel job={job} />);

    await fireEvent.press(screen.getByRole('button'));

    // The raw error text no longer reaches the card: it used to be interpolated, which put
    // `reanalyze_daily_quota_exceeded [code=P0001]` in front of the user (GOO-659).
    await waitFor(() => expect(screen.getByText('Retry failed. Please try again.')).toBeTruthy());
    expect(screen.queryByText(/Network down/)).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  // GRK-17: Retry on an entry under a begun delete is refused with entry_deleting.
  it('says the entry is being deleted for an entry_deleting refusal, and keeps it out of Sentry', async () => {
    const Sentry = require('@sentry/react-native');
    Sentry.captureException.mockClear();
    mockRetryEntry.mockRejectedValueOnce(new Error('entry_deleting [code=P0001]'));
    await render(<JobErrorPanel job={job} />);

    await fireEvent.press(screen.getByRole('button'));

    await waitFor(() => expect(screen.getByText('This entry is being deleted. Delete it again to finish.')).toBeTruthy());
    expect(screen.queryByText('Retry failed. Please try again.')).toBeNull();
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('tells the user about the daily allowance and does not report it to Sentry', async () => {
    const Sentry = require('@sentry/react-native');
    Sentry.captureException.mockClear();
    mockRetryEntry.mockRejectedValueOnce(
      new Error('reanalyze_daily_quota_exceeded [code=P0001]'),
    );
    await render(<JobErrorPanel job={job} />);

    await fireEvent.press(screen.getByRole('button'));

    await waitFor(() =>
      expect(
        screen.getByText("You've re-run the analysis five times today. You can run more tomorrow."),
      ).toBeTruthy(),
    );
    // A product limit working correctly is not a fault report.
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('uses a generic message for a non-Error rejection and clears it on a successful retry', async () => {
    mockRetryEntry.mockRejectedValueOnce('nope').mockResolvedValueOnce(undefined);
    await render(<JobErrorPanel job={{ ...job, error: undefined } as PipelineJob} />);
    expect(screen.getByText('Processing did not complete.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByText('Retry failed. Please try again.')).toBeTruthy());

    await fireEvent.press(screen.getByRole('button'));
    await waitFor(() => expect(screen.queryByText('Retry failed. Please try again.')).toBeNull());
    expect(mockRetryEntry).toHaveBeenCalledTimes(2);
  });
});
