/**
 * Part Visits in supabase/journalVisits.ts (GOO-609): create_visit and list_visits, through the
 * vault only (GOO-1034 PR4). The session read and the vault calls are faked; the collection-grant
 * refusal and the row mappers run for real.
 */
import { createFakeSupabase } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));
const mockVault = { get: jest.fn(), post: jest.fn() };
jest.mock('../../vault/vaultClient', () => ({
  vaultLimit: jest.requireActual('../../vault/vaultClient').vaultLimit,
  vaultGet: (...args: unknown[]) => mockVault.get(...args),
  vaultPost: (...args: unknown[]) => mockVault.post(...args),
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

/** A refusal as vaultClient rethrows the vault's `{error}` answer. */
const DENIED = new Error('denied [code=403]');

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

/** The one body posted to /visits, and the account it was pinned to. */
function onlyPost(): { body: Record<string, unknown>; uid: unknown } {
  expect(mockVault.post).toHaveBeenCalledTimes(1);
  const [path, body, uid] = mockVault.post.mock.calls[0];
  expect(path).toBe('/visits');
  return { body, uid };
}

/** Answer each /visits list read with these rows. */
function listing(items: unknown[]): void {
  mockVault.get.mockResolvedValue({ items });
}

beforeEach(() => {
  mockFake.reset();
  mockVault.get.mockReset().mockResolvedValue({ items: [] });
  mockVault.post.mockReset().mockResolvedValue({ id: 'v1' });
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
    expect(mockVault.post).not.toHaveBeenCalled();
  });

  it.each(creators)('refuses a %s while the grant cannot be checked', async (_kind, create) => {
    jest.mocked(collectionGrantStatus).mockResolvedValue('unknown');
    await expect(create()).rejects.toMatchObject({ reason: 'unknown' });
    expect(mockVault.post).not.toHaveBeenCalled();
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
    expect(mockVault.get).not.toHaveBeenCalled();
    expect(mockVault.post).not.toHaveBeenCalled();
  });
});

describe('every Visit call surfaces the server error with its diagnostics', () => {
  it.each([
    ['createPartVisit', () => createPartVisit(INPUT, 'u1')],
    ['listPartVisits', () => listPartVisits('p1', 5)],
    ['createSelfFindingVisit', () => createSelfFindingVisit(SELF_INPUT, 'u1')],
    ['listSelfFindingVisits', () => listSelfFindingVisits(5)],
  ])('%s throws rather than reporting a Visit that did not happen', async (_name, run) => {
    mockVault.get.mockRejectedValue(DENIED);
    mockVault.post.mockRejectedValue(DENIED);

    await expect(run()).rejects.toThrow('denied [code=403]');
  });
});

describe('createPartVisit', () => {
  it('posts a part Visit as the stated caller and returns its id', async () => {
    await expect(createPartVisit(INPUT, 'u1')).resolves.toBe('v1');
    const { body, uid } = onlyPost();
    expect(body).toEqual({
      kind: 'part',
      part_id: 'p1',
      prompt_id: 'unblend-manager-feel',
      started_at: '2026-09-25T10:00:00.000Z',
      completed_at: '2026-09-25T10:04:00.000Z',
      stance: 'curious',
      note: 'It wanted a rest.',
      client_key: 'visit:p1:1790330400000',
    });
    expect(uid).toBe('u1');
  });

  // The stance is the Visit's label. create_visit refuses a part Visit that carries p_label
  // (invalid_visit_shape), so the key is left out and the server's default of null applies.
  it('never sends a label', async () => {
    await createPartVisit(INPUT, 'u1');
    expect('label' in onlyPost().body).toBe(false);
  });

  it('sends explicit nulls for an empty Visit, and no account without a uid', async () => {
    await createPartVisit({ ...INPUT, stance: null, note: null }, null);
    const { body, uid } = onlyPost();
    expect(body).toEqual(expect.objectContaining({ stance: null, note: null }));
    expect(uid).toBeNull();
  });

  it.each([['null', null], ['an empty id', ''], ['an object', {}]])(
    'refuses %s as the stored id',
    async (_label, id) => {
      mockVault.post.mockResolvedValue({ id });

      await expect(createPartVisit(INPUT, 'u1')).rejects.toThrow('create_visit returned an unexpected response');
    },
  );

  // GOO-1020: the server's refusal is the gate's unknown, which the Visit screens keep and retry.
  it('reads the server refusing for want of a recorded grant as the unknown grant refusal', async () => {
    mockVault.post.mockRejectedValue(new Error('collection_grant_missing [code=403]'));

    const part = createPartVisit(INPUT, 'u1');
    await expect(part).rejects.toBeInstanceOf(CollectionGrantRequiredError);
    await expect(part).rejects.toMatchObject({ status: 'unknown' });
    await expect(createSelfFindingVisit(SELF_INPUT, 'u1')).rejects.toMatchObject({ status: 'unknown' });
  });

  it('leaves any other refusal as the vault sent it', async () => {
    mockVault.post.mockRejectedValue(new Error('part_not_found [code=404]'));

    await expect(createPartVisit(INPUT, 'u1')).rejects.toThrow('part_not_found [code=404]');
  });
});

describe('listPartVisits', () => {
  it('reads one part\'s Visits and maps them to camelCase', async () => {
    listing([ROW]);

    await expect(listPartVisits('p1', 5)).resolves.toEqual([{
      id: 'v1',
      partId: 'p1',
      promptId: 'unblend-manager-feel',
      stance: 'curious',
      note: 'It wanted a rest.',
      startedAt: '2026-09-25T10:00:00+00:00',
      completedAt: '2026-09-25T10:04:00+00:00',
    }]);
    // Always a part id: a list with no part would also return the self-finding practices.
    expect(mockVault.get).toHaveBeenCalledWith('/visits', { part_id: 'p1', limit: 5 });
  });

  it('keeps the server order', async () => {
    listing([{ ...ROW, id: 'v2' }, ROW]);

    expect((await listPartVisits('p1', 5)).map((v) => v.id)).toEqual(['v2', 'v1']);
  });

  // Raw, as loadPartAppearances keeps it: partStanceLabel is the one place an unknown word is
  // dropped, so there is one rule.
  it('keeps an unknown stance raw, and a missing stance or note as null', async () => {
    listing([{ ...ROW, stance: 'grumpy' }, { ...ROW, id: 'v2', stance: null, note: undefined }]);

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
    listing([row, { ...ROW, id: 'v2' }]);

    expect((await listPartVisits('p1', 5)).map((v) => v.id)).toEqual(['v2']);
  });

  it('answers an empty list with no Visits', async () => {
    await expect(listPartVisits('p1', 5)).resolves.toEqual([]);
  });

  it('asks for no more than one vault page', async () => {
    await listPartVisits('p1', 500);
    expect(mockVault.get).toHaveBeenCalledWith('/visits', { part_id: 'p1', limit: 100 });
  });
});

// GOO-706: a self-finding practice shares create_visit and list_visits with part Visits.
describe('createSelfFindingVisit', () => {
  it('posts a practice with no part and no stance, as the stated caller, and returns its id', async () => {
    mockVault.post.mockResolvedValue({ id: 's1' });

    await expect(createSelfFindingVisit(SELF_INPUT, 'u1')).resolves.toBe('s1');
    const { body, uid } = onlyPost();
    expect(body).toEqual({
      kind: 'self_finding',
      part_id: null,
      prompt_id: 'body-settle',
      started_at: '2026-09-25T10:00:00.000Z',
      completed_at: '2026-09-25T10:04:00.000Z',
      stance: null,
      label: 'calm',
      note: 'Slower breath.',
      client_key: 'self-finding:1790330400000',
    });
    expect(uid).toBe('u1');
  });

  it('sends explicit nulls for a bare practice, and no account without a uid', async () => {
    await createSelfFindingVisit({ ...SELF_INPUT, label: null, note: null }, null);
    const { body, uid } = onlyPost();
    expect(body).toEqual(expect.objectContaining({ label: null, note: null }));
    expect(uid).toBeNull();
  });

  it.each([['null', null], ['an empty id', ''], ['an object', {}]])(
    'refuses %s as the stored id',
    async (_label, id) => {
      mockVault.post.mockResolvedValue({ id });

      await expect(createSelfFindingVisit(SELF_INPUT, 'u1')).rejects.toThrow(
        'create_visit returned an unexpected response',
      );
    },
  );
});

describe('listSelfFindingVisits', () => {
  const listed = async (limit: number) => {
    const list = await listSelfFindingVisits(limit);
    if (list.status !== 'listed') throw new Error(`expected a list, got ${list.status}`);
    return list.rows;
  };

  it('asks the vault for the practices only, as many as it shows, mapped to camelCase', async () => {
    listing([SELF_ROW]);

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
    expect(mockVault.get).toHaveBeenCalledWith('/visits', { kind: 'self_finding', limit: 5 });
  });

  it('throws for any refusal, a refused kind included', async () => {
    mockVault.get.mockRejectedValue(new Error('invalid_visit_kind [code=400]'));

    await expect(listSelfFindingVisits(5)).rejects.toThrow('invalid_visit_kind [code=400]');
  });

  it('keeps the vault order and caps at the limit', async () => {
    listing(['s1', 's2', 's3'].map((id) => ({ ...SELF_ROW, id })));

    expect((await listed(2)).map((v) => v.id)).toEqual(['s1', 's2']);
  });

  it('keeps a missing label or note as null', async () => {
    listing([{ ...SELF_ROW, label: null, note: undefined }]);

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
    listing([row, { ...SELF_ROW, id: 's2' }]);

    expect((await listed(5)).map((v) => v.id)).toEqual(['s2']);
  });
});
