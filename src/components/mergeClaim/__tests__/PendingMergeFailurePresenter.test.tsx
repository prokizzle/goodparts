import React from 'react';
import { Alert } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';

import { PendingMergeFailurePresenter } from '../PendingMergeFailurePresenter';
import { useJournalStore } from '../../../store/journalStore';

jest.mock('../../../store/journalStore', () => ({ useJournalStore: jest.fn() }));

const mockUseJournalStore = useJournalStore as unknown as jest.Mock;
const dismiss = jest.fn();
const notice = {
  reason: 'claim_not_found',
  title: 'Earlier entries still need help',
  message: 'Your earlier entries could not be moved into this account before the transfer expired.',
};

describe('PendingMergeFailurePresenter', () => {
  let alertSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  afterEach(() => alertSpy.mockRestore());

  it('alerts once and clears the notice', async () => {
    mockUseJournalStore.mockImplementation((selector: (state: unknown) => unknown) =>
      selector({
        pendingMergeFailureNotice: notice,
        dismissPendingMergeFailureNotice: dismiss,
      }),
    );

    render(<PendingMergeFailurePresenter />);

    await waitFor(() => {
      expect(dismiss).toHaveBeenCalledTimes(1);
      expect(alertSpy).toHaveBeenCalledWith(notice.title, notice.message);
    });
  });

  it('stays silent with no notice', () => {
    mockUseJournalStore.mockImplementation((selector: (state: unknown) => unknown) =>
      selector({
        pendingMergeFailureNotice: null,
        dismissPendingMergeFailureNotice: dismiss,
      }),
    );

    render(<PendingMergeFailurePresenter />);

    expect(dismiss).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });
});
