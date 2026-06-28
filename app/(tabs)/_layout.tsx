import { Tabs } from 'expo-router';
import { useMemo } from 'react';
import { NativeTabBar } from '../../src/components/navigation/NativeTabBar';
import { ModelDownloadGate } from '../../src/components/ModelDownloadGate';

export default function TabLayout() {
  const screenOptions = useMemo(() => ({
    headerShown: false,
  }), []);
  return (
    <ModelDownloadGate>
      <Tabs screenOptions={screenOptions} tabBar={(props) => <NativeTabBar {...props} />}>
        <Tabs.Screen name="journal" options={{ tabBarLabel: 'Journal' }} />
        <Tabs.Screen name="mentions" options={{ tabBarLabel: 'Mentions' }} />
        <Tabs.Screen name="parts" options={{ tabBarLabel: 'Parts' }} />
        <Tabs.Screen name="insights" options={{ tabBarLabel: 'Insights' }} />
        <Tabs.Screen name="settings" options={{ href: null }} />
      </Tabs>
    </ModelDownloadGate>
  );
}
