/**
 * The Ago card's read (GOO-766): finished entries written inside given ranges, apart from the
 * paged feed, which rarely holds an entry a month or a year old. It goes through the vault's
 * /entries/written (GOO-1034 PR4), whose take-by-created_at, import-by-occurred_at filter the
 * worker's reads.test.ts holds; vaultReads.test.ts holds the per-range merge.
 */
import { createFakeSupabase } from './fakeSupabaseClient';

jest.mock('@sentry/react-native', () => ({ addBreadcrumb: jest.fn() }));

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'uid-live'),
}));
const mockGet = jest.fn();
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultGet: (...args: unknown[]) => mockGet(...args),
}));

import { WRITTEN_IN_LIMIT, loadEntriesWrittenIn } from '../journalEntries';

const YEAR = { from: new Date('2025-10-07T00:00:00Z'), to: new Date('2025-10-20T00:00:00Z') };

beforeEach(() => {
  mockFake.reset();
  mockGet.mockReset();
});

describe('loadEntriesWrittenIn', () => {
  it('asks for WRITTEN_IN_LIMIT candidates a range by default', async () => {
    mockGet.mockResolvedValueOnce({ items: [] });
    await expect(loadEntriesWrittenIn([YEAR])).resolves.toEqual([]);
    expect(mockGet).toHaveBeenCalledWith('/entries/written', {
      from: '2025-10-07T00:00:00.000Z',
      to: '2025-10-20T00:00:00.000Z',
      limit: WRITTEN_IN_LIMIT,
    });
  });

  it('reads nothing for no ranges', async () => {
    await expect(loadEntriesWrittenIn([])).resolves.toEqual([]);
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockFake.calls).toHaveLength(0);
  });

  it('surfaces a read error', async () => {
    mockGet.mockRejectedValueOnce(new Error('vault_unavailable [code=503 details=vault_reads]'));
    await expect(loadEntriesWrittenIn([YEAR])).rejects.toThrow('vault_unavailable');
  });
});
