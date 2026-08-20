// android:allowBackup="false" (GOO-490).
//
// Auto Backup restores the SecureStore SharedPreferences blob but never the
// device-bound Keystore key that encrypts it, so after a device migration or a
// reinstall-from-backup the anonymous session is silently undecryptable — the app
// then minted a fresh empty account over the user's journal. There is nothing else
// worth backing up either: journal data is server-side, the whisper model
// redownloads, and preferences rebuild. A restore should land on a genuinely fresh
// install, which is a state the app already handles honestly.
//
// expo-build-properties (this SDK's version) has no allowBackup option, hence this
// plugin. `@expo/config-plugins` is required lazily: its dependency tree pulls an
// ESM-only module Jest cannot load, and the pure half below is what the tests use.

/** Pure: the <application> attribute set. Exported for the contract test. */
function withNoBackupApplication(application) {
  // Default the attribute bag: a parser yielding <application> without `$` would
  // otherwise throw here and break prebuild/EAS.
  return { ...application, $: { ...(application.$ ?? {}), 'android:allowBackup': 'false' } };
}

function withAndroidNoBackup(config) {
  const { withAndroidManifest, AndroidConfig } = require('@expo/config-plugins');
  return withAndroidManifest(config, (config) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    Object.assign(application, withNoBackupApplication(application));
    return config;
  });
}

module.exports = withAndroidNoBackup;
module.exports.withNoBackupApplication = withNoBackupApplication;
