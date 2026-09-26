// Keep the Expo Dev Launcher's local-network permission out of store builds (GOO-673).
//
// expo-dev-client is a dependency of every profile, and its dev-launcher plugin adds
// NSLocalNetworkUsageDescription ("Expo Dev Launcher uses the local network...") and the
// _expo._tcp Bonjour service at prebuild. It also adds a build phase meant to strip both from
// non-Debug builds, but that phase did not take effect on EAS: production build 97 shipped with
// both, and App Review asks what a journaling app wants with the local network.
//
// So this removes them at prebuild for every EAS profile that is not a development client.
// Development-client profiles, and a local build with no EAS profile at all, keep them: that is
// where the dev launcher actually connects to a dev server. What goes: the dev launcher's own
// description (matched by its text) and the `_expo._tcp` Bonjour service. `_expo._tcp` is the Expo
// dev server's discovery service, so any copy of it is dev tooling, whoever added it; a store build
// has no use for it. Every other Bonjour service, and a description the app writes itself, stays.
//
// Listed last in app.json's plugins so its mod sees the keys the dev launcher added.
// `@expo/config-plugins` is required lazily, as in withAndroidNoBackup.js: the pure half is what
// the contract test uses.

/** eas.json profiles with developmentClient: true. The contract test keeps this in step. */
const DEV_CLIENT_PROFILES = ['development', 'development-tf'];

const DEV_LAUNCHER_SERVICE = '_expo._tcp';
const DEV_LAUNCHER_DESCRIPTION_MARK = 'Expo Dev Launcher';

/** Pure: the Info.plist with the dev launcher's network keys removed, for a store profile. */
function stripDevLauncherNetworkKeys(infoPlist, profile) {
  if (!profile || DEV_CLIENT_PROFILES.includes(profile)) return infoPlist;
  const out = { ...infoPlist };
  if (
    typeof out.NSLocalNetworkUsageDescription === 'string' &&
    out.NSLocalNetworkUsageDescription.includes(DEV_LAUNCHER_DESCRIPTION_MARK)
  ) {
    delete out.NSLocalNetworkUsageDescription;
  }
  if (Array.isArray(out.NSBonjourServices)) {
    const kept = out.NSBonjourServices.filter(
      (service) => String(service).toLowerCase().replace(/\.$/, '') !== DEV_LAUNCHER_SERVICE,
    );
    if (kept.length > 0) out.NSBonjourServices = kept;
    else delete out.NSBonjourServices;
  }
  return out;
}

function withoutDevLauncherNetworkKeys(config) {
  const { withInfoPlist } = require('@expo/config-plugins');
  return withInfoPlist(config, (config) => {
    config.modResults = stripDevLauncherNetworkKeys(config.modResults, process.env.EAS_BUILD_PROFILE);
    return config;
  });
}

module.exports = withoutDevLauncherNetworkKeys;
module.exports.stripDevLauncherNetworkKeys = stripDevLauncherNetworkKeys;
module.exports.DEV_CLIENT_PROFILES = DEV_CLIENT_PROFILES;
