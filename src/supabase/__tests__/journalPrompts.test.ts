/**
 * The reflection-prompt calls of journalPrompts.ts (GOO-743): seeding, loading and resolving.
 * The Supabase client, the session read and the vault calls are faked; expectedCaller and the
 * error mapping run for real. Loading and resolving go through the vault only (GOO-1034 PR4).
 */
import { createFakeSupabase, rpc } from './fakeSupabaseClient';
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
const mockVault = { list: jest.fn(), post: jest.fn() };
jest.mock('../../vault/vaultClient', () => ({
  vaultList: (...args: unknown[]) => mockVault.list(...args),
  vaultPost: (...args: unknown[]) => mockVault.post(...args),
}));

import { seedPrompts, loadPrompts, resolvePrompt } from '../journalPrompts';

const PG_ERROR = { message: 'permission denied', code: '42501', details: 'row', hint: null };
const PG_ERROR_TEXT = 'permission denied [code=42501 details=row]';

/** A prompts row as the vault returns it. */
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
  mockVault.list.mockReset().mockResolvedValue([]);
  mockVault.post.mockReset().mockResolvedValue({});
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
  it('lists the open prompts from the vault, 20 by default, and calls no table', async () => {
    await expect(loadPrompts()).resolves.toEqual([]);

    expect(mockVault.list).toHaveBeenCalledWith('/prompts', 20);
    expect(mockFake.calls).toEqual([]);
  });

  it('honours an explicit limit', async () => {
    await expect(loadPrompts(3)).resolves.toEqual([]);
    expect(mockVault.list).toHaveBeenCalledWith('/prompts', 3);
  });

  it('maps a null text to the empty string and drops the prompt, so no blank card or chip renders (goodparts-e6v)', async () => {
    // The 1.0.4 store builds crashed Home on `text.trim()` when the vault returned a prompt
    // whose text was null (Sentry GOODPARTS-ANDROID-16, GOODPARTS-IOS-24).
    mockVault.list.mockResolvedValue([row({ id: 'p-null', text: null }), row({ id: 'p-blank', text: '   ' }), row()]);

    await expect(loadPrompts()).resolves.toMatchObject([{ id: 'p1', text: 'What did the critic want?' }]);
  });

  it('maps rows to camelCase prompts, keeping the second target for a merge suggestion', async () => {
    mockVault.list.mockResolvedValue([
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
      ]);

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
    mockVault.list.mockResolvedValue([row({ payload: JSON.stringify({ suggestedName: 'The Unplugged Part', reason: 'Both go numb.' }) })]);

    const [prompt] = await loadPrompts();

    expect(prompt.payload).toEqual({ suggestedName: 'The Unplugged Part', reason: 'Both go numb.' });
  });

  it('maps a missing created_at to null rather than inventing a date', async () => {
    mockVault.list.mockResolvedValue([row({ created_at: undefined })]);

    const [prompt] = await loadPrompts();

    expect(prompt.createdAt).toBeNull();
  });

  it('drops a payload that is not a plain object (string, number, array)', async () => {
    mockVault.list.mockResolvedValue([row({ payload: 'text' }), row({ payload: 42 }), row({ payload: ['a'] })]);

    const prompts = await loadPrompts();

    expect(prompts.map((p) => p.payload)).toEqual([null, null, null]);
  });

  it('blanks mistyped payload fields so the UI never calls .trim() on a number', async () => {
    mockVault.list.mockResolvedValue([row({ payload: { suggestedName: 123, confidence: 'high', reason: false, extra: 'x' } })]);

    const [prompt] = await loadPrompts();

    expect(prompt.payload).toEqual({ suggestedName: undefined, confidence: undefined, reason: undefined });
  });

  it('throws what the vault read throws', async () => {
    mockVault.list.mockRejectedValue(new Error('vault_unavailable [code=503 details=vault_reads]'));

    await expect(loadPrompts()).rejects.toThrow('vault_unavailable [code=503 details=vault_reads]');
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(loadPrompts()).rejects.toThrow('no session');
    expect(mockVault.list).not.toHaveBeenCalled();
  });
});

describe('resolvePrompt', () => {
  it('retires the prompt through the vault for the account the action was started by', async () => {
    await resolvePrompt('p1', 'answered', 'user-1');

    expect(mockVault.post).toHaveBeenCalledWith('/prompts/p1/resolve', { status: 'answered' }, 'user-1');
    expect(mockFake.calls).toEqual([]);
  });

  it('sends a dismissal naming no account when there is none to state', async () => {
    await resolvePrompt('p2', 'dismissed');

    expect(mockVault.post).toHaveBeenCalledWith('/prompts/p2/resolve', { status: 'dismissed' }, undefined);
  });

  it('throws the vault’s session_mismatch refusal as it came', async () => {
    mockVault.post.mockRejectedValue(new Error('session_mismatch'));

    await expect(resolvePrompt('p1', 'answered', 'user-1')).rejects.toThrow(/^session_mismatch$/);
  });

  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));

    await expect(resolvePrompt('p1', 'dismissed')).rejects.toThrow('no session');
    expect(mockVault.post).not.toHaveBeenCalled();
  });
});
