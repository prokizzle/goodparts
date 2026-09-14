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

    await waitFor(() => expect(screen.getByText('Retry failed. Network down')).toBeTruthy());
    expect(alertSpy).not.toHaveBeenCalled();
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
