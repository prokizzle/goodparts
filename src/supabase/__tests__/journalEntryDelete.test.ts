/** The single-entry delete wrappers (GOO-1040), driven through the recording Supabase fake. */
import { bucket, createFakeSupabase, opArgs, rpc, table, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';
import { EntryDeleteUnavailableError } from '../../services/entryDeleteFlow';

const mockFake = createFakeSupabase();

jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'u1'),
}));

import {
  beginEntryDelete,
  cancelEntryDelete,
  deleteEntry,
  loadStampedEntries,
  removeOwnEntryAudio,
  verifyEntryDeleted,
} from '../journalEntryDelete';

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

function onlyCall(name: string): FakeCall {
  const matching = mockFake.calls.filter(rpc(name));
  expect(matching).toHaveLength(1);
  return matching[0];
}

const DELETED = { entry_id: 'entry-1', outcome: 'deleted', artifacts: [{ artifact: 'entry', status: 'removed', count: 1 }] };

beforeEach(() => mockFake.reset());

describe('the four RPCs', () => {
  it('begins as the stated caller and reads the recording key', async () => {
    mockFake.on(rpc('begin_entry_delete'), { data: { entry_id: 'entry-1', outcome: 'begun', audio_object_key: 'u1/a.wav' } });
    await expect(beginEntryDelete('entry-1', 'u1', null)).resolves.toEqual({ outcome: 'begun', audioObjectKey: 'u1/a.wav' });
    const call = onlyCall('begin_entry_delete');
    expect(call.args).toEqual([{ p_entry_id: 'entry-1' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('cancels, deletes and verifies the same way', async () => {
    mockFake.on(rpc('cancel_entry_delete'), { data: { entry_id: 'entry-1', outcome: 'cancelled' } });
    mockFake.on(rpc('delete_entry'), { data: DELETED });
    mockFake.on(rpc('verify_entry_deleted'), { data: DELETED });
    await expect(cancelEntryDelete('entry-1', 'u1', null)).resolves.toEqual({ outcome: 'cancelled' });
    await expect(deleteEntry('entry-1', 'u1')).resolves.toMatchObject({ outcome: 'deleted' });
    await expect(verifyEntryDeleted('entry-1', 'u1')).resolves.toMatchObject({ outcome: 'deleted' });
    for (const name of ['cancel_entry_delete', 'delete_entry', 'verify_entry_deleted']) {
      expect(callerHeader(onlyCall(name))).toBe('u1');
    }
  });

  it('throws the unavailable error when the database has no such function', async () => {
    mockFake.on(rpc('begin_entry_delete'), { error: { message: 'not found', code: 'PGRST202' } });
    mockFake.on(rpc('verify_entry_deleted'), { error: { message: 'undefined function', code: '42883' } });
    await expect(beginEntryDelete('entry-1', 'u1', null)).rejects.toBeInstanceOf(EntryDeleteUnavailableError);
    await expect(verifyEntryDeleted('entry-1', 'u1')).rejects.toBeInstanceOf(EntryDeleteUnavailableError);
  });

  it('reads a begin the database has not granted this role as unavailable', async () => {
    mockFake.on(rpc('begin_entry_delete'), {
      error: { message: 'permission denied for function begin_entry_delete', code: '42501' },
    });
    await expect(beginEntryDelete('entry-1', 'u1', null)).rejects.toBeInstanceOf(EntryDeleteUnavailableError);
  });

  it('passes on any other permission refusal, and a grant denial from the other three', async () => {
    mockFake.on(rpc('begin_entry_delete'), { error: { message: 'app_not_allowed', code: '42501' } });
    mockFake.on(rpc('delete_entry'), {
      error: { message: 'permission denied for function delete_entry', code: '42501' },
    });
    await expect(beginEntryDelete('entry-1', 'u1', null)).rejects.toThrow('app_not_allowed [code=42501]');
    await expect(deleteEntry('entry-1', 'u1')).rejects.toThrow(
      'permission denied for function delete_entry [code=42501]',
    );
  });

  it('throws any other database error as it is', async () => {
    mockFake.on(rpc('delete_entry'), { error: { message: 'session_mismatch', code: 'P0001' } });
    await expect(deleteEntry('entry-1', 'u1')).rejects.toThrow('session_mismatch [code=P0001]');
  });

  it('throws on an answer it cannot read', async () => {
    mockFake.on(rpc('delete_entry'), { data: null });
    await expect(deleteEntry('entry-1', 'u1')).rejects.toThrow('delete_entry returned an unexpected response');
  });

  // GOO-1050: a stamp token makes the begin the stamp's owner, and cancel and delete act only under it.
  it('sends the stamp token to begin and cancel, and never to delete or verify', async () => {
    mockFake.on(rpc('begin_entry_delete'), {
      data: { entry_id: 'entry-1', outcome: 'begun', audio_object_key: null, stamp: 's-1' },
    });
    mockFake.on(rpc('cancel_entry_delete'), { data: { entry_id: 'entry-1', outcome: 'cancelled', superseded: true } });
    mockFake.on(rpc('delete_entry'), { data: DELETED });
    mockFake.on(rpc('verify_entry_deleted'), { data: DELETED });
    await expect(beginEntryDelete('entry-1', 'u1', 's-1')).resolves.toEqual({ outcome: 'begun', audioObjectKey: null });
    await expect(cancelEntryDelete('entry-1', 'u1', 's-1')).resolves.toEqual({ outcome: 'cancelled' });
    await expect(deleteEntry('entry-1', 'u1')).resolves.toMatchObject({ outcome: 'deleted' });
    await verifyEntryDeleted('entry-1', 'u1');
    for (const name of ['begin_entry_delete', 'cancel_entry_delete']) {
      expect(onlyCall(name).args).toEqual([{ p_entry_id: 'entry-1', p_stamp: 's-1' }]);
    }
    for (const name of ['delete_entry', 'verify_entry_deleted']) {
      expect(onlyCall(name).args).toEqual([{ p_entry_id: 'entry-1' }]);
    }
  });

  it('sends no token when it has none, as builds before GOO-1050 did', async () => {
    mockFake.on(rpc('cancel_entry_delete'), { data: { entry_id: 'entry-1', outcome: 'cancelled' } });
    await cancelEntryDelete('entry-1', 'u1', null);
    expect(onlyCall('cancel_entry_delete').args).toEqual([{ p_entry_id: 'entry-1' }]);
  });

  // The migration and the OTA ship apart: a database without the token forms still deletes.
  it.each(['begin_entry_delete', 'cancel_entry_delete'])(
    'falls back to %s without a token on a database that has no token form',
    async (name) => {
      const answers: Record<string, unknown> = {
        begin_entry_delete: { entry_id: 'entry-1', outcome: 'begun', audio_object_key: null },
        cancel_entry_delete: { entry_id: 'entry-1', outcome: 'cancelled' },
      };
      mockFake.once(rpc(name), { error: { message: 'Could not find the function', code: 'PGRST202' } });
      mockFake.on(rpc(name), { data: answers[name] });
      const call = { begin_entry_delete: beginEntryDelete, cancel_entry_delete: cancelEntryDelete }[name] as (
        id: string,
        uid: string,
        stamp: string,
      ) => Promise<unknown>;
      await expect(call('entry-1', 'u1', 's-1')).resolves.toBeTruthy();
      expect(mockFake.calls.filter(rpc(name)).map((c) => c.args)).toEqual([
        [{ p_entry_id: 'entry-1', p_stamp: 's-1' }],
        [{ p_entry_id: 'entry-1' }],
      ]);
    },
  );

  it('is unavailable when neither form exists', async () => {
    mockFake.on(rpc('begin_entry_delete'), { error: { message: 'Could not find the function', code: 'PGRST202' } });
    await expect(beginEntryDelete('entry-1', 'u1', 's-1')).rejects.toBeInstanceOf(EntryDeleteUnavailableError);
    expect(mockFake.calls.filter(rpc('begin_entry_delete'))).toHaveLength(2);
  });

  it('does not fall back on 42883, which a body that ran raised', async () => {
    mockFake.on(rpc('cancel_entry_delete'), { error: { message: 'function private.x does not exist', code: '42883' } });
    await expect(cancelEntryDelete('entry-1', 'u1', 's-1')).rejects.toBeInstanceOf(EntryDeleteUnavailableError);
    expect(mockFake.calls.filter(rpc('cancel_entry_delete'))).toHaveLength(1);
  });

  it('does not fall back on any other error', async () => {
    mockFake.on(rpc('cancel_entry_delete'), { error: { message: 'session_mismatch', code: 'P0001' } });
    await expect(cancelEntryDelete('entry-1', 'u1', 's-1')).rejects.toThrow('session_mismatch [code=P0001]');
    expect(mockFake.calls.filter(rpc('cancel_entry_delete'))).toHaveLength(1);
  });

  it('sends nothing without a session', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(beginEntryDelete('entry-1', 'u1', null)).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('removeOwnEntryAudio', () => {
  it('removes a recording under this account’s prefix, and confirms it from Storage’s answer', async () => {
    mockFake.on(bucket('entry-audio'), { data: [{ name: 'u1/a.wav' }], error: null });
    await expect(removeOwnEntryAudio(' u1/a.wav ', 'u1')).resolves.toBe(true);
    const [call] = mockFake.calls.filter(bucket('entry-audio'));
    expect(opArgs(call, 'remove')).toEqual([['u1/a.wav']]);
  });

  // GOO-1040 review: Storage answers an empty list, not an error, for an object that is absent or
  // that its policy filtered out (another account's session). Neither is a removal.
  it.each([
    ['an empty list', { data: [], error: null }],
    ['another object', { data: [{ name: 'u1/b.wav' }], error: null }],
    ['no data', { data: null, error: null }],
  ])('does not count %s as removed', async (_label, response) => {
    mockFake.on(bucket('entry-audio'), response);
    await expect(removeOwnEntryAudio('u1/a.wav', 'u1')).resolves.toBe(false);
  });

  it('refuses a key outside this account without sending it', async () => {
    await expect(removeOwnEntryAudio('anon-1/a.wav', 'u1')).rejects.toThrow('outside this account');
    expect(mockFake.calls).toHaveLength(0);
  });

  it('throws a Storage error', async () => {
    mockFake.on(bucket('entry-audio'), { error: { message: 'denied', code: '403' } });
    await expect(removeOwnEntryAudio('u1/a.wav', 'u1')).rejects.toThrow('denied [code=403]');
  });
});

// GOO-1040 launch sweep: every stamped entry of the account, not only the feed's first page.
describe('loadStampedEntries', () => {
  it('reads the account’s stamped entries with their submit keys, mapped', async () => {
    mockFake.on(table('entries'), {
      data: [
        { id: 'e1', status: 'received', deleting_at: '2026-10-09T08:00:00Z', client_submit_key: 'k', audio_object_key: null },
        { id: 'e2', status: 'failed', deleting_at: '2026-10-09T07:00:00Z', client_submit_key: null, audio_object_key: null },
        { id: 'e3', status: 'received', deleting_at: '2026-10-09T06:00:00Z', audio_object_key: 'u1/k.wav' },
      ],
      error: null,
    });
    await expect(loadStampedEntries('u1')).resolves.toEqual([
      {
        id: 'e1',
        status: 'received',
        deletingAt: new Date('2026-10-09T08:00:00Z'),
        entryKeys: { clientSubmitKey: 'k', audioObjectKey: null },
      },
      { id: 'e2', status: 'failed', deletingAt: new Date('2026-10-09T07:00:00Z') },
      {
        id: 'e3',
        status: 'received',
        deletingAt: new Date('2026-10-09T06:00:00Z'),
        entryKeys: { clientSubmitKey: null, audioObjectKey: 'u1/k.wav' },
      },
    ]);
    const call = mockFake.calls[0];
    expect(opArgs(call, 'select')).toEqual(['id,status,deleting_at,client_submit_key,audio_object_key']);
    expect(opArgs(call, 'not')).toEqual(['deleting_at', 'is', null]);
  });

  it('reads a microsecond stamp on an engine that parses at most milliseconds (Hermes)', async () => {
    const NodeDate = Date;
    const hermesParse = (text: string) => (/\.\d{4,}/.test(text) ? Number.NaN : NodeDate.parse(text));
    class HermesDate extends NodeDate {
      constructor(...args: unknown[]) {
        if (args.length === 1 && typeof args[0] === 'string') super(hermesParse(args[0]));
        else super(...(args as [number]));
      }
      static parse = hermesParse;
    }
    global.Date = HermesDate as DateConstructor;
    try {
      mockFake.on(table('entries'), {
        data: [{ id: 'e1', status: 'failed', deleting_at: '2026-10-09T08:00:00.654321+00:00' }],
        error: null,
      });
      const stamped = await loadStampedEntries('u1');
      expect(stamped.map((entry) => [entry.id, entry.deletingAt.getTime()])).toEqual([
        ['e1', NodeDate.UTC(2026, 9, 9, 8, 0, 0, 654)],
      ]);
    } finally {
      global.Date = NodeDate;
    }
  });

  it('skips a row with no readable stamp', async () => {
    mockFake.on(table('entries'), { data: [{ id: 'e1', status: 'failed', deleting_at: 'not a date' }], error: null });
    await expect(loadStampedEntries('u1')).resolves.toEqual([]);
  });

  it('reads nothing for another account than the session’s, without asking', async () => {
    await expect(loadStampedEntries('u2')).resolves.toEqual([]);
    expect(mockFake.calls.filter(table('entries'))).toEqual([]);
    expect(mockFake.calls.filter(rpc('entry_delete_latest_begins'))).toEqual([]);
  });

  // GOO-1052: the sweep's grace counts from the latest begin; deleting_at keeps the first.
  it('adds each stamp’s latest begin, read as the stated caller', async () => {
    mockFake.on(table('entries'), {
      data: [
        { id: 'e1', status: 'failed', deleting_at: '2026-10-07T08:00:00Z' },
        { id: 'e2', status: 'failed', deleting_at: '2026-10-09T07:00:00Z' },
      ],
      error: null,
    });
    mockFake.on(rpc('entry_delete_latest_begins'), {
      data: [
        { entry_id: 'e1', begun_at: '2026-10-09T11:58:00.654321+00:00' },
        { entry_id: 'gone', begun_at: '2026-10-09T11:00:00Z' },
        { entry_id: 'e2', begun_at: 'not a date' },
      ],
      error: null,
    });
    await expect(loadStampedEntries('u1')).resolves.toEqual([
      {
        id: 'e1',
        status: 'failed',
        deletingAt: new Date('2026-10-07T08:00:00Z'),
        lastBegunAt: new Date('2026-10-09T11:58:00.654Z'),
      },
      { id: 'e2', status: 'failed', deletingAt: new Date('2026-10-09T07:00:00Z') },
    ]);
    expect(callerHeader(onlyCall('entry_delete_latest_begins'))).toBe('u1');
  });

  it('counts from the stamp alone on a database without the latest-begin read, and surfaces any other error', async () => {
    mockFake.on(table('entries'), { data: [{ id: 'e1', status: 'failed', deleting_at: '2026-10-07T08:00:00Z' }], error: null });
    mockFake.once(rpc('entry_delete_latest_begins'), { data: null, error: { message: 'no function', code: 'PGRST202' } });
    await expect(loadStampedEntries('u1')).resolves.toEqual([
      { id: 'e1', status: 'failed', deletingAt: new Date('2026-10-07T08:00:00Z') },
    ]);
    mockFake.on(rpc('entry_delete_latest_begins'), { data: null, error: { message: 'permission denied', code: '42501' } });
    await expect(loadStampedEntries('u1')).rejects.toThrow('permission denied');
  });

  it('reads nothing from a database without the column, and surfaces any other error', async () => {
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.deleting_at does not exist', code: '42703' } });
    await expect(loadStampedEntries('u1')).resolves.toEqual([]);
    mockFake.on(table('entries'), { data: null, error: { message: 'permission denied', code: '42501' } });
    await expect(loadStampedEntries('u1')).rejects.toThrow('permission denied');
    mockFake.reset();
    mockFake.on(table('entries'), { data: null, error: null });
    await expect(loadStampedEntries('u1')).resolves.toEqual([]);
  });
});
