// Temporary opt-out from Android 16's large-screen orientation/resizability override
// (GOO-494).
//
// Apps targeting SDK 36 have orientation, resizability and aspect-ratio restrictions
// IGNORED on displays >= sw600dp, so app.json's `orientation: "portrait"` stops holding
// on tablets and unfolded foldables — where this app has had zero validation (the record
// sheet, tab bar, paywall and onboarding are phone-portrait designs). Google documents a
// temporary application-level opt-out, removed at the next major API level:
//
//   <application>
//     <property android:name="android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY"
//               android:value="true" />
//
// This buys one release cycle: the real fix is a deliberate large-screen pass (option 1
// in the ticket), tracked as the removal condition in Decision 001's outcome.
//
// `@expo/config-plugins` is required lazily: its dependency tree pulls an ESM-only
// module Jest cannot load, and the pure half below is what the tests use.

const PROPERTY_NAME = 'android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY';

/** Pure: the <application> with the compat property upserted. Exported for tests. */
function withRestrictedResizabilityProperty(application) {
  const existing = Array.isArray(application.property) ? application.property : [];
  const entry = { $: { 'android:name': PROPERTY_NAME, 'android:value': 'true' } };
  const replaced = existing.some((p) => p.$?.['android:name'] === PROPERTY_NAME);
  const property = replaced
    ? existing.map((p) => (p.$?.['android:name'] === PROPERTY_NAME ? entry : p))
    : [...existing, entry];
  return { ...application, property };
}

function withAndroidLargeScreenPortrait(config) {
  const { withAndroidManifest, AndroidConfig } = require('@expo/config-plugins');
  return withAndroidManifest(config, (config) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);
    Object.assign(application, withRestrictedResizabilityProperty(application));
    return config;
  });
}

module.exports = withAndroidLargeScreenPortrait;
module.exports.withRestrictedResizabilityProperty = withRestrictedResizabilityProperty;
module.exports.RESTRICTED_RESIZABILITY_PROPERTY = PROPERTY_NAME;
