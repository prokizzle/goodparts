import { Stack } from 'expo-router';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';

export default function ActivityLayout() {
  return (
    <ErrorBoundary fallbackTitle="Activity couldn't load">
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="queue" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="[id]" options={{ animation: 'slide_from_right' }} />
      </Stack>
    </ErrorBoundary>
  );
}
