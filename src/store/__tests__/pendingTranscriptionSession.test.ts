import { pendingTranscriptionsAfterSessionChange } from '../pendingTranscriptionSession';
import type { PendingTranscription } from '../pendingTranscriptions';

const card: PendingTranscription = {
  jobId: '1',
  durationSec: 12,
  promptId: null,
  createdAt: 1_000,
  status: 'failed',
  error: 'timeout',
};

describe('pendingTranscriptionsAfterSessionChange', () => {
  it('returns an empty list regardless of prior cards', () => {
    expect(pendingTranscriptionsAfterSessionChange([card])).toEqual([]);
    expect(pendingTranscriptionsAfterSessionChange([])).toEqual([]);
  });
});
