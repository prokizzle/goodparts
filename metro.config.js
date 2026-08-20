// Metro config for the standalone goodparts-mobile app.
//
// goodparts is its own git repo (not a monorepo workspace member) — it just
// happens to sit in ~/repos alongside other unrelated repos. The previous
// "monorepo" config set watchFolders to the parent dir, which made Metro crawl
// every sibling repo and crash the dependency graph on local `expo start`.
// EAS Build archives only this project, so the default config is correct there too.

const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// GOO-502: the Android tab bar requires assets/tab-icons/*.xml (VectorDrawables
// rendered by @expo/ui's Compose Icon). Expo's default assetExts includes xml
// today; pin it explicitly so a Metro/Expo upgrade that drops the default can't
// silently break the tab bar bundle.
if (!config.resolver.assetExts.includes('xml')) {
  config.resolver.assetExts.push('xml');
}

module.exports = config;
