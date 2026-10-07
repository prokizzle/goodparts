import * as Sentry from '@sentry/react-native';
import { pluckEntryUpdateData } from './notificationConstants';

interface BackgroundTaskInput {
  data: unknown;
  error: unknown;
}

interface TaskOptions {
  flow: string;
  errorOperation: string;
  handlerOperation: string;
  shouldLoad: (data: unknown) => boolean;
}

async function runEntryTask(
  { data, error }: BackgroundTaskInput,
  refreshEntries: () => Promise<void>,
  onStart: () => void,
  options: TaskOptions,
): Promise<void> {
  try {
    if (error) {
      Sentry.captureException(error instanceof Error ? error : new Error(String(error)), {
        tags: {
          module: 'notifications',
          phase: 'task',
          operation: options.errorOperation,
          flow: options.flow,
        },
      });
      return;
    }
    onStart();
    if (!options.shouldLoad(data)) return;

    await refreshEntries();
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        module: 'notifications',
        phase: 'task',
        operation: options.handlerOperation,
        flow: options.flow,
      },
    });
  }
}

/** Handle a silent push that reports a changed entry. */
export function handleSilentPushTask(
  input: BackgroundTaskInput,
  refreshEntries: () => Promise<void>,
  onStart: () => void,
): Promise<void> {
  return runEntryTask(input, refreshEntries, onStart, {
    flow: 'silentPushTask',
    errorOperation: 'silent_push_error',
    handlerOperation: 'silent_push_handler',
    shouldLoad: (data) => Boolean(pluckEntryUpdateData(data)),
  });
}

/** Refresh entries after the OS wakes background processing. */
export function handleEntryProcessingTask(
  input: BackgroundTaskInput,
  refreshEntries: () => Promise<void>,
  onStart: () => void,
): Promise<void> {
  return runEntryTask(input, refreshEntries, onStart, {
    flow: 'entryProcessingTask',
    errorOperation: 'entry_processing_error',
    handlerOperation: 'entry_processing_handler',
    shouldLoad: () => true,
  });
}
