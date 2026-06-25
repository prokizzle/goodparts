import { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack, useNavigationContainerRef, useRootNavigationState } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import * as Sentry from '@sentry/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RevenueCatProvider } from '../src/revenuecat/provider';
import { useJournalStore } from '../src/store/journalStore';
import { setupNotifications, registerForPushNotifications } from '../src/services/notifications';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { isRunningInExpoGo } from 'expo';
import {
  beforeBreadcrumb,
  buildSentryIntegrations,
  navigationIntegration,
} from '../src/services/sentry';

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  debug: __DEV__,
  environment: __DEV__ ? 'development' : 'production',
  enableAutoSessionTracking: true,
  sessionTrackingIntervalMillis: 30000,
  tracesSampleRate: 1.0,
  profilesSampleRate: 1.0,
  attachScreenshot: true,
  attachStacktrace: true,
  enableNativeCrashHandling: true,
  enableNative: true,
  enableNativeFramesTracking: !isRunningInExpoGo(),
  maxBreadcrumbs: 100,
  integrations: (defaults) => buildSentryIntegrations(defaults),
  beforeBreadcrumb,
  beforeSend(event) {
    if (__DEV__ && Platform.OS === 'ios' && process.env.JEST_WORKER_ID) {
      return null;
    }
    return event;
  },
});

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootLayout() {
  const navigationRef = useNavigationContainerRef();
  const rootNavigationState = useRootNavigationState();

  useEffect(() => {
    if (navigationRef?.current) {
      navigationIntegration.registerNavigationContainer(navigationRef);
    }
  }, [navigationRef, rootNavigationState]);

  const [fontsLoaded, fontError] = useFonts({
    'DMSerifDisplay-Regular': require('../assets/fonts/DMSerifDisplay-400.ttf'),
    'DMSans-Regular': require('../assets/fonts/DMSans-400.ttf'),
    'DMSans-Bold': require('../assets/fonts/DMSans-700.ttf'),
  });

  const initialize = useJournalStore((s) => s.initialize);
  useEffect(() => {
    initialize();
    Promise.resolve(setupNotifications()).catch(() => {});
    Promise.resolve(registerForPushNotifications()).catch(() => {});
  }, [initialize]);

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    const unsub = useJournalStore.subscribe((state) => {
      if (state.uid) Sentry.setUser({ id: state.uid });
    });
    // Fire immediately if already authenticated
    const current = useJournalStore.getState().uid;
    if (current) Sentry.setUser({ id: current });
    return unsub;
  }, []);

  if (!fontsLoaded && !fontError) return null;

  return (
    <ErrorBoundary>
      <RevenueCatProvider>
        <SafeAreaProvider>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="onboarding" />
            <Stack.Screen name="activity" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="entry" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="part" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="mention" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="prompts" options={{ animation: 'slide_from_right' }} />
          </Stack>
        </SafeAreaProvider>
      </RevenueCatProvider>
    </ErrorBoundary>
  );
}

export default Sentry.wrap(RootLayout);
