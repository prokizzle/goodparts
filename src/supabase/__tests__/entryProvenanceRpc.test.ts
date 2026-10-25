/**
 * The GOO-596 RPCs through the recording Supabase fake: neither ever throws, and a missing RPC
 * (the app ahead of the migration) is no answer, not an error.
 */
import * as Sentry from '@sentry/react-native';
import { createFakeSupabase, rpc } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
const mockSession = { fail: null as unknown };

jest.mock('@sentry/react-native', () => ({ addBreadcrumb: jest.fn() }));
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => (mockSession.fail ? Promise.reject(mockSession.fail) : Promise.resolve('u1')),
}));

import { fetchEntryProvenance, recordEntryAudioRoute } from '../entryProvenanceRpc';

const addBreadcrumb = Sentry.addBreadcrumb as jest.Mock;

beforeEach(() => {
  mockFake.reset();
  addBreadcrumb.mockClear();
  mockSession.fail = null;
});

describe('fetchEntryProvenance', () => {
  it('returns the server answer for the entry', async () => {
    mockFake.on(rpc('entry_provenance'), { data: { found: true } });

    await expect(fetchEntryProvenance('e1')).resolves.toEqual({ found: true });
    expect(mockFake.calls.filter(rpc('entry_provenance'))[0].args).toEqual([{ p_entry_id: 'e1' }]);
  });

  it.each(['PGRST202', '42883'])('is no answer, quietly, when the server has no such RPC (%s)', async (code) => {
    mockFake.on(rpc('entry_provenance'), { error: { message: 'Could not find the function', code } });

    await expect(fetchEntryProvenance('e1')).resolves.toBeNull();
    expect(addBreadcrumb).not.toHaveBeenCalled();
  });

  it('is no answer, with a breadcrumb, when the read fails', async () => {
    mockFake.on(rpc('entry_provenance'), { error: { message: 'timeout', code: '57014' } });

    await expect(fetchEntryProvenance('e1')).resolves.toBeNull();
    expect(addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { code: '57014' } }));
  });

  it('is no answer, without calling, when there is no session', async () => {
    mockSession.fail = new Error('no session');

    await expect(fetchEntryProvenance('e1')).resolves.toBeNull();
    expect(mockFake.calls).toHaveLength(0);
  });
});

describe('recordEntryAudioRoute', () => {
  it('reports the route for the entry', async () => {
    mockFake.on(rpc('record_entry_audio_route'), { data: 'recorded' });

    await recordEntryAudioRoute('e1', 'device_whisper');
    expect(mockFake.calls.filter(rpc('record_entry_audio_route'))[0].args).toEqual([
      { p_entry_id: 'e1', p_route: 'device_whisper' },
    ]);
    expect(addBreadcrumb).not.toHaveBeenCalled();
  });

  it('is quiet when the server has no such RPC', async () => {
    mockFake.on(rpc('record_entry_audio_route'), { error: { message: 'missing', code: 'PGRST202' } });

    await expect(recordEntryAudioRoute('e1', 'device_whisper')).resolves.toBeUndefined();
    expect(addBreadcrumb).not.toHaveBeenCalled();
  });

  it('leaves a breadcrumb, and never throws, when the server refuses it', async () => {
    mockFake.on(rpc('record_entry_audio_route'), { error: { message: 'audio_route_conflict', code: '22023' } });

    await expect(recordEntryAudioRoute('e1', 'assemblyai_eu_direct')).resolves.toBeUndefined();
    expect(addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({ data: { code: '22023' } }));
  });

  it('never throws when there is no session', async () => {
    mockSession.fail = new Error('no session');

    await expect(recordEntryAudioRoute('e1', 'device_whisper')).resolves.toBeUndefined();
    expect(mockFake.calls).toHaveLength(0);
  });
});
