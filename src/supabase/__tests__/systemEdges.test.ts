import { createFakeSupabase, rpc } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() { return mockFake.client; },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'test-user'),
}));

import { confirmPartRelationship, dismissPartRelationship, getSystemEdges, getSystemEdgesForPart } from '../systemEdges';

function onlyCall(name: string) {
  const calls = mockFake.calls.filter(rpc(name));
  expect(calls).toHaveLength(1);
  return calls[0]!;
}

beforeEach(() => mockFake.reset());

it('reads all and per-part edges with the expected-caller header', async () => {
  mockFake.on(rpc('system_edges'), { data: [] });
  await expect(getSystemEdges()).resolves.toEqual([]);
  expect(onlyCall('system_edges').ops).toContainEqual(['setHeader', [EXPECTED_CALLER_HEADER, 'test-user']]);

  mockFake.on(rpc('system_edges_for_part'), { data: [] });
  await expect(getSystemEdgesForPart('part-1')).resolves.toEqual([]);
  expect(onlyCall('system_edges_for_part').args).toEqual([{ p_part_id: 'part-1' }]);
});

it('persists both verdicts with the expected-caller header', async () => {
  mockFake.on(rpc('dismiss_part_relationship'), { data: null });
  await expect(dismissPartRelationship('edge-1')).resolves.toBeUndefined();
  expect(onlyCall('dismiss_part_relationship').ops).toContainEqual(['setHeader', [EXPECTED_CALLER_HEADER, 'test-user']]);

  mockFake.on(rpc('confirm_part_relationship'), { data: null });
  await expect(confirmPartRelationship('edge-2')).resolves.toBeUndefined();
  expect(onlyCall('confirm_part_relationship').args).toEqual([{ p_relationship_id: 'edge-2' }]);
});

it('does not call the backend without a session and surfaces RPC errors', async () => {
  mockFake.failSession(new Error('signed out'));
  await expect(getSystemEdges()).rejects.toThrow('signed out');
  expect(mockFake.calls).toEqual([]);

  mockFake.reset();
  mockFake.on(rpc('system_edges'), { error: { message: 'app_scope_required', code: '42501' } });
  await expect(getSystemEdges()).rejects.toThrow('app_scope_required');

  mockFake.on(rpc('confirm_part_relationship'), { error: { message: 'relationship_not_found', code: 'P0002' } });
  await expect(confirmPartRelationship('missing-edge')).rejects.toThrow('relationship_not_found');
});
