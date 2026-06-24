// Metro config for the standalone goodparts-mobile app.
//
// goodparts is its own git repo (not a monorepo workspace member) — it just
// happens to sit in ~/repos alongside other unrelated repos. The previous
// "monorepo" config set watchFolders to the parent dir, which made Metro crawl
// every sibling repo and crash the dependency graph on local `expo start`.
// EAS Build archives only this project, so the default config is correct there too.

const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

module.exports = config;
