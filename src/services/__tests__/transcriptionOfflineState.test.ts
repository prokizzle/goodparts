import { shouldQueueForLater } from '../transcriptionOfflineState';

describe('shouldQueueForLater', () => {
  it('queues a cloud take while offline', () => {
    expect(shouldQueueForLater({ engine: 'cloudAssemblyAI', online: false })).toBe(true);
  });

  it('does not queue a cloud take while online', () => {
    expect(shouldQueueForLater({ engine: 'cloudAssemblyAI', online: true })).toBe(false);
  });

  it('never queues the on-device engine — it works offline', () => {
    expect(shouldQueueForLater({ engine: 'whisperOnDevice', online: false })).toBe(false);
    expect(shouldQueueForLater({ engine: 'whisperOnDevice', online: true })).toBe(false);
  });
});
