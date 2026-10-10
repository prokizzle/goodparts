/**
 * Entries: submitting takes, the entry-audio upload target, listing and reanalyzing
 * (src/supabase/journalEntries.ts, GOO-743). Only the Supabase client is faked;
 * expectedCaller, mappers and fromPostgrestError run for real.
 */
import { createFakeSupabase, rpc, table, bucket, opArgs, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER, SESSION_MISMATCH } from '../expectedCaller';
import * as Sentry from '@sentry/react-native';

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

// GOO-786: an unsent letter goes to its own RPC; everything else is byte-identical to before.
const PART_ID = '5b1c0f7e-3c1a-4c7e-9a52-0e3f4c2b8d11';
const MISSING_RPC = { message: 'Could not find the function', code: 'PGRST202', details: null, hint: null };

describe('submitEntry with a letter addressee', () => {
  it('sends a take with no addressee (absent or null) exactly as before', async () => {
    mockFake.on(rpc('submit_entry'), { data: 'entry-1', error: null });
    await submitEntry('take', 42, 'prompt-9', 'job-1-123', null, 'uid-a', { addressee: null });
    await submitEntry('take', 42, 'prompt-9', 'job-1-123', null, 'uid-a', {});
    for (const call of mockFake.calls) {
      expect(call.target).toBe('submit_entry');
      expect(call.args).toEqual([
        { p_transcript: 'take', p_audio_duration: 42, p_prompt_id: 'prompt-9', p_client_key: 'job-1-123' },
      ]);
    }
  });

  it('calls submit_letter_entry with every argument named, the client key and subject pair included', async () => {
    mockFake.on(rpc('submit_letter_entry'), { data: 'entry-l', error: null });
    await expect(submitEntry('dear critic', 12, null, 'job-2-9', { kind: 'part', id: 'part-7' }, 'uid-a', {
      addressee: { kind: 'to_part', partId: PART_ID },
    })).resolves.toBe('entry-l');
    const call = onlyCall();
    expect(call.target).toBe('submit_letter_entry');
    expect(call.args).toEqual([{
      p_transcript: 'dear critic',
      p_audio_duration: 12,
      p_prompt_id: null,
      p_client_key: 'job-2-9',
      p_subject_kind: 'part',
      p_subject_id: 'part-7',
      p_letter_kind: 'to_part',
      p_letter_part_id: PART_ID,
    }]);
    expect(headerOf(call)).toBe('uid-a');
  });

  it('sends explicit nulls for an absent client key and subject', async () => {
    mockFake.on(rpc('submit_letter_entry'), { data: 'entry-l', error: null });
    await submitEntry('to future me', undefined, undefined, undefined, null, null, { addressee: { kind: 'to_self_future' } });
    expect(onlyCall().args).toEqual([{
      p_transcript: 'to future me',
      p_audio_duration: null,
      p_prompt_id: null,
      p_client_key: null,
      p_subject_kind: null,
      p_subject_id: null,
      p_letter_kind: 'to_self_future',
    }]);
  });

  it('falls back to submit_entry without the addressee when the server has no letter RPC yet', async () => {
    mockFake.on(rpc('submit_letter_entry'), { data: null, error: MISSING_RPC });
    mockFake.on(rpc('submit_entry'), { data: 'entry-plain', error: null });
    await expect(submitEntry('dear dana', 5, null, 'job-3', null, 'uid-a', {
      addressee: { kind: 'to_person', personName: 'Dana' },
    })).resolves.toBe('entry-plain');
    expect(mockFake.calls.map((c) => c.target)).toEqual(['submit_letter_entry', 'submit_entry']);
    expect(mockFake.calls[1].args).toEqual([
      { p_transcript: 'dear dana', p_audio_duration: 5, p_prompt_id: null, p_client_key: 'job-3' },
    ]);
    expect(headerOf(mockFake.calls[1])).toBe('uid-a');
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({
      data: { flow: 'submitEntry', code: 'PGRST202' },
    }));
  });

  it('surfaces a letter rejection rather than falling back', async () => {
    mockFake.on(rpc('submit_letter_entry'), {
      data: null, error: { message: 'letter_part_not_owned', code: '42501', details: null, hint: null },
    });
    await expect(submitEntry('take', 1, null, 'k', null, null, { addressee: { kind: 'to_part', partId: PART_ID } }))
      .rejects.toThrow('letter_part_not_owned [code=42501]');
    expect(onlyCall().target).toBe('submit_letter_entry');
  });
});

describe('submitAudioEntry with a letter addressee', () => {
  it('sends a take with no addressee exactly as before', async () => {
    mockFake.on(rpc('submit_audio_entry'), { data: 'entry-a', error: null });
    await submitAudioEntry('uid/k.wav', 120, null, null, 'uid-a', { addressee: null });
    expect(onlyCall().args).toEqual([{ p_storage_path: 'uid/k.wav', p_audio_duration: 120, p_prompt_id: null }]);
  });

  it('calls submit_audio_letter_entry with every argument named', async () => {
    mockFake.on(rpc('submit_audio_letter_entry'), { data: 'entry-al', error: null });
    await expect(submitAudioEntry(' uid/k.wav ', 120, 'prompt-1', { kind: 'mention', id: 'm-1' }, 'uid-a', {
      addressee: { kind: 'from_part', pendingPartName: 'The Tidier' },
    })).resolves.toBe('entry-al');
    const call = onlyCall();
    expect(call.target).toBe('submit_audio_letter_entry');
    expect(call.args).toEqual([{
      p_storage_path: 'uid/k.wav',
      p_audio_duration: 120,
      p_prompt_id: 'prompt-1',
      p_subject_kind: 'mention',
      p_subject_id: 'm-1',
      p_letter_kind: 'from_part',
      p_letter_name: 'The Tidier',
    }]);
    expect(headerOf(call)).toBe('uid-a');
  });

  it('sends null subject arguments when there is no subject', async () => {
    mockFake.on(rpc('submit_audio_letter_entry'), { data: 'entry-al', error: null });
    await submitAudioEntry('uid/k.wav', undefined, undefined, null, null, { addressee: { kind: 'to_self_past' } });
    expect(onlyCall().args[0]).toMatchObject({ p_subject_kind: null, p_subject_id: null, p_audio_duration: null });
  });

  it('falls back to submit_audio_entry when the server has no letter RPC yet (42883)', async () => {
    mockFake.on(rpc('submit_audio_letter_entry'), { data: null, error: { ...MISSING_RPC, code: '42883' } });
    mockFake.on(rpc('submit_audio_entry'), { data: 'entry-a', error: null });
    await expect(submitAudioEntry('uid/k.wav', 30, null, null, null, {
      addressee: { kind: 'to_person', personId: PART_ID },
    })).resolves.toBe('entry-a');
    expect(mockFake.calls.map((c) => c.target)).toEqual(['submit_audio_letter_entry', 'submit_audio_entry']);
    expect(mockFake.calls[1].args).toEqual([{ p_storage_path: 'uid/k.wav', p_audio_duration: 30, p_prompt_id: null }]);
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
  const ID = '5a7c9e1b-3d5f-4a8c-9e2b-4d6f8a0c2e4b';

  it('reads that one entry with the feed\'s columns and maps it like the feed', async () => {
    mockFake.on(table('entries'), { data: { ...ROW, id: ID }, error: null });
    const entry = await loadEntry(ID);
    const call = onlyCall();
    // The feed's columns, the delete stamp (GOO-1040) included.
    expect(opArgs(call, 'select')?.[0]).toMatch(/entry_parts\(parts\(role_category,name\)\).*,letter_addressee_name,deleting_at$/);
    expect(opArgs(call, 'eq')).toEqual(['id', ID]);
    expect(opArgs(call, 'maybeSingle')).toEqual([]);
    expect(entry).toMatchObject({ id: ID, transcript: 'clean', parts: [{ name: 'Critic', roleCategory: 'protector' }] });
  });

  it('answers null when no row comes back: deleted, or another account\'s under RLS', async () => {
    mockFake.on(table('entries'), { data: null, error: null });
    await expect(loadEntry(ID)).resolves.toBeNull();
  });

  it('reads again without the letter columns while the database has none', async () => {
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: { ...ROW, id: ID }, error: null });
    await expect(loadEntry(ID)).resolves.toMatchObject({ id: ID });
    expect(opArgs(mockFake.calls[1], 'select')?.[0]).not.toContain('letter_');
    expect(opArgs(mockFake.calls[1], 'eq')).toEqual(['id', ID]);
  });

  it('surfaces a read error, so the screen can offer retry rather than not found', async () => {
    mockFake.on(table('entries'), { data: null, error: PG_ERROR });
    await expect(loadEntry(ID)).rejects.toThrow('permission denied [code=42501]');
  });

  // GOO-1040 with GOO-1047: an entry opened by id carries the delete stamp and submit keys too, so
  // its screen offers a kept delete again and links held takes, and steps down without the column.
  it('carries the delete stamp and submit keys, and reads again without the stamp while the column is missing', async () => {
    mockFake.on(table('entries'), {
      data: { ...ROW, id: ID, deleting_at: '2026-10-09T08:00:00Z', client_submit_key: '3-1700' },
      error: null,
    });
    await expect(loadEntry(ID)).resolves.toMatchObject({
      deletingAt: new Date('2026-10-09T08:00:00Z'),
      clientSubmitKey: '3-1700',
    });
    mockFake.reset();
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.deleting_at does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: { ...ROW, id: ID }, error: null });
    await expect(loadEntry(ID)).resolves.toMatchObject({ id: ID });
    const fallback = opArgs(mockFake.calls[1], 'select')?.[0] as string;
    expect(fallback).not.toContain('deleting_at');
    expect(fallback).toContain('letter_kind');
  });

  it('answers null for an id that is not a uuid, without asking the server', async () => {
    await expect(loadEntry('not-an-entry')).resolves.toBeNull();
    expect(mockFake.calls).toHaveLength(0);
  });
});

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

  // GOO-910: home retires a part or person answered today, so each entry carries its subject. The
  // columns predate the letter ones, so the fallback read asks for them too.
  it('reads and maps the subject an entry is about, in the read and its fallback', async () => {
    mockFake.on(table('entries'), { data: [{ ...ROW, subject_kind: 'mention', subject_id: 'm1' }], error: null });
    const [entry] = await loadEntries();
    expect(opArgs(onlyCall(), 'select')?.[0]).toContain(',subject_kind,subject_id');
    expect(entry.subject).toEqual({ kind: 'mention', id: 'm1' });

    mockFake.reset();
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [], error: null });
    await loadEntries();
    expect(opArgs(mockFake.calls[1], 'select')?.[0]).toContain(',subject_kind,subject_id');
  });

  // GOO-1007: the Insights tab counts enriched takes by coalesce(occurred_at, created_at), so both
  // columns are read, in the fallback select too (they predate the letter columns).
  it('reads the source and occurred_at with and without the letter columns', async () => {
    mockFake.on(table('entries'), { data: [{ ...ROW, source: 'take', occurred_at: null }], error: null });
    const [entry] = await loadEntries();
    expect(opArgs(onlyCall(), 'select')?.[0]).toContain(',occurred_at,source,');
    expect(entry.source).toBe('take');

    mockFake.reset();
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [], error: null });
    await loadEntries();
    expect(opArgs(mockFake.calls[1], 'select')?.[0]).toContain(',occurred_at,source,');
  });

  // GOO-787: the feed shows an unsent letter's addressee.
  it('reads the letter columns and maps a letter entry', async () => {
    mockFake.on(table('entries'), {
      data: [{ ...ROW, letter_kind: 'to_part', letter_part_id: 'p1', letter_person_id: null, letter_addressee_name: 'The Critic' }],
      error: null,
    });
    const [entry] = await loadEntries();
    expect(opArgs(onlyCall(), 'select')?.[0]).toMatch(/,letter_kind,letter_part_id,letter_person_id,letter_addressee_name(,|$)/);
    expect(entry.letter).toEqual({ kind: 'to_part', partId: 'p1', name: 'The Critic' });
  });

  it('reads again without the letter columns while the database has none, so the journal still loads', async () => {
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [ROW], error: null });
    const entries = await loadEntries();
    expect(mockFake.calls).toHaveLength(2);
    expect(opArgs(mockFake.calls[1], 'select')?.[0]).not.toContain('letter_');
    expect(opArgs(mockFake.calls[1], 'limit')).toEqual([50]);
    expect(entries.map((e) => e.id)).toEqual(['e1']);
  });

  it('surfaces any other missing column rather than hiding it', async () => {
    mockFake.on(table('entries'), { data: null, error: { message: 'column entries.title does not exist', code: '42703' } });
    await expect(loadEntries()).rejects.toThrow('column entries.title does not exist');
    expect(mockFake.calls).toHaveLength(1);
  });

  // GOO-1040: a delete answered 'kept' leaves its stamp, so the entry screen can offer the delete
  // again for an entry whose status still reads as running once no withdrawal stands.
  // GOO-1040: the keys a take is admitted under, so a confirmed delete can tell which held take
  // the server refused for this entry. They predate the letter columns, so every read has them.
  it('reads the entry’s submit keys in every read, and maps them', async () => {
    mockFake.on(table('entries'), { data: [{ ...ROW, client_submit_key: '3-1700', audio_object_key: 'u1/3-1700.wav' }], error: null });
    const [entry] = await loadEntries();
    expect(opArgs(onlyCall(), 'select')?.[0]).toContain(',client_submit_key,audio_object_key');
    expect(entry).toMatchObject({ clientSubmitKey: '3-1700', audioObjectKey: 'u1/3-1700.wav' });

    mockFake.reset();
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [], error: null });
    await loadEntries();
    expect(opArgs(mockFake.calls[1], 'select')?.[0]).toContain(',client_submit_key,audio_object_key');
  });

  it('reads the delete stamp and maps it onto the entry', async () => {
    mockFake.on(table('entries'), { data: [{ ...ROW, deleting_at: '2026-10-09T08:00:00Z' }], error: null });
    const [entry] = await loadEntries();
    expect(opArgs(onlyCall(), 'select')?.[0]).toMatch(/,deleting_at$/);
    expect(entry.deletingAt).toEqual(new Date('2026-10-09T08:00:00Z'));
  });

  it('reads again with the letter columns but no stamp while the database has no deleting_at', async () => {
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.deleting_at does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [ROW], error: null });
    const [entry] = await loadEntries();
    expect(mockFake.calls).toHaveLength(2);
    const fallback = opArgs(mockFake.calls[1], 'select')?.[0] as string;
    expect(fallback).not.toContain('deleting_at');
    expect(fallback).toContain('letter_kind');
    expect('deletingAt' in entry).toBe(false);
  });

  it('steps down to the oldest read when the database has neither the stamp nor the letter columns', async () => {
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.deleting_at does not exist', code: '42703' } });
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [ROW], error: null });
    await expect(loadEntries()).resolves.toHaveLength(1);
    expect(mockFake.calls).toHaveLength(3);
    const last = opArgs(mockFake.calls[2], 'select')?.[0] as string;
    expect(last).not.toContain('letter_');
    expect(last).not.toContain('deleting_at');
  });

  it('surfaces a missing column the oldest read still meets, rather than looping', async () => {
    const missing = { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } };
    mockFake.on(table('entries'), missing);
    await expect(loadEntries()).rejects.toThrow('column entries.letter_kind does not exist');
    expect(mockFake.calls).toHaveLength(2);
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

  it('pages again without the letter columns while the database has none (GOO-787)', async () => {
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [ROW], error: null });
    await expect(loadMoreEntries('cursor', 3)).resolves.toHaveLength(1);
    expect(opArgs(mockFake.calls[1], 'lt')).toEqual(['created_at', 'cursor']);
    expect(opArgs(mockFake.calls[1], 'limit')).toEqual([3]);
  });
});

// GOO-1040 (app decision 038): an entry under a begun delete stays in the journal. A `kept` answer
// leaves the stamp on purpose so the delete can be retried, and an owed cancel is lost on a
// relaunch; hiding a stamped row would leave an entry nothing in the app can reach, retry or cancel.
describe('an entry under a begun delete', () => {
  const STAMPED = { ...ROW, deleting_at: '2026-10-09T00:00:00Z' };
  // The select names the column (the screen reads the stamp); no other op may mention it.
  const filtersDeletingAt = (call: FakeCall) =>
    JSON.stringify(call.ops.filter(([method]) => method !== 'select')).includes('deleting_at');

  it('is listed by the first page and by a later page, with no deleting_at filter', async () => {
    mockFake.on(table('entries'), { data: [STAMPED], error: null });
    await expect(loadEntries()).resolves.toMatchObject([{ id: 'e1', deletingAt: new Date(STAMPED.deleting_at) }]);
    await expect(loadMoreEntries('2026-10-10T00:00:00Z')).resolves.toMatchObject([{ id: 'e1' }]);
    expect(mockFake.calls).toHaveLength(2);
    expect(mockFake.calls.filter(filtersDeletingAt)).toEqual([]);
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
