jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

import * as Sentry from '@sentry/react-native';
import { handleEntryProcessingTask, handleSilentPushTask } from '../entryNotificationTasks';

const loadAll = jest.fn();
const noLog = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
});

describe('handleSilentPushTask', () => {
  it('refreshes only for an entry update', async () => {
    await handleSilentPushTask({ data: { type: 'entry_updated', entryId: 'e1' }, error: null }, loadAll, noLog);
    expect(loadAll).toHaveBeenCalledTimes(1);

    loadAll.mockClear();
    await handleSilentPushTask({ data: { type: 'other' }, error: null }, loadAll, noLog);
    expect(loadAll).not.toHaveBeenCalled();
  });

  it('reports task errors as errors and skips the refresh', async () => {
    await handleSilentPushTask({ data: null, error: 'offline' }, loadAll, noLog);
    expect(loadAll).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(new Error('offline'), {
      tags: expect.objectContaining({ operation: 'silent_push_error', flow: 'silentPushTask' }),
    });
  });
});

describe('handleEntryProcessingTask', () => {
  it('refreshes entries regardless of task data', async () => {
    await handleEntryProcessingTask({ data: null, error: null }, loadAll, noLog);
    expect(loadAll).toHaveBeenCalledTimes(1);
  });

  it('reports an Error task failure without refreshing', async () => {
    const failure = new Error('task failed');
    await handleEntryProcessingTask({ data: null, error: failure }, loadAll, noLog);
    expect(loadAll).not.toHaveBeenCalled();
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, {
      tags: expect.objectContaining({ operation: 'entry_processing_error', flow: 'entryProcessingTask' }),
    });
  });

  it('reports refresh failures at the handler boundary', async () => {
    const failure = new Error('load failed');
    loadAll.mockRejectedValueOnce(failure);
    await handleEntryProcessingTask({ data: null, error: null }, loadAll, noLog);
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, {
      tags: expect.objectContaining({ operation: 'entry_processing_handler', flow: 'entryProcessingTask' }),
    });
  });
});
