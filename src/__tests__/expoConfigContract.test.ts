// Config guard for app.json, not a behaviour test.
//
// Everything asserted here is a contract the running app depends on but no source
// file references, so nothing else in the suite fails when one is broken. They were
// documented in comments and CLAUDE.md instead, and the delivery one below shows what
// that is worth: a comment cannot fail CI.
//
// Reads the file off disk rather than importing it, because EAS reads the on-disk
// artifact — a bundler-transformed copy would not prove the same thing.
import { readFileSync } from 'fs';
import { join } from 'path';

const config = JSON.parse(readFileSync(join(__dirname, '../../app.json'), 'utf8')).expo;

describe('OTA delivery contract', () => {
  // The one that broke production on 2026-07-26.
  //
  // Under runtimeVersion.policy "appVersion" the runtime version is `expo.version` —
  // a number a human must remember to bump whenever the native layer changes. Adopting
  // reanimated + gesture-handler + bottom-sheet (#173) added native modules without a
  // bump, so .eas/workflows/publish-production-update.yml published JS that hard-required
  // those modules under runtime version "1.0.0" — shared with builds 72-76, which had
  // none of the pods. app/_layout.tsx imports GestureHandlerRootView at module scope and
  // gesture-handler calls TurboModuleRegistry.getEnforcing at module scope, so those
  // builds crashed during bundle init, before the ErrorBoundary could mount.
  //
  // "fingerprint" derives the runtime version from the native inputs themselves, so a
  // native change cannot produce a matching runtime version. The incompatible update
  // finds no eligible binary instead of bricking one.
  it('derives runtimeVersion from native inputs, not from a hand-maintained version', () => {
    expect(config.runtimeVersion).toEqual({ policy: 'fingerprint' });
  });

  // Named explicitly: these are the policies whose value a commit can leave unchanged
  // while the native layer changes underneath it, which is exactly the failure above.
  it('rejects policies that let JS and native drift apart silently', () => {
    expect(['appVersion', 'sdkVersion']).not.toContain(config.runtimeVersion?.policy);
  });

  // The fingerprint is only stable between local and EAS while this stays a CNG project
  // (@expo/fingerprint hashes ios/ and android/ only when they are tracked). Committing
  // native dirs would make the two disagree and silently mis-target updates.
  it('has an updates URL configured, which the runtime policy is meaningless without', () => {
    expect(config.updates?.url).toMatch(/^https:\/\/u\.expo\.dev\//);
  });
});

describe('audio capture contract', () => {
  const audioPlugin = config.plugins?.find(
    (p: unknown): p is [string, Record<string, unknown>] =>
      Array.isArray(p) && p[0] === 'expo-audio',
  );

  // Recording is the app's primary input. A missing usage string is not a soft failure —
  // iOS kills the app the first time it asks for the mic.
  it('declares why it needs the microphone', () => {
    const reason = audioPlugin?.[1]?.microphonePermission;
    expect(typeof reason).toBe('string');
    // Long enough to be an actual explanation. App Review rejects bare restatements
    // ("This app needs the microphone"), and the string is what the user reads in the
    // permission sheet — the moment they decide whether to trust the app with a mic.
    expect(String(reason).length).toBeGreaterThan(40);
  });

  // CLAUDE.md documents this as a must: these flags emit FOREGROUND_SERVICE* permissions
  // and an AudioControlsService, which trip Google Play's "undeclared foreground service"
  // warning. The app records only in the foreground and never plays audio, so both stay
  // false. Flipping either requires re-declaring the FGS use in Play Console.
  it('keeps expo-audio background modes off so no foreground service is declared', () => {
    expect(audioPlugin?.[1]?.enableBackgroundPlayback).toBe(false);
    expect(audioPlugin?.[1]?.enableBackgroundRecording).toBe(false);
  });
});

describe('submission contract', () => {
  // Absent, App Store Connect blocks every build on the export-compliance question.
  // False is accurate while the app uses only standard HTTPS/TLS.
  it('declares exemption from non-exempt encryption', () => {
    expect(config.ios?.infoPlist?.ITSAppUsesNonExemptEncryption).toBe(false);
  });
});

describe('Android push notification contract', () => {
  // expo-notifications can request permission without Firebase, but cannot obtain the
  // Expo push token used for remote completion alerts. The resulting warning looks like
  // an app-logic failure even though the missing input is native build configuration.
  it('ships Firebase config for the Android application id', () => {
    expect(config.android?.googleServicesFile).toBe('./google-services.json');

    const googleServices = JSON.parse(
      readFileSync(join(__dirname, '../../google-services.json'), 'utf8'),
    );
    const packageNames = googleServices.client.map(
      (client: { client_info: { android_client_info: { package_name: string } } }) =>
        client.client_info.android_client_info.package_name,
    );

    expect(googleServices.project_info?.project_id).toBe('goodparts-prod');
    expect(packageNames).toEqual([config.android?.package]);
  });
});
