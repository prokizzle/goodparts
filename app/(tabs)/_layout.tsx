import { Tabs } from 'expo-router';
import { useMemo } from 'react';
import { NativeTabBar } from '../../src/components/navigation/NativeTabBar';
import { usePromptSync } from '../../src/hooks/usePromptSync';
import { RecordingProvider } from '../../src/components/recording/RecordingProvider';

export default function TabLayout() {
  // Keep server prompts live across the app while authenticated (GOO-319).
  usePromptSync();
  const screenOptions = useMemo(() => ({
    headerShown: false,
  }), []);
  // The voice model warms in the background (owned by RecordingProvider) — the tabs
  // render immediately. The record affordance gates on model readiness, so a slow or
  // failed model download never walls off the whole app (Guideline 2.1).
  return (
    <RecordingProvider>
      <Tabs screenOptions={screenOptions} tabBar={(props) => <NativeTabBar {...props} />}>
        <Tabs.Screen name="journal" options={{ tabBarLabel: 'Journal' }} />
        <Tabs.Screen name="mentions" options={{ tabBarLabel: 'Mentions' }} />
        <Tabs.Screen name="parts" options={{ tabBarLabel: 'Parts' }} />
        <Tabs.Screen name="insights" options={{ tabBarLabel: 'Insights' }} />
        <Tabs.Screen name="settings" options={{ href: null }} />
      </Tabs>
    </RecordingProvider>
  );
}
