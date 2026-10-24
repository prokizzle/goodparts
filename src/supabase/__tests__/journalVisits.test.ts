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
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));

jest.mock('../../services/collectionGrant', () => {
  const actual = jest.requireActual('../../services/collectionGrant');
  const collectionGrantStatus = jest.fn();
  // The real refusal, over the mocked status (the real one would read device storage).
  const requireCollectionGrant = async (uid: string | null, options = {}) => {
    const status = await collectionGrantStatus(uid, options);
    if (status !== 'granted') throw new actual.CollectionGrantRequiredError(status);
  };
  return { ...actual, collectionGrantStatus, requireCollectionGrant };
});

import * as Sentry from '@sentry/react-native';
import { CollectionGrantRequiredError, collectionGrantStatus } from '../../services/collectionGrant';

import {
  createPartVisit,
  createSelfFindingVisit,
  listPartVisits,
  listSelfFindingVisits,
  type CreatePartVisitInput,
  type CreateSelfFindingVisitInput,
} from '../journalVisits';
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

const SELF_INPUT: CreateSelfFindingVisitInput = {
  promptId: 'body-settle',
  startedAt: '2026-09-25T10:00:00.000Z',
  completedAt: '2026-09-25T10:04:00.000Z',
  label: 'calm',
  note: 'Slower breath.',
  clientKey: 'self-finding:1790330400000',
};

const SELF_ROW = {
  id: 's1',
  kind: 'self_finding',
  part_id: null,
  prompt_id: 'body-settle',
  stance: null,
  label: 'calm',
  note: 'Slower breath.',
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

beforeEach(() => {
  mockFake.reset();
  jest.mocked(collectionGrantStatus).mockReset().mockResolvedValue('granted');
});

describe('creating a Visit without the collection grant (GOO-918)', () => {
  const creators = [
    ['part Visit', () => createPartVisit(INPUT, 'u1')],
    ['self-finding practice', () => createSelfFindingVisit(SELF_INPUT, 'u1')],
  ] as const;

  it.each(creators)('refuses a %s before any network call when the grant is missing', async (_kind, create) => {
    jest.mocked(collectionGrantStatus).mockResolvedValue('missing');
    await expect(create()).rejects.toBeInstanceOf(CollectionGrantRequiredError);
    expect(collectionGrantStatus).toHaveBeenCalledWith('u1', {});
    expect(mockFake.calls).toHaveLength(0);
  });

  it.each(creators)('refuses a %s while the grant cannot be checked', async (_kind, create) => {
    jest.mocked(collectionGrantStatus).mockResolvedValue('unknown');
    await expect(create()).rejects.toMatchObject({ reason: 'unknown' });
    expect(mockFake.calls).toHaveLength(0);
  });
});

it('is served from the journal barrel, which is the path tests mock', () => {
  expect(journal.createPartVisit).toBe(createPartVisit);
  expect(journal.listPartVisits).toBe(listPartVisits);
  expect(journal.createSelfFindingVisit).toBe(createSelfFindingVisit);
  expect(journal.listSelfFindingVisits).toBe(listSelfFindingVisits);
});

describe('every Visit call needs a session', () => {
  it.each([
    ['createPartVisit', () => createPartVisit(INPUT, 'u1')],
    ['listPartVisits', () => listPartVisits('p1', 5)],
    ['createSelfFindingVisit', () => createSelfFindingVisit(SELF_INPUT, 'u1')],
    ['listSelfFindingVisits', () => listSelfFindingVisits(5)],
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
    ['createSelfFindingVisit', rpc('create_visit'), () => createSelfFindingVisit(SELF_INPUT, 'u1')],
    ['listSelfFindingVisits', rpc('list_visits'), () => listSelfFindingVisits(5)],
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

  // GOO-1020: the server's refusal is the gate's unknown, which the Visit screens keep and retry.
  it('reads the server refusing for want of a recorded grant as the unknown grant refusal', async () => {
    mockFake.on(rpc('create_visit'), { data: null, error: { message: 'collection_grant_missing', code: 'P0001' } });

    const part = createPartVisit(INPUT, 'u1');
    await expect(part).rejects.toBeInstanceOf(CollectionGrantRequiredError);
    await expect(part).rejects.toMatchObject({ status: 'unknown' });
    await expect(createSelfFindingVisit(SELF_INPUT, 'u1')).rejects.toMatchObject({ status: 'unknown' });
  });

  it('leaves any other refusal as the server sent it', async () => {
    mockFake.on(rpc('create_visit'), { data: null, error: { message: 'part_not_found', code: 'P0001' } });

    await expect(createPartVisit(INPUT, 'u1')).rejects.toThrow('part_not_found [code=P0001]');
  });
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

// GOO-706: a self-finding practice shares create_visit and list_visits with part Visits.
describe('createSelfFindingVisit', () => {
  it('sends a practice with no part and no stance, as the stated caller, and returns its id', async () => {
    mockFake.on(rpc('create_visit'), { data: 's1' });

    await expect(createSelfFindingVisit(SELF_INPUT, 'u1')).resolves.toBe('s1');
    const call = onlyCall(rpc('create_visit'));
    expect(call.args).toEqual([{
      p_kind: 'self_finding',
      p_part_id: null,
      p_prompt_id: 'body-settle',
      p_started_at: '2026-09-25T10:00:00.000Z',
      p_completed_at: '2026-09-25T10:04:00.000Z',
      p_stance: null,
      p_label: 'calm',
      p_note: 'Slower breath.',
      p_client_key: 'self-finding:1790330400000',
    }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('sends explicit nulls for a bare practice, and no caller header without a uid', async () => {
    mockFake.on(rpc('create_visit'), { data: 's1' });

    await createSelfFindingVisit({ ...SELF_INPUT, label: null, note: null }, null);
    const call = onlyCall(rpc('create_visit'));
    expect(call.args).toEqual([expect.objectContaining({ p_label: null, p_note: null })]);
    expect(callerHeader(call)).toBeUndefined();
  });

  it.each([['null', null], ['an empty id', ''], ['an object', {}]])(
    'refuses %s as the stored id',
    async (_label, data) => {
      mockFake.on(rpc('create_visit'), { data });

      await expect(createSelfFindingVisit(SELF_INPUT, 'u1')).rejects.toThrow(
        'create_visit returned an unexpected response',
      );
    },
  );
});

describe('listSelfFindingVisits', () => {
  const FILTERED = { p_part_id: null, p_limit: 5, p_kind: 'self_finding' };
  const listArgs = () => mockFake.calls.filter(rpc('list_visits')).map((call) => call.args[0]);
  const listed = async (limit: number) => {
    const list = await listSelfFindingVisits(limit);
    if (list.status !== 'listed') throw new Error(`expected a list, got ${list.status}`);
    return list.rows;
  };

  beforeEach(() => jest.mocked(Sentry.captureMessage).mockClear());

  it('asks the server for the practices only, as many as it shows, mapped to camelCase', async () => {
    mockFake.on(rpc('list_visits'), { data: [SELF_ROW] });

    await expect(listSelfFindingVisits(5)).resolves.toEqual({
      status: 'listed',
      rows: [{
        id: 's1',
        promptId: 'body-settle',
        label: 'calm',
        note: 'Slower breath.',
        startedAt: '2026-09-25T10:00:00+00:00',
        completedAt: '2026-09-25T10:04:00+00:00',
      }],
    });
    expect(listArgs()).toEqual([FILTERED]);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  // A server that has not run 20260926000011: list_visits takes no p_kind. An unfiltered read
  // could return a wrong "last five", so there is no second read at all.
  it.each([
    ['PostgREST finds no such function', 'PGRST202'],
    ['Postgres finds no such function', '42883'],
  ])('is unavailable, not a filtered mixed list, when %s', async (_label, code) => {
    mockFake.on(rpc('list_visits'), (call: FakeCall) =>
      (call.args[0] as Record<string, unknown>).p_kind === undefined
        ? { data: [ROW, SELF_ROW], error: null }
        : { data: null, error: { message: 'no function', code } });

    await expect(listSelfFindingVisits(5)).resolves.toEqual({ status: 'unavailable' });
    expect(listArgs()).toEqual([FILTERED]);
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
    expect(Sentry.captureMessage).toHaveBeenCalledWith('list_visits has no kind filter: recent practices hidden', {
      level: 'warning',
      tags: { flow: 'listSelfFindingVisits', reason: 'missing_rpc' },
      extra: { code },
    });
  });

  it('throws for any other error, a refused kind included, and reports nothing as unavailable', async () => {
    mockFake.on(rpc('list_visits'), { data: null, error: { message: 'invalid_visit_kind', code: '22023' } });

    await expect(listSelfFindingVisits(5)).rejects.toThrow('invalid_visit_kind [code=22023]');
    expect(listArgs()).toEqual([FILTERED]);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it('keeps the server order and caps at the limit', async () => {
    const rows = ['s1', 's2', 's3'].map((id) => ({ ...SELF_ROW, id }));
    mockFake.on(rpc('list_visits'), { data: rows });

    expect((await listed(2)).map((v) => v.id)).toEqual(['s1', 's2']);
  });

  it('keeps a missing label or note as null', async () => {
    mockFake.on(rpc('list_visits'), { data: [{ ...SELF_ROW, label: null, note: undefined }] });

    const [bare] = await listed(5);
    expect(bare).toEqual(expect.objectContaining({ label: null, note: null }));
  });

  it.each([
    ['a part Visit', ROW],
    ['a row with no id', { ...SELF_ROW, id: null }],
    ['a row with no prompt', { ...SELF_ROW, prompt_id: 42 }],
    ['a row with no start', { ...SELF_ROW, started_at: null }],
    ['a row whose end is not a string', { ...SELF_ROW, completed_at: 1790330640000 }],
    ['a row that is not an object', null],
  ])('drops %s', async (_label, row) => {
    mockFake.on(rpc('list_visits'), { data: [row, { ...SELF_ROW, id: 's2' }] });

    expect((await listed(5)).map((v) => v.id)).toEqual(['s2']);
  });

  it.each([['null', null], ['a single row', SELF_ROW]])('refuses %s as the list', async (_label, data) => {
    mockFake.on(rpc('list_visits'), { data });

    await expect(listSelfFindingVisits(5)).rejects.toThrow('list_visits returned an unexpected response');
  });
});
