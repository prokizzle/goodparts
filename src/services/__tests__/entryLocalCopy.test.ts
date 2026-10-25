/** Whether a take of this entry still has its WAV on this phone (GOO-596). */
import * as FileSystem from 'expo-file-system/legacy';
import { hasLocalRecording } from '../entryLocalCopy';
import { queueRuntime } from '../transcriptionQueueRuntime';
import type { TranscriptionJob } from '../transcriptionQueue';

jest.mock('expo-file-system/legacy', () => ({ getInfoAsync: jest.fn() }));

const getInfoAsync = FileSystem.getInfoAsync as jest.Mock;

const job = (overrides: Partial<TranscriptionJob>): TranscriptionJob =>
  ({ jobId: 'j1', createdAt: 1000, uid: 'u1', wavUri: 'file:///take-1.wav', durationSec: 5, ...overrides }) as TranscriptionJob;

const NO_KEYS = { clientSubmitKey: null, audioObjectKey: null };

beforeEach(() => {
  getInfoAsync.mockReset();
  queueRuntime.persistedJobs = [];
});

describe('hasLocalRecording', () => {
  it('is true for a take marked submitted for the entry whose WAV is on disk', async () => {
    queueRuntime.persistedJobs = [job({ submittedEntryId: 'e1' })];
    getInfoAsync.mockResolvedValue({ exists: true });

    await expect(hasLocalRecording('e1', NO_KEYS)).resolves.toBe(true);
    expect(getInfoAsync).toHaveBeenCalledWith('file:///take-1.wav');
  });

  it('links a take by the server key equality too', async () => {
    const take = job({});
    queueRuntime.persistedJobs = [take];
    getInfoAsync.mockResolvedValue({ exists: true });

    await expect(hasLocalRecording('e1', { clientSubmitKey: 'j1-1000', audioObjectKey: null })).resolves.toBe(true);
  });

  it('is false when the take\'s WAV is gone', async () => {
    queueRuntime.persistedJobs = [job({ submittedEntryId: 'e1' })];
    getInfoAsync.mockResolvedValue({ exists: false });

    await expect(hasLocalRecording('e1', NO_KEYS)).resolves.toBe(false);
  });

  it('never claims a copy it could not check', async () => {
    queueRuntime.persistedJobs = [job({ submittedEntryId: 'e1' })];
    getInfoAsync.mockRejectedValue(new Error('io'));

    await expect(hasLocalRecording('e1', NO_KEYS)).resolves.toBe(false);
  });

  it('ignores takes of other entries', async () => {
    queueRuntime.persistedJobs = [job({ submittedEntryId: 'e2' })];

    await expect(hasLocalRecording('e1', NO_KEYS)).resolves.toBe(false);
    expect(getInfoAsync).not.toHaveBeenCalled();
  });
});
