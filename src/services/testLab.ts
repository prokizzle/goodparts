// goodparts-p71g: JS face of the modules/test-lab local Expo module (Android only).
import { Platform } from 'react-native';
import { requireNativeModule } from 'expo-modules-core';
import type { AndroidBuildConstants } from './testLabDevice';
import { detectTestLab } from './testLabState';

interface TestLabNativeModule {
  testLabSetting(): string | null;
}

// The setting cannot change while the app runs, so it is read at most once per launch.
let cached: boolean | undefined;

/**
 * True when this launch runs on a Firebase Test Lab device (Play's pre-launch report). iOS never
 * loads the module. A binary that predates it throws in requireNativeModule; detectTestLab then
 * relies on the build constants alone.
 */
export function runsOnTestLab(): boolean {
  if (cached === undefined) {
    cached = detectTestLab(
      Platform.OS,
      () => requireNativeModule<TestLabNativeModule>('TestLab').testLabSetting(),
      Platform.constants as AndroidBuildConstants,
    );
  }
  return cached;
}
