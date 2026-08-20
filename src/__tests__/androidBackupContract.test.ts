// Config guard for GOO-490's Auto Backup half, following androidThemeContract.test.ts.
//
// Auto Backup restores the SecureStore prefs blob but never the device-bound Keystore
// key, so a restored install held an undecryptable session and silently minted a new
// anonymous account over the user's journal. allowBackup=false makes a restore land on
// a genuinely fresh install — a state the app handles honestly — and nothing else in
// the app's local storage is worth restoring (journal is server-side, the model
// redownloads, preferences rebuild).
import { readFileSync } from 'fs';
import { join } from 'path';
import { withNoBackupApplication } from '../../plugins/withAndroidNoBackup';

const config = JSON.parse(readFileSync(join(__dirname, '../../app.json'), 'utf8')).expo;

describe('Android backup contract (GOO-490)', () => {
  it('registers the no-backup plugin', () => {
    expect(config.plugins).toContain('./plugins/withAndroidNoBackup');
  });

  it('sets android:allowBackup="false" on the application element', () => {
    const application = { $: { 'android:name': '.MainApplication', 'android:allowBackup': 'true' } };
    expect(withNoBackupApplication(application).$).toEqual({
      'android:name': '.MainApplication',
      'android:allowBackup': 'false',
    });
  });

  it('tolerates an application element with no attribute bag', () => {
    expect(withNoBackupApplication({}).$).toEqual({ 'android:allowBackup': 'false' });
  });

  it('preserves unrelated application attributes', () => {
    const application = { $: { 'android:icon': '@mipmap/ic_launcher' }, activity: [{}] };
    const out = withNoBackupApplication(application);
    expect(out.$['android:icon']).toBe('@mipmap/ic_launcher');
    expect(out.activity).toEqual([{}]);
  });
});
