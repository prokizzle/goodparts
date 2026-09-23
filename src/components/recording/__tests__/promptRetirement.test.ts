import { promptToRetire } from '../promptRetirement';

describe('promptToRetire', () => {
  it('retires the prompt on a real stop', () => {
    expect(promptToRetire({ wasRecording: true, promptId: 's1' }, false)).toBe('s1');
  });
  it('does nothing on a failed start (recording never flipped true)', () => {
    expect(promptToRetire({ wasRecording: false, promptId: 's1' }, false)).toBeNull();
  });
  it('does nothing while still recording, or for a free or local take', () => {
    expect(promptToRetire({ wasRecording: true, promptId: 's1' }, true)).toBeNull();
    expect(promptToRetire({ wasRecording: true, promptId: null }, false)).toBeNull();
  });
});
