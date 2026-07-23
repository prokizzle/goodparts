import { activeTranscriberId } from '../registry';

describe('activeTranscriberId', () => {
  it('is on-device whisper in Phase 1 with no stored choice', () => {
    expect(activeTranscriberId()).toBe('whisperOnDevice');
    expect(activeTranscriberId(null)).toBe('whisperOnDevice');
  });

  it('ignores a stored cloud choice until that engine is built', () => {
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
  });
});
