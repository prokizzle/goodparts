// Android source maps upload to their own Sentry project (GOO-498).
//
// The @sentry/react-native config plugin takes one `project` and writes it to both
// `ios/sentry.properties` and `android/sentry.properties`. Android events already route
// to `goodparts-android` (EXPO_PUBLIC_SENTRY_DSN_ANDROID, src/services/sentry.ts), but its
// release bundle's source maps were uploaded to `goodparts-ios`, so Android stack frames
// in `goodparts-android` could not symbolicate.
//
// This rewrites only `defaults.project` in `android/sentry.properties`; the URL, org and
// the auth-token line (normally the SENTRY_AUTH_TOKEN fallback comment) stay exactly as
// the Sentry plugin wrote them, and iOS keeps the plugin's own `project`.
//
// Ordering: the Sentry plugin writes the file from a dangerous mod. Dangerous mods run
// last-registered-first, so a second dangerous mod registered after Sentry would run
// BEFORE it and be overwritten. A finalized mod runs after every dangerous mod, whatever
// the plugin order, so the rewrite always lands on the Sentry plugin's output.
//
// `@expo/config-plugins` is required lazily: its dependency tree pulls an ESM-only module
// Jest cannot load, and the pure half below is what the tests use.

const PROJECT_KEY = 'defaults.project';
// The Sentry plugin's placeholder when no project is configured.
const MISSING_PROJECT_LINE = /^# no project found.*$/m;
const PROJECT_LINE = /^defaults\.project=.*$/m;
const PROJECT_SLUG = /^[a-z0-9][a-z0-9_-]*$/;

/**
 * Pure: the sentry.properties text with `defaults.project` set to `project`, replacing the
 * existing value (or the plugin's "no project found" placeholder) in place and appending
 * it only when neither is present. Every other line is untouched. Exported for tests.
 */
function setSentryProject(properties, project) {
  const line = `${PROJECT_KEY}=${project}`;
  if (PROJECT_LINE.test(properties)) return properties.replace(PROJECT_LINE, line);
  if (MISSING_PROJECT_LINE.test(properties)) return properties.replace(MISSING_PROJECT_LINE, line);
  const separator = properties === '' || properties.endsWith('\n') ? '' : '\n';
  return `${properties}${separator}${line}\n`;
}

function withSentryAndroidProject(config, { project } = {}) {
  if (typeof project !== 'string' || !PROJECT_SLUG.test(project)) {
    throw new Error(
      `withSentryAndroidProject: expected { project: "<sentry project slug>" }, got ${JSON.stringify(project)}`,
    );
  }
  const { withFinalizedMod } = require('@expo/config-plugins');
  const fs = require('fs');
  const path = require('path');
  return withFinalizedMod(config, [
    'android',
    (config) => {
      const file = path.join(config.modRequest.platformProjectRoot, 'sentry.properties');
      if (!fs.existsSync(file)) {
        // Fail the prebuild rather than ship a build whose source maps go nowhere useful.
        throw new Error(
          `withSentryAndroidProject: ${file} does not exist — is @sentry/react-native registered?`,
        );
      }
      fs.writeFileSync(file, setSentryProject(fs.readFileSync(file, 'utf8'), project));
      return config;
    },
  ]);
}

module.exports = withSentryAndroidProject;
module.exports.setSentryProject = setSentryProject;
