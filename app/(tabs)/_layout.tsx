import { Tabs } from 'expo-router';
import { useMemo } from 'react';
import { NativeTabBar } from '../../src/components/navigation/NativeTabBar';
import { ModelDownloadGate } from '../../src/components/ModelDownloadGate';
import { usePromptSync } from '../../src/hooks/usePromptSync';
import { RecordingProvider } from '../../src/components/recording/RecordingProvider';

export default function TabLayout() {
  // Keep server prompts live across the app while authenticated (GOO-319).
  usePromptSync();
  const screenOptions = useMemo(() => ({
    headerShown: false,
  }), []);
  return (
    <ModelDownloadGate>
      <RecordingProvider>
        <Tabs screenOptions={screenOptions} tabBar={(props) => <NativeTabBar {...props} />}>
          <Tabs.Screen name="journal" options={{ tabBarLabel: 'Journal' }} />
          <Tabs.Screen name="mentions" options={{ tabBarLabel: 'Mentions' }} />
          <Tabs.Screen name="parts" options={{ tabBarLabel: 'Parts' }} />
          <Tabs.Screen name="insights" options={{ tabBarLabel: 'Insights' }} />
          <Tabs.Screen name="settings" options={{ href: null }} />
        </Tabs>
      </RecordingProvider>
    </ModelDownloadGate>
  );
}
