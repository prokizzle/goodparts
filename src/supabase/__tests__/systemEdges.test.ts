import { createFakeSupabase, rpc } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() { return mockFake.client; },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'test-user'),
}));
const mockGet = jest.fn();
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultGet: (...args: unknown[]) => mockGet(...args),
}));

import { confirmPartRelationship, dismissPartRelationship, getSystemEdges, getSystemEdgesForPart } from '../systemEdges';

function onlyCall(name: string) {
  const calls = mockFake.calls.filter(rpc(name));
  expect(calls).toHaveLength(1);
  return calls[0]!;
}

beforeEach(() => {
  mockFake.reset();
  mockGet.mockReset();
});

it('reads all and per-part edges through the vault, never PostgREST', async () => {
  mockGet.mockResolvedValue({ items: [] });
  await expect(getSystemEdges()).resolves.toEqual([]);
  expect(mockGet).toHaveBeenCalledWith('/system/edges', { part_id: null });
  await expect(getSystemEdgesForPart('part-1')).resolves.toEqual([]);
  expect(mockGet).toHaveBeenLastCalledWith('/system/edges', { part_id: 'part-1' });
  expect(mockFake.calls).toEqual([]);
});

it('persists both verdicts with the expected-caller header', async () => {
  mockFake.on(rpc('dismiss_part_relationship'), { data: null });
  await expect(dismissPartRelationship('edge-1')).resolves.toBeUndefined();
  expect(onlyCall('dismiss_part_relationship').ops).toContainEqual(['setHeader', [EXPECTED_CALLER_HEADER, 'test-user']]);

  mockFake.on(rpc('confirm_part_relationship'), { data: null });
  await expect(confirmPartRelationship('edge-2')).resolves.toBeUndefined();
  expect(onlyCall('confirm_part_relationship').args).toEqual([{ p_relationship_id: 'edge-2' }]);
});

it('does not call the backend without a session and surfaces refusals', async () => {
  mockFake.failSession(new Error('signed out'));
  await expect(getSystemEdges()).rejects.toThrow('signed out');
  expect(mockGet).not.toHaveBeenCalled();
  expect(mockFake.calls).toEqual([]);

  mockFake.reset();
  mockGet.mockRejectedValueOnce(new Error('vault_unavailable [code=503 details=vault_reads]'));
  await expect(getSystemEdges()).rejects.toThrow('vault_unavailable');

  mockFake.on(rpc('confirm_part_relationship'), { error: { message: 'relationship_not_found', code: 'P0002' } });
  await expect(confirmPartRelationship('missing-edge')).rejects.toThrow('relationship_not_found');
});
