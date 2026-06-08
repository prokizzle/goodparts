import * as Notifications from 'expo-notifications';
import * as Sentry from '@sentry/react-native';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

const SILENT_PUSH_TASK = 'SILENT_PUSH_TASK';
const ENTRY_PROCESSING_TASK = 'ENTRY_PROCESSING_TASK';

TaskManager.defineTask(SILENT_PUSH_TASK, async ({ data, error }) => {
  try {
    if (error) {
      Sentry.captureException(
        error instanceof Error ? error : new Error(String(error)),
        {
          tags: {
            module: 'notifications',
            phase: 'task',
            operation: 'silent_push_error',
            flow: 'silentPushTask',
          },
        }
      );
      return;
    }
    if (__DEV__) console.log('Silent push received:', data);
    // The cloud function sends { type: 'entry_updated', entryId: '...' }
    if ((data as any)?.type === 'entry_updated') {
      // Reload entries from Firestore to get updated analysis
      const { useJournalStore } = await import('../store/journalStore');
      await useJournalStore.getState().loadAll();
    }
  } catch (e) {
    Sentry.captureException(e, {
      tags: {
        module: 'notifications',
        phase: 'task',
        operation: 'silent_push_handler',
        flow: 'silentPushTask',
      },
    });
  }
});

TaskManager.defineTask(ENTRY_PROCESSING_TASK, async ({ data, error }) => {
  try {
    if (error) {
      Sentry.captureException(
        error instanceof Error ? error : new Error(String(error)),
        {
          tags: {
            module: 'notifications',
            phase: 'task',
            operation: 'entry_processing_error',
            flow: 'entryProcessingTask',
          },
        }
      );
      return;
    }
    if (__DEV__) console.log('Background entry processing triggered');
    const { useJournalStore } = await import('../store/journalStore');
    await useJournalStore.getState().loadAll();
  } catch (e) {
    Sentry.captureException(e, {
      tags: {
        module: 'notifications',
        phase: 'task',
        operation: 'entry_processing_handler',
        flow: 'entryProcessingTask',
      },
    });
  }
});

export async function registerForPushNotifications(): Promise<string | null> {
  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    const tokenData = await Notifications.getExpoPushTokenAsync();
    if (__DEV__) console.log('Expo push token:', tokenData.data);
    return tokenData.data;
  } catch (e) {
    Sentry.captureException(e, {
      tags: {
        module: 'notifications',
        phase: 'register',
        operation: 'push_token',
        flow: 'notifications',
      },
    });
    console.error('Failed to get push token:', e);
    return null;
  }
}

export async function setupNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'GoodParts',
      importance: Notifications.AndroidImportance.MAX,
    });
  }
}
