// Config guard for app.json's Android permission surface, not a behaviour test.
//
// GOO-499: the @expo/config-plugins template manifest ships SYSTEM_ALERT_WINDOW
// ("display over other apps") as an "optional" permission, and setAndroidPermissions
// only ever APPENDS — declaring `android.permissions` does not trim the template.
// The permission showed in the Play listing for an app that never draws overlays,
// which is exactly the kind of entry that draws reviewer and user attention.
// `android.blockedPermissions` is the supported removal path: config-plugins emits
// `tools:node="remove"` for each entry, which also strips the permission if a
// third-party library's manifest declares it.
//
// Reads app.json off disk rather than importing it, because EAS prebuild reads the
// on-disk artifact — a bundler-transformed copy would not prove the same thing.
import { readFileSync } from 'fs';
import { join } from 'path';

const android = JSON.parse(readFileSync(join(__dirname, '../../app.json'), 'utf8')).expo
  .android as {
  permissions?: string[];
  blockedPermissions?: string[];
};

describe('Android permission contract (GOO-499)', () => {
  it('declares the two permissions recording actually needs', () => {
    // The app's own surface: mic capture. Everything else the manifest ends up
    // with is added by libraries (biometrics, notifications, network state) and
    // must not be hand-declared here — that would decouple the list from the
    // libraries that need it.
    expect(android.permissions).toEqual([
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
    ]);
  });

  it('blocks the template overlay permission the app never uses', () => {
    expect(android.blockedPermissions).toContain('android.permission.SYSTEM_ALERT_WINDOW');
  });

  it('does not block a permission the app or its libraries rely on', () => {
    // Guard against an overzealous future edit: each of these is load-bearing.
    // RECORD_AUDIO/MODIFY_AUDIO_SETTINGS — mic capture; VIBRATE — notification
    // channel vibration; USE_BIOMETRIC/USE_FINGERPRINT — expo-local-authentication;
    // RECEIVE_BOOT_COMPLETED/WAKE_LOCK — scheduled notifications surviving reboot;
    // POST_NOTIFICATIONS — API 33+ notification permission. The legacy external
    // storage pair (≤ API 32) stays unblocked too until recording, model download
    // and notifications are verified on an API 32 emulator (see the ticket).
    const loadBearing = [
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.VIBRATE',
      'android.permission.USE_BIOMETRIC',
      'android.permission.USE_FINGERPRINT',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.WAKE_LOCK',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ];
    for (const permission of loadBearing) {
      expect(android.blockedPermissions ?? []).not.toContain(permission);
    }
  });
});
