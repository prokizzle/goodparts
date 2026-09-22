// Contract guard for the modules/audio-focus local Expo module (GOO-500) —
// config + native source read off disk, because that is what autolinking and
// the Android build consume. The JS wrapper (src/services/audioFocus.ts)
// depends on the module name, the event name, and both function names; a
// rename on either side would fail only at runtime on a device without this.
import { readFileSync } from 'fs';
import { join } from 'path';

const moduleDir = join(__dirname, '../../modules/audio-focus');
const config = JSON.parse(readFileSync(join(moduleDir, 'expo-module.config.json'), 'utf8'));
const kotlin = readFileSync(
  join(moduleDir, 'android/src/main/java/expo/modules/audiofocus/AudioFocusModule.kt'),
  'utf8'
);

describe('audio-focus module contract (GOO-500)', () => {
  it('registers the Kotlin module for Android only', () => {
    // iOS deliberately absent: the PCM stream's PlayAndRecord session already
    // pauses other audio and handles interruptions there.
    expect(config.platforms).toEqual(['android']);
    expect(config.android.modules).toEqual(['expo.modules.audiofocus.AudioFocusModule']);
  });

  it('exposes the exact names the JS wrapper binds to', () => {
  expect(kotlin).toContain('Name("AudioFocus")');
  expect(kotlin).toContain('Events("onAudioFocusChange")');
  expect(kotlin).toContain('Function("isDisplayInteractive")');
    expect(kotlin).toContain('Function("requestTransientFocus")');
    expect(kotlin).toContain('Function("abandonFocus")');
  });

  it('requests TRANSIENT focus and abandons it on both API paths', () => {
    // Transient (not GAIN): other media should RESUME after the take, and the
    // take is bounded. Both the 26+ AudioFocusRequest path and the legacy path
    // must abandon, or paused media stays paused forever.
    expect(kotlin).toContain('AUDIOFOCUS_GAIN_TRANSIENT');
    expect(kotlin).not.toContain('AUDIOFOCUS_GAIN)');
    expect(kotlin).toContain('abandonAudioFocusRequest');
    expect(kotlin).toContain('abandonAudioFocus(');
  });

  it('emits every focus-change type the JS decision helper classifies', () => {
    for (const type of ['loss', 'transient-loss', 'transient-loss-duck', 'gain', 'silenced']) {
      expect(kotlin).toContain(`"${type}"`);
    }
  });

  it('detects a silenced capture client for the denied-focus ordering', () => {
    // A focus request denied mid-call never gets callbacks, so the recording
    // config callback (API 29+, isClientSilenced) is the only signal that the
    // HAL is feeding the take silence — and it must be unregistered on abandon.
    expect(kotlin).toContain('registerAudioRecordingCallback');
    expect(kotlin).toContain('isClientSilenced');
    expect(kotlin).toContain('unregisterAudioRecordingCallback');
  });
});
