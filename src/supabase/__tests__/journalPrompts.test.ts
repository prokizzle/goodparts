/**
 * The reflection-prompt calls of journalPrompts.ts (GOO-743): seeding, loading and resolving.
 * Only the Supabase client and the session read are faked; expectedCaller and the error mapping
 * run for real.
 */
import { createFakeSupabase, rpc, table, opArgs } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();
// A getter: the static import below is hoisted above mockFake's initialisation, so the client
// must be read when the module under test first touches it, not when the factory runs.
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));

import { seedPrompts, loadPrompts, resolvePrompt } from '../journalPrompts';

const PG_ERROR = { message: 'permission denied', code: '42501', details: 'row', hint: null };
const PG_ERROR_TEXT = 'permission denied [code=42501 details=row]';

/** A prompts row as PostgREST returns it. */
function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    type: 'reflect',
    text: 'What did the critic want?',
    target_kind: 'part',
    target_id: 'part-1',
    target_id_2: null,
    payload: null,
    priority: 5,
    created_at: '2026-10-01T12:00:00Z',
    ...overrides,
  };
}

beforeEach(() => {
  mockFake.reset();
});

describe('seedPrompts', () => {
  it('sends the onboarding answers, naming the account they belong to (GOO-557)', async () => {
    await seedPrompts('The Critic', 'work stress', 'user-1');

    const [call] = mockFake.calls;
    expect(call).toMatchObject({
      kind: 'rpc',
      target: 'seed_prompts',
      args: [{ p_first_part: 'The Critic', p_focus: 'work stress' }],
    });
    expect(call.ops).toEqual([['setHeader', [EXPECTED_CALLER_HEADER, 'user-1']]]);
  });

  it('sends null answers as-is and no header when there is no account to state', async () => {
    await seedPrompts(null, null);

    const [call] = mockFake.calls;
    expect(call.args).toEqual([{ p_first_part: null, p_focus: null }]);
    expect(call.ops).toEqual([]);
  });

  it('throws the mapped error when the seed fails', async () => {
    mockFake.on(rpc('seed_prompts'), { error: PG_ERROR });

    await expect(seedPrompts('a', 'b', 'user-1')).rejects.toThrow(PG_ERROR_TEXT);
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(seedPrompts('a', 'b')).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('loadPrompts', () => {
  it('asks for open prompts, highest priority then newest first, 20 by default', async () => {
    mockFake.on(table('prompts'), { data: [] });

    await expect(loadPrompts()).resolves.toEqual([]);

    const [call] = mockFake.calls;
    expect(call).toMatchObject({ kind: 'from', target: 'prompts' });
    expect(call.ops).toEqual([
      ['select', ['id,type,text,target_kind,target_id,target_id_2,payload,priority,created_at']],
      ['eq', ['status', 'open']],
      ['order', ['priority', { ascending: false }]],
      ['order', ['created_at', { ascending: false }]],
      ['limit', [20]],
    ]);
  });

  it('honours an explicit limit', async () => {
    mockFake.on(table('prompts'), { data: [] });

    await expect(loadPrompts(3)).resolves.toEqual([]);
    expect(opArgs(mockFake.calls[0], 'limit')).toEqual([3]);
  });

  it('maps rows to camelCase prompts, keeping the second target for a merge suggestion', async () => {
    mockFake.on(table('prompts'), {
      data: [
        row(),
        row({
          id: 'p2',
          type: 'disambiguate',
          target_id_2: 'part-2',
          payload: { suggestedName: 'Inner Critic', confidence: 0.8, reason: 'same voice' },
          priority: 9,
        }),
        row({
          id: 'p3',
          payload: {
            source: 'quote_back',
            subject: { kind: 'part', id: 'part-1' },
            quoted_snippet: 'The meeting kept me up.',
            source_entry_id: 'entry-1',
          },
        }),
      ],
    });

    await expect(loadPrompts()).resolves.toEqual([
      {
        id: 'p1',
        type: 'reflect',
        text: 'What did the critic want?',
        targetKind: 'part',
        targetId: 'part-1',
        targetId2: null,
        payload: null,
        priority: 5,
        createdAt: '2026-10-01T12:00:00Z',
      },
      {
        id: 'p2',
        type: 'disambiguate',
        text: 'What did the critic want?',
        targetKind: 'part',
        targetId: 'part-1',
        targetId2: 'part-2',
        payload: { suggestedName: 'Inner Critic', confidence: 0.8, reason: 'same voice' },
        priority: 9,
        createdAt: '2026-10-01T12:00:00Z',
      },
      {
        id: 'p3',
        type: 'reflect',
        text: 'What did the critic want?',
        targetKind: 'part',
        targetId: 'part-1',
        targetId2: null,
        payload: {
          source: 'quote_back',
          subject: { kind: 'part', id: 'part-1' },
          quotedSnippet: 'The meeting kept me up.',
          sourceEntryId: 'entry-1',
        },
        priority: 5,
        createdAt: '2026-10-01T12:00:00Z',
      },
    ]);
  });

  it('reads a payload stored as a JSON string scalar, the pre-GOO-939 shape (GOO-941)', async () => {
    mockFake.on(table('prompts'), {
      data: [row({ payload: JSON.stringify({ suggestedName: 'The Unplugged Part', reason: 'Both go numb.' }) })],
    });

    const [prompt] = await loadPrompts();

    expect(prompt.payload).toEqual({ suggestedName: 'The Unplugged Part', reason: 'Both go numb.' });
  });

  it('maps a missing created_at to null rather than inventing a date', async () => {
    mockFake.on(table('prompts'), { data: [row({ created_at: undefined })] });

    const [prompt] = await loadPrompts();

    expect(prompt.createdAt).toBeNull();
  });

  it('drops a payload that is not a plain object (string, number, array)', async () => {
    mockFake.on(table('prompts'), {
      data: [row({ payload: 'text' }), row({ payload: 42 }), row({ payload: ['a'] })],
    });

    const prompts = await loadPrompts();

    expect(prompts.map((p) => p.payload)).toEqual([null, null, null]);
  });

  it('blanks mistyped payload fields so the UI never calls .trim() on a number', async () => {
    mockFake.on(table('prompts'), {
      data: [row({ payload: { suggestedName: 123, confidence: 'high', reason: false, extra: 'x' } })],
    });

    const [prompt] = await loadPrompts();

    expect(prompt.payload).toEqual({ suggestedName: undefined, confidence: undefined, reason: undefined });
  });

  it('throws the mapped error when the read fails', async () => {
    mockFake.on(table('prompts'), { error: PG_ERROR });

    await expect(loadPrompts()).rejects.toThrow(PG_ERROR_TEXT);
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(loadPrompts()).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('resolvePrompt', () => {
  it('retires the prompt for the account the action was started by, not a replacement session', async () => {
    await resolvePrompt('p1', 'answered', 'user-1');

    const [call] = mockFake.calls;
    expect(call).toMatchObject({
      kind: 'rpc',
      target: 'resolve_prompt',
      args: [{ p_prompt_id: 'p1', p_status: 'answered' }],
    });
    expect(call.ops).toEqual([['setHeader', [EXPECTED_CALLER_HEADER, 'user-1']]]);
  });

  it('sends a dismissal without a header when there is no account to state', async () => {
    await resolvePrompt('p2', 'dismissed');

    const [call] = mockFake.calls;
    expect(call.args).toEqual([{ p_prompt_id: 'p2', p_status: 'dismissed' }]);
    expect(call.ops).toEqual([]);
  });

  it('throws the server’s session_mismatch rejection as a mapped error', async () => {
    mockFake.on(rpc('resolve_prompt'), { error: { message: 'session_mismatch' } });

    await expect(resolvePrompt('p1', 'answered', 'user-1')).rejects.toThrow(/^session_mismatch$/);
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(resolvePrompt('p1', 'dismissed')).rejects.toThrow('no session');
    expect(mockFake.calls).toHaveLength(0);
  });
});
