/**
 * Part Visits in supabase/journalVisits.ts (GOO-609): create_visit and list_visits. Only the
 * Supabase edge is faked; the expected-caller helper and the error mapping run for real.
 */
import { createFakeSupabase, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));
// The barrel also loads journalWithdrawals, whose real Sentry import leaves a timer running.
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

import { createPartVisit, listPartVisits, type CreatePartVisitInput } from '../journalVisits';
import * as journal from '../journal';

const DENIED = { message: 'denied', code: '42501' };

const INPUT: CreatePartVisitInput = {
  partId: 'p1',
  promptId: 'unblend-manager-feel',
  startedAt: '2026-09-25T10:00:00.000Z',
  completedAt: '2026-09-25T10:04:00.000Z',
  stance: 'curious',
  note: 'It wanted a rest.',
  clientKey: 'visit:p1:1790330400000',
};

const ROW = {
  id: 'v1',
  kind: 'part',
  part_id: 'p1',
  prompt_id: 'unblend-manager-feel',
  stance: 'curious',
  label: null,
  note: 'It wanted a rest.',
  started_at: '2026-09-25T10:00:00+00:00',
  completed_at: '2026-09-25T10:04:00+00:00',
};

function onlyCall(match: (call: FakeCall) => boolean): FakeCall {
  const matching = mockFake.calls.filter(match);
  expect(matching).toHaveLength(1);
  return matching[0];
}

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

beforeEach(() => mockFake.reset());

it('is served from the journal barrel, which is the path tests mock', () => {
  expect(journal.createPartVisit).toBe(createPartVisit);
  expect(journal.listPartVisits).toBe(listPartVisits);
});

describe('every Visit call needs a session', () => {
  it.each([
    ['createPartVisit', () => createPartVisit(INPUT, 'u1')],
    ['listPartVisits', () => listPartVisits('p1', 5)],
  ])('%s sends nothing when signed out', async (_name, run) => {
    mockFake.failSession(new Error('Not signed in'));

    await expect(run()).rejects.toThrow('Not signed in');
    expect(mockFake.calls).toEqual([]);
  });
});

describe('every Visit call surfaces the server error with its diagnostics', () => {
  it.each([
    ['createPartVisit', rpc('create_visit'), () => createPartVisit(INPUT, 'u1')],
    ['listPartVisits', rpc('list_visits'), () => listPartVisits('p1', 5)],
  ])('%s throws rather than reporting a Visit that did not happen', async (_name, match, run) => {
    mockFake.on(match, { error: DENIED });

    await expect(run()).rejects.toThrow('denied [code=42501]');
  });
});

describe('createPartVisit', () => {
  it('sends a part Visit as the stated caller and returns its id', async () => {
    mockFake.on(rpc('create_visit'), { data: 'v1' });

    await expect(createPartVisit(INPUT, 'u1')).resolves.toBe('v1');
    const call = onlyCall(rpc('create_visit'));
    expect(call.args).toEqual([{
      p_kind: 'part',
      p_part_id: 'p1',
      p_prompt_id: 'unblend-manager-feel',
      p_started_at: '2026-09-25T10:00:00.000Z',
      p_completed_at: '2026-09-25T10:04:00.000Z',
      p_stance: 'curious',
      p_note: 'It wanted a rest.',
      p_client_key: 'visit:p1:1790330400000',
    }]);
    expect(callerHeader(call)).toBe('u1');
  });

  // The stance is the Visit's label. create_visit refuses a part Visit that carries p_label
  // (invalid_visit_shape), so the key is left out and the server's default of null applies.
  it('never sends p_label', async () => {
    mockFake.on(rpc('create_visit'), { data: 'v1' });

    await createPartVisit(INPUT, 'u1');
    const [args] = onlyCall(rpc('create_visit')).args as [Record<string, unknown>];
    expect('p_label' in args).toBe(false);
  });

  it('sends explicit nulls for an empty Visit, and no caller header without a uid', async () => {
    mockFake.on(rpc('create_visit'), { data: 'v1' });

    await createPartVisit({ ...INPUT, stance: null, note: null }, null);
    const call = onlyCall(rpc('create_visit'));
    expect(call.args).toEqual([expect.objectContaining({ p_stance: null, p_note: null })]);
    expect(callerHeader(call)).toBeUndefined();
  });

  it.each([['null', null], ['an empty id', ''], ['an object', {}]])(
    'refuses %s as the stored id',
    async (_label, data) => {
      mockFake.on(rpc('create_visit'), { data });

      await expect(createPartVisit(INPUT, 'u1')).rejects.toThrow('create_visit returned an unexpected response');
    },
  );
});

describe('listPartVisits', () => {
  it('reads one part\'s Visits and maps them to camelCase', async () => {
    mockFake.on(rpc('list_visits'), { data: [ROW] });

    await expect(listPartVisits('p1', 5)).resolves.toEqual([{
      id: 'v1',
      partId: 'p1',
      promptId: 'unblend-manager-feel',
      stance: 'curious',
      note: 'It wanted a rest.',
      startedAt: '2026-09-25T10:00:00+00:00',
      completedAt: '2026-09-25T10:04:00+00:00',
    }]);
    // Always a part id: a null p_part_id would also return the self-finding practices.
    expect(onlyCall(rpc('list_visits')).args).toEqual([{ p_part_id: 'p1', p_limit: 5 }]);
  });

  it('keeps the server order', async () => {
    mockFake.on(rpc('list_visits'), { data: [{ ...ROW, id: 'v2' }, ROW] });

    expect((await listPartVisits('p1', 5)).map((v) => v.id)).toEqual(['v2', 'v1']);
  });

  // Raw, as loadPartAppearances keeps it: partStanceLabel is the one place an unknown word is
  // dropped, so there is one rule.
  it('keeps an unknown stance raw, and a missing stance or note as null', async () => {
    mockFake.on(rpc('list_visits'), {
      data: [{ ...ROW, stance: 'grumpy' }, { ...ROW, id: 'v2', stance: null, note: undefined }],
    });

    const [grumpy, bare] = await listPartVisits('p1', 5);
    expect(grumpy.stance).toBe('grumpy');
    expect(bare).toEqual(expect.objectContaining({ stance: null, note: null }));
  });

  it.each([
    ['a self-finding practice', { ...ROW, kind: 'self_finding', part_id: null }],
    ['a row of another kind, even with a part', { ...ROW, kind: 'self_finding' }],
    ['a row with no id', { ...ROW, id: null }],
    ['a row with no part', { ...ROW, part_id: null }],
    ['a row with no prompt', { ...ROW, prompt_id: 42 }],
    ['a row with no start', { ...ROW, started_at: null }],
    ['a row whose end is not a string', { ...ROW, completed_at: 1790330640000 }],
    ['a row that is not an object', null],
  ])('drops %s', async (_label, row) => {
    mockFake.on(rpc('list_visits'), { data: [row, { ...ROW, id: 'v2' }] });

    expect((await listPartVisits('p1', 5)).map((v) => v.id)).toEqual(['v2']);
  });

  it('answers an empty list with no Visits', async () => {
    mockFake.on(rpc('list_visits'), { data: [] });

    await expect(listPartVisits('p1', 5)).resolves.toEqual([]);
  });

  it.each([['null', null], ['a single row', ROW]])('refuses %s as the list', async (_label, data) => {
    mockFake.on(rpc('list_visits'), { data });

    await expect(listPartVisits('p1', 5)).rejects.toThrow('list_visits returned an unexpected response');
  });
});
