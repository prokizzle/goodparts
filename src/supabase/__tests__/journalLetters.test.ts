/**
 * Unsent letters on part and person detail (GOO-787). Only the Supabase client is faked; the
 * mappers and fromPostgrestError run for real.
 */
import { createFakeSupabase, table, opArgs } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));

import { listLettersForPart, listLettersForPerson } from '../journalLetters';

const PART_LETTER = {
  id: 'e1',
  created_at: '2026-09-30T10:00:00Z',
  title: 'Dear Critic',
  letter_kind: 'to_part',
  letter_part_id: 'p1',
  letter_person_id: null,
  letter_addressee_name: 'The Critic',
};

beforeEach(() => mockFake.reset());

describe('listLettersForPart', () => {
  it('reads one part’s letters newest first, up to the limit', async () => {
    mockFake.on(table('entries'), { data: [PART_LETTER], error: null });
    const rows = await listLettersForPart('p1', 5);
    const [call] = mockFake.calls;
    expect(opArgs(call, 'select')?.[0]).toBe(
      'id,created_at,title,letter_kind,letter_part_id,letter_person_id,letter_addressee_name',
    );
    expect(opArgs(call, 'eq')).toEqual(['letter_part_id', 'p1']);
    expect(opArgs(call, 'order')).toEqual(['created_at', { ascending: false }]);
    expect(opArgs(call, 'limit')).toEqual([5]);
    expect(rows).toEqual([
      {
        entryId: 'e1',
        createdAt: '2026-09-30T10:00:00Z',
        title: 'Dear Critic',
        letter: { kind: 'to_part', partId: 'p1', name: 'The Critic' },
      },
    ]);
  });

  it('drops a row that is not a letter it can label', async () => {
    mockFake.on(table('entries'), { data: [PART_LETTER, { ...PART_LETTER, id: 'e2', letter_kind: 'to_the_moon' }], error: null });
    await expect(listLettersForPart('p1', 5)).resolves.toHaveLength(1);
  });

  it('lists nothing for no data', async () => {
    mockFake.on(table('entries'), { data: null, error: null });
    await expect(listLettersForPart('p1', 5)).resolves.toEqual([]);
  });

  it('lists nothing while the database has no letter columns', async () => {
    mockFake.on(table('entries'), { data: null, error: { message: 'column entries.letter_part_id does not exist', code: '42703' } });
    await expect(listLettersForPart('p1', 5)).resolves.toEqual([]);
  });

  it('surfaces any other error', async () => {
    mockFake.on(table('entries'), { data: null, error: { message: 'permission denied', code: '42501' } });
    await expect(listLettersForPart('p1', 5)).rejects.toThrow('permission denied [code=42501]');
  });

  it('does not read without a session', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(listLettersForPart('p1', 5)).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('listLettersForPerson', () => {
  it('matches the person by roster id', async () => {
    mockFake.on(table('entries'), {
      data: [{ ...PART_LETTER, letter_kind: 'to_person', letter_part_id: null, letter_person_id: 'm1', letter_addressee_name: 'Maya' }],
      error: null,
    });
    const rows = await listLettersForPerson('m1', 3);
    expect(opArgs(mockFake.calls[0], 'eq')).toEqual(['letter_person_id', 'm1']);
    expect(opArgs(mockFake.calls[0], 'limit')).toEqual([3]);
    expect(rows[0].letter).toEqual({ kind: 'to_person', personId: 'm1', name: 'Maya' });
  });
});
