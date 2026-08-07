import { Tabs } from 'expo-router';
import { useMemo } from 'react';
import { NativeTabBar } from '../../src/components/navigation/NativeTabBar';
import { AppTopBar } from '../../src/components/navigation/AppTopBar';
import { LiveActivityBridge } from '../../src/components/navigation/LiveActivityBridge';
import { PipelineJobsProvider } from '../../src/components/navigation/PipelineJobsProvider';
import { AppTopBarInsetProvider } from '../../src/components/navigation/AppTopBarInsetContext';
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
  //
  // AppTopBar renders as a SIBLING of <Tabs>, not as a navigator header: it must
  // survive tab switches so the activity drawer keeps its state. It is inside
  // RecordingProvider because it uses useRecording() for the paywall.
  return (
    <RecordingProvider>
      <PipelineJobsProvider>
        {/* Wraps the bar AND the tabs: the bar publishes its peek height, the screens
            pad by it. Both halves must sit inside the same provider (GOO-368). */}
        <AppTopBarInsetProvider>
          <AppTopBar />
          <LiveActivityBridge />
          <Tabs screenOptions={screenOptions} tabBar={(props) => <NativeTabBar {...props} />}>
            <Tabs.Screen name="journal" options={{ tabBarLabel: 'Journal' }} />
            <Tabs.Screen name="mentions" options={{ tabBarLabel: 'Mentions' }} />
            <Tabs.Screen name="parts" options={{ tabBarLabel: 'Parts' }} />
            <Tabs.Screen name="insights" options={{ tabBarLabel: 'Insights' }} />
            <Tabs.Screen name="settings" options={{ href: null }} />
          </Tabs>
        </AppTopBarInsetProvider>
      </PipelineJobsProvider>
    </RecordingProvider>
  );
}
