// Dark-mode window background for Android (GOO-487).
//
// app.json's top-level `backgroundColor` becomes `activityBackground` in
// `values/colors.xml` and the theme's `android:windowBackground`, but Expo has no dark
// counterpart for it: `values-night/colors.xml` only gets `splashscreen_background` from
// expo-splash-screen. The dark palette is applied from JS after mount
// (ThemeContext → SystemUI.setBackgroundColorAsync), so dark-mode users saw a light flash
// between splash hide and the first JS frame. This writes the same key into
// `values-night` so the window is dark from the first frame.
//
// `@expo/config-plugins` is required lazily inside the plugin: its dependency tree pulls
// an ESM-only module that Jest cannot load, and the pure half below is what the tests
// exercise.

const ACTIVITY_BACKGROUND = 'activityBackground';

/**
 * Pure: the colours resource (`{ resources: { color?: [{ $: { name }, _: value }] } }`)
 * with `activityBackground` set — replacing an existing entry rather than adding a
 * duplicate, which is what AndroidConfig.Colors.assignColorValue does. Exported for tests.
 */
function assignNightBackground(colors, color) {
  const existing = Array.isArray(colors.resources?.color) ? colors.resources.color : [];
  const entry = { $: { name: ACTIVITY_BACKGROUND }, _: color };
  const replaced = existing.some((c) => c.$?.name === ACTIVITY_BACKGROUND);
  const next = replaced
    ? existing.map((c) => (c.$?.name === ACTIVITY_BACKGROUND ? entry : c))
    : [...existing, entry];
  return { ...colors, resources: { ...colors.resources, color: next } };
}

function withAndroidNightBackground(config, { color } = {}) {
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) {
    throw new Error(
      `withAndroidNightBackground: expected { color: "#rrggbb" }, got ${JSON.stringify(color)}`,
    );
  }
  const { withAndroidColorsNight } = require('@expo/config-plugins');
  return withAndroidColorsNight(config, (config) => {
    config.modResults = assignNightBackground(config.modResults, color);
    return config;
  });
}

module.exports = withAndroidNightBackground;
module.exports.assignNightBackground = assignNightBackground;
module.exports.ACTIVITY_BACKGROUND = ACTIVITY_BACKGROUND;
