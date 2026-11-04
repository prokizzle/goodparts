import { testLabSignal, type AndroidBuildConstants } from './testLabDevice';

/**
 * Firebase Test Lab detection, the pure part (goodparts-p71g).
 *
 * Play's pre-launch report installs every new build on Test Lab devices and drives it with a
 * crawler. Those runs recorded takes that went to cloud transcription and joined analytics as
 * if they were people. Test Lab marks its devices with the Android system setting
 * `firebase.test.lab` = "true", which is Google's documented way for an app to detect it.
 */

/** The value Test Lab sets. Anything else, absent included, is a person's device. */
export function isTestLabSetting(raw: unknown): boolean {
  return raw === 'true';
}

function readsTestLabSetting(readSetting: () => unknown): boolean {
  try {
    return isTestLabSetting(readSetting());
  } catch {
    return false;
  }
}

/**
 * True on an Android device whose setting reads "true", or that GOO-1112's JS check knows as the
 * pre-launch robot's emulated build. The second signal covers binaries older than the native
 * module, where the read throws. A thrown read alone counts as a person's device, so nobody loses
 * cloud features to a failed check. GOO-1112's `emulator` signal is not used: it also matches a
 * developer's own emulator, and the setting already covers the generic images Test Lab runs.
 */
export function detectTestLab(os: string, readSetting: () => unknown, constants: AndroidBuildConstants): boolean {
  if (os !== 'android') return false;
  return readsTestLabSetting(readSetting) || testLabSignal(os, constants) === 'prelaunch_build';
}
