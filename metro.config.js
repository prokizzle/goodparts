// Metro config for the GoodParts app (apps/goodparts in the feeling-mindful monorepo).
//
// No watchFolders: the app keeps its own node_modules and lockfile (see the root CLAUDE.md), so
// Metro never needs to crawl the rest of the monorepo. An earlier config set watchFolders to the
// parent dir, which made Metro crawl every sibling and crash the dependency graph on local
// `expo start`.
//
// GOO-819: getSentryExpoConfig is Expo's getDefaultConfig plus Sentry's serializer plugin, which
// writes a debug ID into each bundle's source map AND registers it in the bundle
// (`sentry-dbid-<id>`). The SDK reports that ID with every event, and it is the only thing that
// matches an OTA bundle to its uploaded map (OTA events keep the store binary's release/dist).
// With plain getDefaultConfig the map got an ID the bundle never registered, so OTA frames
// resolved against the store build's map by release/dist and showed wrong lines. The other
// additions are the release-constants plugin (web only) and dev-server stack collapsing /
// source-context middleware; the Babel component annotator stays off. Not a fingerprint input
// (measured, GOO-819). scripts/upload-ota-sourcemaps.mjs `check` in ci.yml fails a PR whose
// export stops registering the ID.

const { getSentryExpoConfig } = require('@sentry/react-native/metro');

const config = getSentryExpoConfig(__dirname);

// GOO-502: the Android tab bar requires assets/tab-icons/*.xml (VectorDrawables
// rendered by @expo/ui's Compose Icon). Expo's default assetExts includes xml
// today; pin it explicitly so a Metro/Expo upgrade that drops the default can't
// silently break the tab bar bundle.
if (!config.resolver.assetExts.includes('xml')) {
  config.resolver.assetExts.push('xml');
}

module.exports = config;
