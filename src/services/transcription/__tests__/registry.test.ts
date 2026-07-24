import { activeTranscriberId, cloudTranscriptionEnabled } from '../registry';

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
});

afterEach(() => {
  restoreEnv('EXPO_PUBLIC_CLOUD_TRANSCRIBE', origCloud);
  restoreEnv('EXPO_PUBLIC_USE_SUPABASE', origSupabase);
});

describe('activeTranscriberId with cloud disabled (default)', () => {
  it('is on-device whisper with no stored choice', () => {
    expect(activeTranscriberId()).toBe('whisperOnDevice');
    expect(activeTranscriberId(null)).toBe('whisperOnDevice');
  });

  it('ignores a stored cloud choice while the cloud flag is off', () => {
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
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

  it('activates cloudAssemblyAI as the default engine when the flag is on with no stored choice', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    expect(activeTranscriberId()).toBe('cloudAssemblyAI');
    expect(activeTranscriberId(null)).toBe('cloudAssemblyAI');
  });

  it('keeps the stored cloud choice only when both flags are on', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('cloudAssemblyAI');
  });

  it('honors an explicit stored whisper choice even when the flag is on', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    expect(activeTranscriberId('whisperOnDevice')).toBe('whisperOnDevice');
  });

  it('ignores the stored cloud choice when the cloud flag is off (default whisper)', () => {
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'true';
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'false';
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
  });

  it('treats cloud-on-but-Supabase-off as disabled (cloud needs the Supabase backend)', () => {
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'false';
    expect(cloudTranscriptionEnabled()).toBe(false);
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
  });

  it('defaults to whisper (not cloud) when cloud flag is on but Supabase is off and there is no stored choice', () => {
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    process.env.EXPO_PUBLIC_USE_SUPABASE = 'false';
    expect(activeTranscriberId()).toBe('whisperOnDevice');
  });
});
