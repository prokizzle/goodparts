import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import * as Sentry from '@sentry/react-native';
import * as persistence from '../transcriptionPersistence';
import { queueRuntime as runtime } from '../transcriptionQueueRuntime';
import { initialQueueState, enqueue, type TranscriptionJob } from '../transcriptionQueue';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ documentDirectory: 'file:///docs/', getInfoAsync: jest.fn(), readDirectoryAsync: jest.fn(), deleteAsync: jest.fn() }));
const job: TranscriptionJob = { jobId: '1', uid: 'u1', wavUri: 'old/recording-1.wav', createdAt: 1, durationSec: 10, promptId: null };
const storage = AsyncStorage as jest.Mocked<typeof AsyncStorage>;
const fs = FS as jest.Mocked<typeof FS>;
beforeEach(() => {
  jest.resetAllMocks();
  runtime.persistChain = Promise.resolve();
  runtime.persistedJobs = [job];
  runtime.queueState = enqueue(initialQueueState(), job);
  runtime.mergedOwners = [];
  storage.setItem.mockResolvedValue();
  fs.deleteAsync.mockResolvedValue();
});
it.each([null, '{}', 'broken', JSON.stringify([job])])('reads the durable boundary conservatively: %s', async raw => {
  storage.getItem.mockResolvedValue(raw);
  const result = await persistence.readPersistedJobs();
  expect(runtime.persistedJobsUnreadable).toBe(raw === '{}' || raw === 'broken');
  expect(result).toEqual(raw?.startsWith('[') ? [{ ...job, wavUri: 'file:///docs/whisper/recording-1.wav' }] : []);
});
it('recovers from a failed read and an absent WAV directory', async () => {
  storage.getItem.mockRejectedValueOnce(new Error('io'));
  expect(await persistence.readPersistedJobs()).toEqual([]);
  expect(runtime.persistedJobsUnreadable).toBe(true);
  fs.getInfoAsync.mockResolvedValue({ exists: false, uri: '', isDirectory: false });
  expect(await persistence.listRecordingWavJobIds()).toEqual([]);
  expect(runtime.wavListingUnreadable).toBe(false);
  fs.getInfoAsync.mockRejectedValueOnce(new Error('io'));
  expect(await persistence.listRecordingWavJobIds()).toEqual([]);
  expect(runtime.wavListingUnreadable).toBe(true);
  fs.getInfoAsync.mockResolvedValue({ exists: true } as FS.FileInfo);
  fs.readDirectoryAsync.mockResolvedValue(['recording-2.wav', 'recording-3.wav', 'model.bin']);
  expect(await persistence.listRecordingWavJobIds()).toEqual(['2', '3']);
  expect(runtime.wavListingUnreadable).toBe(false);
});
it('serializes mutations despite a prior failure and does not duplicate a job', async () => {
  await expect(persistence.serializePersist(async () => { throw new Error('prior'); })).rejects.toThrow('prior');
  expect(await persistence.persistAddJob(job)).toBe(true);
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(await persistence.persistAddJob({ ...job, jobId: '2' })).toBe(true);
  expect(runtime.persistedJobs.map(j => j.jobId)).toEqual(['1', '2']);
});
it('rolls back failed durable edits while retaining the runtime retry budget', async () => {
  storage.setItem.mockRejectedValue(new Error('full'));
  expect(await persistence.persistAddJob({ ...job, jobId: '2' })).toBe(false);
  expect(await persistence.persistRemoveJob('1')).toBe(false);
  await persistence.persistMarkSubmitted('1', 'entry');
  expect(runtime.persistedJobs).toEqual([job]);
  expect(runtime.queueState.queue).toEqual([job]);
  await persistence.persistNetworkAttempt('1', 2);
  expect(runtime.persistedJobs).toEqual([job]);
  expect(runtime.queueState.queue[0].networkAttempts).toBe(2);
});
it('persists submit and retry markers before removing the durable job', async () => {
  runtime.consentWaiting = new Set(['1', 'other']);
  await persistence.persistMarkSubmitted('1', 'entry');
  await persistence.persistNetworkAttempt('1', 1);
  expect(runtime.persistedJobs[0]).toMatchObject({ submittedEntryId: 'entry', networkAttempts: 1 });
  expect(await persistence.persistRemoveJob('1')).toBe(true);
  expect(runtime.persistedJobs).toEqual([]);
  expect(runtime.consentWaiting).toEqual(new Set(['other']));
});
it('reports failed WAV deletion without claiming success', async () => {
  expect(await persistence.deleteWav(job.wavUri)).toBe(true);
  fs.deleteAsync.mockRejectedValueOnce(new Error('io'));
  expect(await persistence.deleteWav(job.wavUri)).toBe(false);
  expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'deleteWav' } });
});

const mergedReflection = { ...job, mergedFrom: 'anon', subject: { kind: 'part' as const, id: 'folded' } };
const unowned = new Error('subject_not_owned_no_entry');
function seedReflection() {
  runtime.persistedJobs = [mergedReflection];
  runtime.queueState = enqueue(initialQueueState(), mergedReflection);
}
it('persists a fallback without changing identity, owner, consent provenance or WAV', async () => {
  seedReflection();
  expect(await persistence.persistMergedSubjectFallback(mergedReflection, unowned)).toBe(true);
  const expected = { ...mergedReflection, subject: null };
  expect(runtime.persistedJobs).toEqual([expected]);
  expect(runtime.queueState.queue).toEqual([expected]);
  expect(JSON.parse(storage.setItem.mock.calls[0][1])).toEqual([expected]);
  expect(fs.deleteAsync).not.toHaveBeenCalled();
});
it('keeps both subject snapshots when the fallback cannot be persisted', async () => {
  seedReflection(); storage.setItem.mockRejectedValue(new Error('disk'));
  expect(await persistence.persistMergedSubjectFallback(mergedReflection, unowned)).toBe(false);
  expect(runtime.persistedJobs).toEqual([mergedReflection]);
  expect(runtime.queueState.queue).toEqual([mergedReflection]);
});
it.each(['missing', 'owner', 'subject-id', 'subject-kind', 'subject-absent', 'no-merge'])('refuses a stale recovery snapshot: %s', async change => {
  seedReflection();
  if (change === 'missing') runtime.persistedJobs = [];
  if (change === 'owner') runtime.persistedJobs = [{ ...mergedReflection, uid: 'other' }];
  if (change === 'subject-id') runtime.persistedJobs = [{ ...mergedReflection, subject: { kind: 'part', id: 'other' } }];
  if (change === 'subject-kind') runtime.persistedJobs = [{ ...mergedReflection, subject: { kind: 'mention', id: 'folded' } }];
  if (change === 'subject-absent') runtime.persistedJobs = [{ ...mergedReflection, subject: null }];
  if (change === 'no-merge') runtime.persistedJobs = [{ ...mergedReflection, mergedFrom: undefined }];
  expect(await persistence.persistMergedSubjectFallback(mergedReflection, unowned)).toBe(false);
  expect(storage.setItem).not.toHaveBeenCalled();
});
it('does not resurrect a runtime discard while the fallback write is pending', async () => {
  seedReflection();
  storage.setItem.mockImplementationOnce(async () => { runtime.queueState = initialQueueState(); });
  expect(await persistence.persistMergedSubjectFallback(mergedReflection, unowned)).toBe(true);
  expect(runtime.queueState.queue).toEqual([]);
});

// GOO-786: the server refused a letter's addressee, so the take is saved without it.
const letter = { ...job, addressee: { kind: 'to_person' as const, personName: 'Sam' } };
function seedLetter() {
  runtime.persistedJobs = [letter];
  runtime.queueState = enqueue(initialQueueState(), letter);
}
it('drops a refused addressee durably, then from the runtime queue, changing nothing else', async () => {
  seedLetter();
  expect(await persistence.persistDroppedAddresseeFallback('1')).toBe(true);
  const expected = { ...letter, addressee: null };
  expect(runtime.persistedJobs).toEqual([expected]);
  expect(runtime.queueState.queue).toEqual([expected]);
  expect(JSON.parse(storage.setItem.mock.calls[0][1])).toEqual([expected]);
  expect(fs.deleteAsync).not.toHaveBeenCalled();
});
it('keeps the addressee everywhere when the drop cannot be persisted', async () => {
  seedLetter(); storage.setItem.mockRejectedValue(new Error('disk'));
  expect(await persistence.persistDroppedAddresseeFallback('1')).toBe(false);
  expect(runtime.persistedJobs).toEqual([letter]);
  expect(runtime.queueState.queue).toEqual([letter]);
});
it('writes nothing for a job that is no longer persisted', async () => {
  seedLetter(); runtime.persistedJobs = [];
  expect(await persistence.persistDroppedAddresseeFallback('1')).toBe(false);
  expect(storage.setItem).not.toHaveBeenCalled();
});
it('does not resurrect a runtime discard while the addressee drop is being written', async () => {
  seedLetter();
  storage.setItem.mockImplementationOnce(async () => { runtime.queueState = initialQueueState(); });
  expect(await persistence.persistDroppedAddresseeFallback('1')).toBe(true);
  expect(runtime.queueState.queue).toEqual([]);
});
