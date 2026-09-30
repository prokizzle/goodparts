// Config guard for GOO-498's source-map half, following androidBackupContract.test.ts.
//
// Android events report to goodparts-android (EXPO_PUBLIC_SENTRY_DSN_ANDROID), so its
// release source maps have to upload there too or its stack frames cannot symbolicate.
// The @sentry/react-native plugin writes one `project` into both platforms'
// sentry.properties; ./plugins/withSentryAndroidProject rewrites Android's afterwards.
// Nothing in src/ reads either value, so without this test a revert fails nothing.
//
// Reads app.json off disk rather than importing it, because EAS reads the on-disk file.
import { readFileSync } from 'fs';
import { join } from 'path';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const withSentryAndroidProject = require('../../plugins/withSentryAndroidProject');
const { setSentryProject } = withSentryAndroidProject;

const config = JSON.parse(readFileSync(join(__dirname, '../../app.json'), 'utf8')).expo;
const plugins = config.plugins as unknown[];
const pluginName = (entry: unknown) => (Array.isArray(entry) ? entry[0] : entry);
const indexOf = (name: string) => plugins.findIndex((entry) => pluginName(entry) === name);
const optionsOf = (name: string) => (plugins[indexOf(name)] as [string, Record<string, unknown>])[1];

// What @sentry/react-native 7.11's getSentryProperties writes for app.json's options, with
// the auth token left to SENTRY_AUTH_TOKEN as EAS supplies it.
const SENTRY_PLUGIN_OUTPUT = [
  'defaults.url=https://sentry.io/',
  'defaults.org=feeling-mindful',
  'defaults.project=goodparts-ios',
  '# Using SENTRY_AUTH_TOKEN environment variable',
].join('\n');

describe('Sentry source-map project contract (GOO-498)', () => {
  it('keeps iOS source maps on goodparts-ios', () => {
    expect(optionsOf('@sentry/react-native')).toEqual({
      project: 'goodparts-ios',
      organization: 'feeling-mindful',
    });
  });

  it('registers the Android project override after the Sentry plugin, for goodparts-android', () => {
    expect(indexOf('./plugins/withSentryAndroidProject')).toBeGreaterThan(indexOf('@sentry/react-native'));
    expect(optionsOf('./plugins/withSentryAndroidProject')).toEqual({ project: 'goodparts-android' });
  });

  it('rewrites only the project line of the Sentry plugin output', () => {
    expect(setSentryProject(SENTRY_PLUGIN_OUTPUT, 'goodparts-android')).toBe(
      [
        'defaults.url=https://sentry.io/',
        'defaults.org=feeling-mindful',
        'defaults.project=goodparts-android',
        '# Using SENTRY_AUTH_TOKEN environment variable',
      ].join('\n'),
    );
  });

  it('leaves an inline auth token where the Sentry plugin put it', () => {
    const withToken = `${SENTRY_PLUGIN_OUTPUT}\nauth.token=secret`;
    expect(setSentryProject(withToken, 'goodparts-android')).toBe(
      withToken.replace('project=goodparts-ios', 'project=goodparts-android'),
    );
  });

  it('replaces the plugin placeholder when no project was configured', () => {
    const missing = 'defaults.url=https://sentry.io/\n# no project found, falling back to SENTRY_PROJECT environment variable\n';
    expect(setSentryProject(missing, 'goodparts-android')).toBe(
      'defaults.url=https://sentry.io/\ndefaults.project=goodparts-android\n',
    );
  });

  it('appends the project when the file has no project line at all', () => {
    expect(setSentryProject('defaults.org=feeling-mindful', 'goodparts-android')).toBe(
      'defaults.org=feeling-mindful\ndefaults.project=goodparts-android\n',
    );
    expect(setSentryProject('defaults.org=feeling-mindful\n', 'goodparts-android')).toBe(
      'defaults.org=feeling-mindful\ndefaults.project=goodparts-android\n',
    );
    expect(setSentryProject('', 'goodparts-android')).toBe('defaults.project=goodparts-android\n');
  });

  it('is idempotent', () => {
    const once = setSentryProject(SENTRY_PLUGIN_OUTPUT, 'goodparts-android');
    expect(setSentryProject(once, 'goodparts-android')).toBe(once);
  });

  it.each([undefined, '', 'Goodparts Android', 42])('rejects a malformed project option (%p)', (project) => {
    expect(() => withSentryAndroidProject({}, { project })).toThrow(/withSentryAndroidProject/);
  });

  it('rejects a missing options object', () => {
    expect(() => withSentryAndroidProject({})).toThrow(/withSentryAndroidProject/);
  });
});
