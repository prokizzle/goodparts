/**
 * Entries: submitting takes, the entry-audio upload target, listing and reanalyzing
 * (src/supabase/journalEntries.ts, GOO-743). Only the Supabase client is faked;
 * expectedCaller, mappers and fromPostgrestError run for real.
 */
import { createFakeSupabase, rpc, table, bucket, opArgs, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER, SESSION_MISMATCH } from '../expectedCaller';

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

import {
  submitEntry,
  submitAudioEntry,
  createEntryAudioUploadUrl,
  deleteEntryAudio,
  loadEntries,
  loadMoreEntries,
  reanalyzeEntry,
} from '../journalEntries';

const PG_ERROR = { message: 'permission denied', code: '42501', details: null, hint: null };

function onlyCall(): FakeCall {
  expect(mockFake.calls).toHaveLength(1);
  return mockFake.calls[0];
}

function headerOf(call: FakeCall): string | undefined {
  const args = opArgs(call, 'setHeader');
  if (!args) return undefined;
  expect(args[0]).toBe(EXPECTED_CALLER_HEADER);
  return args[1] as string;
}

beforeEach(() => {
  mockFake.reset();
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

  it('sends the trimmed transcript on the 3-arg form, with nulls for the absent optionals and no caller header', async () => {
    mockFake.on(rpc('submit_entry'), { data: 'entry-1', error: null });
    await expect(submitEntry('  a take  ')).resolves.toBe('entry-1');
    const call = onlyCall();
    expect(call.args).toEqual([{ p_transcript: 'a take', p_audio_duration: null, p_prompt_id: null }]);
    // p_client_key has no default: omitting the property is what selects the pre-key overload.
    expect(call.args[0]).not.toHaveProperty('p_client_key');
    expect(headerOf(call)).toBeUndefined();
  });

  it('sends the duration, prompt and idempotency key, and names the expected caller', async () => {
    mockFake.on(rpc('submit_entry'), { data: 'entry-2', error: null });
    await expect(submitEntry('take', 42, 'prompt-9', 'job-1-123', null, 'uid-a')).resolves.toBe('entry-2');
    const call = onlyCall();
    expect(call.args).toEqual([
      { p_transcript: 'take', p_audio_duration: 42, p_prompt_id: 'prompt-9', p_client_key: 'job-1-123' },
    ]);
    expect(headerOf(call)).toBe('uid-a');
  });

  it('sends an explicit null client key alongside a subject so the 6-arg overload is selected', async () => {
    mockFake.on(rpc('submit_entry'), { data: 'entry-3', error: null });
    await submitEntry('take', undefined, null, undefined, { kind: 'part', id: 'part-7' });
    expect(onlyCall().args).toEqual([
      {
        p_transcript: 'take',
        p_audio_duration: null,
        p_prompt_id: null,
        p_client_key: null,
        p_subject_kind: 'part',
        p_subject_id: 'part-7',
      },
    ]);
  });

  it('keeps the idempotency key when a subject is also stored', async () => {
    mockFake.on(rpc('submit_entry'), { data: 'entry-4', error: null });
    await submitEntry('take', 3, undefined, 'key-1', { kind: 'insight', id: 'ins-1' });
    expect(onlyCall().args[0]).toMatchObject({
      p_client_key: 'key-1',
      p_subject_kind: 'insight',
      p_subject_id: 'ins-1',
    });
  });

  it('surfaces a server rejection with its Postgres code', async () => {
    mockFake.on(rpc('submit_entry'), { data: null, error: PG_ERROR });
    await expect(submitEntry('take')).rejects.toThrow('permission denied [code=42501]');
  });

  it.each([
    ['a non-string id', { id: 'x' }],
    ['an empty id', ''],
    ['no data at all', null],
  ])('rejects %s instead of returning it as an entry id', async (_label, data) => {
    mockFake.on(rpc('submit_entry'), { data, error: null });
    await expect(submitEntry('take')).rejects.toThrow('submit_entry returned an unexpected response');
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

  it('sends the trimmed path with nulls for the absent optionals and no subject or caller header', async () => {
    mockFake.on(rpc('submit_audio_entry'), { data: 'entry-a', error: null });
    await expect(submitAudioEntry(' uid/k.wav ')).resolves.toBe('entry-a');
    const call = onlyCall();
    expect(call.args).toEqual([{ p_storage_path: 'uid/k.wav', p_audio_duration: null, p_prompt_id: null }]);
    expect(headerOf(call)).toBeUndefined();
  });

  it('sends duration, prompt, subject and the expected caller', async () => {
    mockFake.on(rpc('submit_audio_entry'), { data: 'entry-b', error: null });
    await submitAudioEntry('uid/k.wav', 120, 'prompt-1', { kind: 'mention', id: 'm-1' }, 'uid-a');
    const call = onlyCall();
    expect(call.args).toEqual([
      {
        p_storage_path: 'uid/k.wav',
        p_audio_duration: 120,
        p_prompt_id: 'prompt-1',
        p_subject_kind: 'mention',
        p_subject_id: 'm-1',
      },
    ]);
    expect(headerOf(call)).toBe('uid-a');
  });

  it('surfaces a server rejection', async () => {
    mockFake.on(rpc('submit_audio_entry'), { data: null, error: { message: SESSION_MISMATCH, code: '28000' } });
    await expect(submitAudioEntry('uid/k.wav')).rejects.toThrow(`${SESSION_MISMATCH} [code=28000]`);
  });

  it.each([
    ['a non-string id', 7],
    ['an empty id', ''],
  ])('rejects %s instead of returning it as an entry id', async (_label, data) => {
    mockFake.on(rpc('submit_audio_entry'), { data, error: null });
    await expect(submitAudioEntry('uid/k.wav')).rejects.toThrow('submit_audio_entry returned an unexpected response');
  });
});

const ROW = {
  id: 'e1',
  transcript: 'raw',
  cleaned_transcript: 'clean',
  status: 'enriched',
  analysis_error: null,
  title: 'Title',
  mood_primary: null,
  themes: null,
  summary: null,
  created_at: '2026-09-01T10:00:00.123456+00:00',
  updated_at: null,
  entry_parts: [{ parts: { role_category: 'Protector', name: 'Critic' } }],
};

describe('loadEntries', () => {
  it('reads newest-first with the part-role embed and the default page of 50, mapped to entries', async () => {
    mockFake.on(table('entries'), { data: [ROW], error: null });
    const entries = await loadEntries();
    const call = onlyCall();
    expect(opArgs(call, 'select')?.[0]).toContain('entry_parts(parts(role_category,name))');
    expect(opArgs(call, 'order')).toEqual(['created_at', { ascending: false }]);
    expect(opArgs(call, 'limit')).toEqual([50]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'e1',
      transcript: 'clean',
      createdAtIso: ROW.created_at,
      parts: [{ name: 'Critic', roleCategory: 'protector' }],
    });
  });

  it('honours an explicit limit', async () => {
    mockFake.on(table('entries'), { data: [], error: null });
    await expect(loadEntries(5)).resolves.toEqual([]);
    expect(opArgs(onlyCall(), 'limit')).toEqual([5]);
  });

  it('surfaces a read error', async () => {
    mockFake.on(table('entries'), { data: null, error: PG_ERROR });
    await expect(loadEntries()).rejects.toThrow('permission denied [code=42501]');
  });
});

describe('loadMoreEntries', () => {
  it('pages strictly older than the cursor, newest-first, 20 by default', async () => {
    mockFake.on(table('entries'), { data: [ROW], error: null });
    const entries = await loadMoreEntries('2026-09-02T00:00:00Z');
    const call = onlyCall();
    expect(opArgs(call, 'lt')).toEqual(['created_at', '2026-09-02T00:00:00Z']);
    expect(opArgs(call, 'order')).toEqual(['created_at', { ascending: false }]);
    expect(opArgs(call, 'limit')).toEqual([20]);
    expect(entries.map((e) => e.id)).toEqual(['e1']);
  });

  it('honours an explicit limit', async () => {
    mockFake.on(table('entries'), { data: [], error: null });
    await loadMoreEntries('cursor', 3);
    expect(opArgs(onlyCall(), 'limit')).toEqual([3]);
  });

  it('surfaces a read error', async () => {
    mockFake.on(table('entries'), { data: null, error: { message: 'timeout', hint: 'retry' } });
    await expect(loadMoreEntries('cursor')).rejects.toThrow('timeout [hint=retry]');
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
