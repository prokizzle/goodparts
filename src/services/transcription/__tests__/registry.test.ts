import {
  activeTranscriberId,
  cloudTranscriptionEnabled,
  ON_DEVICE_TRANSCRIPTION_SELECTABLE,
} from '../registry';
import { cachedTranscriptionPreference } from '../../transcriptionPreference';
import type { TranscriptionChoice } from '../../transcriptionPreferenceState';

// registry reads the user's choice from the synchronous preference cache. Mock the
// store so these tests control the choice directly without touching AsyncStorage.
jest.mock('../../transcriptionPreference', () => ({
  cachedTranscriptionPreference: jest.fn(),
}));
const cachedPref = cachedTranscriptionPreference as jest.Mock;

function seedChoice(choice: TranscriptionChoice | null): void {
  cachedPref.mockReturnValue({ choice, cloudConsentGrantedAt: null });
}

/** Restoring `orig = undefined` via assignment coerces to the string "undefined"
 *  (process.env values are always strings), which leaks a truthy env var into later
 *  tests. Delete instead when there was nothing to restore. */
function restoreEnv(key: string, orig: string | undefined): void {
  if (orig === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = orig;
  }
}

// Snapshot the developer's ambient values ONCE, then start every test from a clean
// slate (both flags unset) regardless of what the shell exported — otherwise a dev
// running Jest with EXPO_PUBLIC_CLOUD_TRANSCRIBE=true would flip the "no stored choice
// → whisper" expectations. Restore the real values after each test.
const origCloud = process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE;
const origSupabase = process.env.EXPO_PUBLIC_USE_SUPABASE;

beforeEach(() => {
  delete process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE;
  delete process.env.EXPO_PUBLIC_USE_SUPABASE;
  seedChoice(null); // unchosen by default
});

afterEach(() => {
  restoreEnv('EXPO_PUBLIC_CLOUD_TRANSCRIBE', origCloud);
  restoreEnv('EXPO_PUBLIC_USE_SUPABASE', origSupabase);
});

describe('activeTranscriberId with cloud disabled (default) — zero behavior change', () => {
  it('is on-device whisper with no stored choice', () => {
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });

  it('ignores a stored cloud choice while the cloud flag is off', () => {
    seedChoice('cloud');
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });

  it('resolves an explicit on-device choice to whisper', () => {
    seedChoice('onDevice');
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });
});

describe('cloud flag gating', () => {
  it('cloudTranscriptionEnabled reflects the env flags', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    expect(cloudTranscriptionEnabled()).toBe(true);
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'false';
    expect(cloudTranscriptionEnabled()).toBe(false);
    delete process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE;
    expect(cloudTranscriptionEnabled()).toBe(false);
  });

  it('activates cloudAssemblyAI as the default engine when the flags are on with no stored choice', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    expect(activeTranscriberId()).toBe('cloudAssemblyAI');
  });

  it('keeps a stored cloud choice on cloud when both flags are on', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    seedChoice('cloud');
    expect(activeTranscriberId()).toBe('cloudAssemblyAI');
  });

  // v1 (GOO-574): a stored on-device choice is INERT while ON_DEVICE_TRANSCRIPTION_SELECTABLE
  // is false. It is not erased — resolveEffectiveEngine still honours it when the caller says
  // on-device is selectable (see transcriptionPreferenceState.test.ts), so flipping the
  // constant back restores whatever the user had picked. This test pins the v1 routing.
  it('ignores a stored on-device choice while on-device is not selectable', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    seedChoice('onDevice');
    expect(ON_DEVICE_TRANSCRIPTION_SELECTABLE).toBe(false);
    expect(activeTranscriberId()).toBe('cloudAssemblyAI');
  });

  // The gate narrows the choice, it never widens the flag. With cloud off there is no other
  // engine to route to, so whisper stays the answer whatever the stored choice says.
  it('still falls back to whisper with the cloud flag off, gate or no gate', () => {
    seedChoice('onDevice');
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });

  it('ignores a stored cloud choice when the cloud flag is off (default whisper)', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'false';
    seedChoice('cloud');
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });

  it('treats cloud-on-but-Supabase-off as disabled (cloud needs the Supabase backend)', () => {
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'false';
    seedChoice('cloud');
    expect(cloudTranscriptionEnabled()).toBe(false);
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });

  it('defaults to whisper when the cloud flag is on but Supabase is off and there is no stored choice', () => {
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'false';
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });
});
