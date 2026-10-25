/**
 * Entries: the entry-audio upload target, the lived-takes read, the submit and read guards that
 * answer before any request, and reanalyzing (src/supabase/journalEntries.ts, GOO-743). Only the
 * Supabase client is faked; expectedCaller and fromPostgrestError run for real. The submits and the
 * feed reads go through the vault (GOO-1034 PR4), whose bodies vaultWrites.test.ts and
 * vaultReads.test.ts hold.
 */
import { createFakeSupabase, rpc, table, bucket, opArgs, type FakeCall } from './fakeSupabaseClient';
import { SESSION_MISMATCH } from '../expectedCaller';

jest.mock('@sentry/react-native', () => ({ addBreadcrumb: jest.fn() }));

const mockFake = createFakeSupabase();
/** The uid requireSupabaseSession resolves to. */
const mockSessionUid = { value: 'uid-live' };
jest.mock('../config', () => ({
  // A getter: the module-under-test import is hoisted above mockFake, so read it at call time.
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => mockSessionUid.value),
}));
const mockVaultList = jest.fn();
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultList: (...args: unknown[]) => mockVaultList(...args),
}));

import {
  submitEntry,
  submitAudioEntry,
  createEntryAudioUploadUrl,
  deleteEntryAudio,
  loadEntries,
  loadEntry,
  loadLivedTakes,
  loadMoreEntries,
  reanalyzeEntry,
} from '../journalEntries';

const PG_ERROR = { message: 'permission denied', code: '42501', details: null, hint: null };

function onlyCall(): FakeCall {
  expect(mockFake.calls).toHaveLength(1);
  return mockFake.calls[0];
}

beforeEach(() => {
  mockFake.reset();
  mockVaultList.mockReset();
  mockSessionUid.value = 'uid-live';
});

describe('submitEntry', () => {
  it('refuses a blank transcript before touching the session or the server', async () => {
    mockFake.failSession(new Error('should not be reached'));
    await expect(submitEntry('   \n ')).rejects.toThrow('Cannot submit an empty entry');
    expect(mockFake.calls).toHaveLength(0);
  });

  it('does not send anything when there is no session', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(submitEntry('hello')).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });

});

describe('createEntryAudioUploadUrl', () => {
  it('mints an upsert upload URL under the session uid prefix', async () => {
    mockFake.on(bucket('entry-audio'), { data: { signedUrl: 'https://signed/put' }, error: null });
    await expect(createEntryAudioUploadUrl('job-1-abc')).resolves.toEqual({
      path: 'uid-live/job-1-abc.wav',
      signedUrl: 'https://signed/put',
    });
    const call = onlyCall();
    // upsert at mint time, so a retry of the same key overwrites instead of conflicting.
    expect(opArgs(call, 'createSignedUploadUrl')).toEqual(['uid-live/job-1-abc.wav', { upsert: true }]);
  });

  it('mints when the recording owner is the live session', async () => {
    mockFake.on(bucket('entry-audio'), { data: { signedUrl: 'https://signed/put' }, error: null });
    await expect(createEntryAudioUploadUrl('k', 'uid-live')).resolves.toEqual({
      path: 'uid-live/k.wav',
      signedUrl: 'https://signed/put',
    });
  });

  it("refuses to mint under another account's prefix, with the server's session_mismatch shape", async () => {
    const error = await createEntryAudioUploadUrl('k', 'uid-previous').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ message: SESSION_MISMATCH, code: '28000' });
    // Checked before anything is minted, so the previous account's audio is never uploaded.
    expect(mockFake.calls).toHaveLength(0);
  });

  it('surfaces a Storage error', async () => {
    mockFake.on(bucket('entry-audio'), { data: null, error: { message: 'bucket not found' } });
    await expect(createEntryAudioUploadUrl('k')).rejects.toThrow('bucket not found');
  });

  it.each([
    ['a null payload', null],
    ['a missing signedUrl', { path: 'x' }],
    ['an empty signedUrl', { signedUrl: '' }],
  ])('rejects %s with a clear message instead of a null dereference later', async (_label, data) => {
    mockFake.on(bucket('entry-audio'), { data, error: null });
    await expect(createEntryAudioUploadUrl('k')).rejects.toThrow(
      'createSignedUploadUrl returned an unexpected response',
    );
  });
});

describe('deleteEntryAudio', () => {
  it('removes the trimmed object path', async () => {
    await expect(deleteEntryAudio('  uid-live/k.wav ')).resolves.toBeUndefined();
    const call = onlyCall();
    expect(call.target).toBe('entry-audio');
    expect(opArgs(call, 'remove')).toEqual([['uid-live/k.wav']]);
  });

  it('refuses a blank path without calling Storage', async () => {
    await expect(deleteEntryAudio('   ')).rejects.toThrow('Cannot delete without a storage path');
    expect(mockFake.calls).toHaveLength(0);
  });

  it('rejects on a Storage error so the cleanup caller can decide to swallow it', async () => {
    mockFake.on(bucket('entry-audio'), { data: null, error: { message: 'not found', code: '404' } });
    await expect(deleteEntryAudio('uid/k.wav')).rejects.toThrow('not found [code=404]');
  });
});

describe('submitAudioEntry', () => {
  it('refuses a blank storage path before any request', async () => {
    await expect(submitAudioEntry(' ')).rejects.toThrow('Cannot submit an entry without a storage path');
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('loadLivedTakes (GOO-784, GOO-621)', () => {
  it('reads the newest lived takes only, apart from the feed, as ids and dates', async () => {
    mockFake.on(table('entries'), { data: [{ id: 't1', created_at: '2026-10-01T09:00:00Z' }], error: null });
    await expect(loadLivedTakes(60)).resolves.toEqual([{ id: 't1', createdAt: new Date('2026-10-01T09:00:00Z') }]);
    const call = onlyCall();
    expect(opArgs(call, 'select')).toEqual(['id,created_at']);
    expect(opArgs(call, 'eq')).toEqual(['source', 'take']);
    expect(opArgs(call, 'order')).toEqual(['created_at', { ascending: false }]);
    expect(opArgs(call, 'limit')).toEqual([60]);
  });

  it('reads no rows as none, and surfaces a read error', async () => {
    mockFake.on(table('entries'), { data: null, error: null });
    await expect(loadLivedTakes(60)).resolves.toEqual([]);
    mockFake.reset();
    mockFake.on(table('entries'), { data: null, error: PG_ERROR });
    await expect(loadLivedTakes(60)).rejects.toThrow('permission denied [code=42501]');
  });
});

// GOO-1047: entry detail opens any of the account's entries by id, not only the feed's first page.
describe('loadEntry', () => {
  it('answers null for an id that is not a uuid, without asking the server', async () => {
    await expect(loadEntry('not-an-entry')).resolves.toBeNull();
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('the feed pages', () => {
  it('asks the vault for 50 entries a first page and 20 a later one by default', async () => {
    mockVaultList.mockResolvedValue([]);
    await expect(loadEntries()).resolves.toEqual([]);
    await expect(loadMoreEntries('2026-10-08T11:00:00+00:00')).resolves.toEqual([]);
    expect(mockVaultList.mock.calls.map(([path, limit]) => [path, limit])).toEqual([['/entries', 50], ['/entries', 20]]);
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('reanalyzeEntry', () => {
  it('asks the server to re-run the pipeline for the entry', async () => {
    await expect(reanalyzeEntry('e1')).resolves.toBeUndefined();
    const call = onlyCall();
    expect(call.target).toBe('reanalyze_entry');
    expect(call.args).toEqual([{ p_entry_id: 'e1' }]);
  });

  it('surfaces a server rejection', async () => {
    mockFake.on(rpc('reanalyze_entry'), { data: null, error: { message: 'entry not found', details: 'e1' } });
    await expect(reanalyzeEntry('e1')).rejects.toThrow('entry not found [details=e1]');
  });
});
