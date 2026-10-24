/**
 * The write modules with the vault on (GOO-1034 PR3): each posts the RPC's arguments to the vault
 * route in the route's body shape, pins the write to the account it belongs to, and reads the
 * answer as the direct path reads the RPC's. With vault_writes off, every write calls its RPC as
 * before and nothing goes to the vault (the last block here; the modules' own tests hold the
 * direct path's detail).
 */
import { createFakeSupabase } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'user-1'),
}));
jest.mock('@sentry/react-native', () => ({ addBreadcrumb: jest.fn(), captureException: jest.fn(), captureMessage: jest.fn() }));
jest.mock('../../services/collectionGrant', () => ({
  requireCollectionGrant: jest.fn().mockResolvedValue(undefined),
  serverGrantRefusalOr: (error: unknown) => error,
}));
const mockVault = { on: true, post: jest.fn() };
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultWritesOn: () => mockVault.on,
  vaultPost: (...args: unknown[]) => mockVault.post(...args),
}));

import { submitAudioEntry, submitEntry } from '../journalEntries';
import { createPartVisit, createSelfFindingVisit } from '../journalVisits';
import { resolvePrompt } from '../journalPrompts';
import { confirmPartSuggestion } from '../partSuggestions';
import { importJournalEntries } from '../journalImports';
import {
  deletePart,
  deletePerson,
  mergeParts,
  mergePersons,
  renamePart,
  renamePerson,
  undoMerge,
  updatePersonRelationship,
} from '../journalEdits';

beforeEach(() => {
  mockFake.reset();
  mockVault.on = true;
  mockVault.post.mockReset();
});

afterEach(() => {
  // Every vault branch goes through the vault alone: no RPC beside it.
  if (mockVault.on) expect(mockFake.calls).toEqual([]);
});

describe('entries', () => {
  it('posts a take to /entries with every argument by name, pinned to its account', async () => {
    mockVault.post.mockResolvedValueOnce({ id: 'e1' });
    await expect(submitEntry('  five words make a take  ', 12, 'q1', 'job-1', { kind: 'part', id: 'p1' }, 'uid-a')).resolves.toBe('e1');
    expect(mockVault.post).toHaveBeenCalledWith('/entries', {
      transcript: 'five words make a take',
      audio_duration: 12,
      prompt_id: 'q1',
      client_key: 'job-1',
      subject_kind: 'part',
      subject_id: 'p1',
    }, 'uid-a');
  });

  it('sends nulls for what a plain take leaves out, and the letter fields for a letter', async () => {
    mockVault.post.mockResolvedValue({ id: 'e2' });
    await submitEntry('five words make a take');
    expect(mockVault.post).toHaveBeenLastCalledWith('/entries', {
      transcript: 'five words make a take',
      audio_duration: null,
      prompt_id: null,
      client_key: null,
      subject_kind: null,
      subject_id: null,
    }, undefined);
    await submitEntry('five words make a take', undefined, null, undefined, null, 'uid-a', {
      addressee: { kind: 'from_part', pendingPartName: 'The Tidier' },
    });
    expect(mockVault.post.mock.calls[1]?.[1]).toMatchObject({ letter_kind: 'from_part', letter_name: 'The Tidier' });
    expect(mockVault.post.mock.calls[1]?.[1]).not.toHaveProperty('letter_part_id');
  });

  it('refuses an answer without an entry id', async () => {
    mockVault.post.mockResolvedValueOnce({ id: '' });
    await expect(submitEntry('five words make a take')).rejects.toThrow('vault /entries returned an unexpected response');
  });

  it('posts an audio take to /entries/audio', async () => {
    mockVault.post.mockResolvedValueOnce({ id: 'e3' });
    await expect(submitAudioEntry(' u/key.wav ', 30, null, null, 'uid-a', { addressee: { kind: 'to_person', personId: 'm1' } })).resolves.toBe('e3');
    expect(mockVault.post).toHaveBeenCalledWith('/entries/audio', {
      storage_path: 'u/key.wav',
      audio_duration: 30,
      prompt_id: null,
      subject_kind: null,
      subject_id: null,
      letter_kind: 'to_person',
      letter_person_id: 'm1',
    }, 'uid-a');
    mockVault.post.mockResolvedValueOnce({ id: 7 });
    await expect(submitAudioEntry('u/key.wav')).rejects.toThrow('unexpected response');
  });
});

describe('visits', () => {
  it('posts a part Visit without a label key, and a practice with one', async () => {
    mockVault.post.mockResolvedValue({ id: 'v1' });
    await expect(createPartVisit({
      partId: 'p1', promptId: 'q1', startedAt: 's', completedAt: 'c', stance: 'curious', note: null, clientKey: 'k1',
    }, 'uid-a')).resolves.toBe('v1');
    expect(mockVault.post).toHaveBeenCalledWith('/visits', {
      kind: 'part', part_id: 'p1', prompt_id: 'q1', started_at: 's', completed_at: 'c', stance: 'curious', note: null, client_key: 'k1',
    }, 'uid-a');
    await createSelfFindingVisit({ promptId: 'q1', startedAt: 's', completedAt: 'c', label: 'calm', note: 'n', clientKey: 'k2' }, 'uid-a');
    expect(mockVault.post).toHaveBeenLastCalledWith('/visits', {
      kind: 'self_finding', part_id: null, prompt_id: 'q1', started_at: 's', completed_at: 'c', stance: null, label: 'calm', note: 'n', client_key: 'k2',
    }, 'uid-a');
    mockVault.post.mockResolvedValueOnce({ id: null });
    await expect(createSelfFindingVisit({ promptId: 'q1', startedAt: 's', completedAt: 'c', label: null, note: null, clientKey: 'k3' }, null))
      .rejects.toThrow('create_visit returned an unexpected response');
  });
});

describe('prompts, suggestions and imports', () => {
  it('resolves a prompt through its route', async () => {
    mockVault.post.mockResolvedValueOnce({ updated: 1 });
    await expect(resolvePrompt('q1', 'dismissed', 'uid-a')).resolves.toBeUndefined();
    expect(mockVault.post).toHaveBeenCalledWith('/prompts/q1/resolve', { status: 'dismissed' }, 'uid-a');
  });

  it('confirms a suggestion, pinned to the session, and wants a part id back', async () => {
    mockVault.post.mockResolvedValueOnce({ id: 'p9' });
    await expect(confirmPartSuggestion('s1', 'The Planner')).resolves.toBe('p9');
    expect(mockVault.post).toHaveBeenCalledWith('/part-suggestions/s1/confirm', { name: 'The Planner' }, 'user-1');
    mockVault.post.mockResolvedValueOnce({ id: 'p9' });
    await confirmPartSuggestion('s1');
    expect(mockVault.post).toHaveBeenLastCalledWith('/part-suggestions/s1/confirm', { name: null }, 'user-1');
    mockVault.post.mockResolvedValueOnce({});
    await expect(confirmPartSuggestion('s1')).rejects.toThrow('confirm_part_suggestion returned no part id');
  });

  it('imports through /imports and reads the batch id', async () => {
    const request = { sourceKind: 'journal_export' as const, entries: [], clientKey: 'ck', expectedUid: 'uid-a' };
    mockVault.post.mockResolvedValueOnce({ batch_id: 'b1' });
    await expect(importJournalEntries(request)).resolves.toBe('b1');
    expect(mockVault.post).toHaveBeenCalledWith('/imports', { source_kind: 'journal_export', entries: [], client_key: 'ck' }, 'uid-a');
    mockVault.post.mockResolvedValueOnce({ batch_id: null });
    await expect(importJournalEntries(request)).rejects.toThrow('import_entries returned no batch id');
  });
});

describe('the edits', () => {
  it('renames a part or person and reads the collision row', async () => {
    mockVault.post.mockResolvedValueOnce({ id: 'p1', canonical_name: 'the guard', collision: false, collision_part_id: null });
    await expect(renamePart('p1', 'The Guard')).resolves.toEqual({ id: 'p1', canonicalName: 'the guard', collision: false, collisionPartId: null });
    expect(mockVault.post).toHaveBeenCalledWith('/parts/p1/rename', { name: 'The Guard' });
    mockVault.post.mockResolvedValueOnce({ id: 'm1', canonical_name: 'kai', collision: true, collision_person_id: 'm2' });
    await expect(renamePerson('m1', 'Kai')).resolves.toEqual({ id: 'm1', canonicalName: 'kai', collision: true, collisionPersonId: 'm2' });
    expect(mockVault.post).toHaveBeenLastCalledWith('/persons/m1/rename', { name: 'Kai' });
    mockVault.post.mockResolvedValueOnce({});
    await expect(renamePart('p1', 'x')).rejects.toThrow('rename_part returned an unexpected response');
  });

  it('deletes a part or person through their routes', async () => {
    mockVault.post.mockResolvedValue({});
    await expect(deletePart('p1')).resolves.toBeUndefined();
    expect(mockVault.post).toHaveBeenCalledWith('/parts/p1/delete');
    await expect(deletePerson('m1', 'uid-a')).resolves.toBeUndefined();
    expect(mockVault.post).toHaveBeenLastCalledWith('/persons/m1/delete', {}, 'uid-a');
  });

  it('merges parts and persons, and undoes a merge, reading the id each answers with', async () => {
    mockVault.post.mockResolvedValueOnce({ id: 'p1' });
    await expect(mergeParts('p1', 'p2', 'Both', null, 'uid-a')).resolves.toBe('p1');
    expect(mockVault.post).toHaveBeenCalledWith('/parts/p1/merge', { secondary_id: 'p2', name: 'Both', description: null }, 'uid-a');
    // A name left out and a description given: each optional travels as null when absent, never undefined.
    mockVault.post.mockResolvedValueOnce({ id: 'p1' });
    await expect(mergeParts('p1', 'p2', undefined, 'Both of them')).resolves.toBe('p1');
    expect(mockVault.post).toHaveBeenLastCalledWith('/parts/p1/merge', { secondary_id: 'p2', name: null, description: 'Both of them' }, undefined);
    mockVault.post.mockResolvedValueOnce({ id: 'm1' });
    await expect(mergePersons('m1', 'm2', 'uid-a')).resolves.toBe('m1');
    expect(mockVault.post).toHaveBeenLastCalledWith('/persons/m1/merge', { secondary_id: 'm2' }, 'uid-a');
    mockVault.post.mockResolvedValueOnce({ id: 'p2' });
    await expect(undoMerge('g1', 'uid-a')).resolves.toBe('p2');
    expect(mockVault.post).toHaveBeenLastCalledWith('/part-merges/g1/undo', {}, 'uid-a');
    mockVault.post.mockResolvedValueOnce({ id: '' });
    await expect(undoMerge('g1')).rejects.toThrow('undo_merge returned an unexpected response');
  });

  it('sets a relationship and reads the opened person row', async () => {
    mockVault.post.mockResolvedValueOnce({ person: { id: 'm1', relationship: 'friend', relationship_set_by: 'user' } });
    await expect(updatePersonRelationship('m1', 'friend')).resolves.toEqual({ id: 'm1', relationship: 'friend', setBy: 'user' });
    expect(mockVault.post).toHaveBeenCalledWith('/persons/m1/relationship', { relationship: 'friend' });
    mockVault.post.mockResolvedValueOnce({ person: { id: 'm1', relationship: null } });
    await expect(updatePersonRelationship('m1', null)).resolves.toEqual({ id: 'm1', relationship: null, setBy: 'model' });
    mockVault.post.mockResolvedValueOnce({ person: null });
    await expect(updatePersonRelationship('m1', null)).rejects.toThrow('update_person_relationship returned an unexpected response');
  });
});

describe('with vault_writes off', () => {
  const rpcAnswers: Record<string, unknown> = {
    submit_entry: 'e1',
    submit_audio_entry: 'e2',
    create_visit: 'v1',
    resolve_prompt: 1,
    confirm_part_suggestion: 'p9',
    import_entries: 'b1',
    rename_part: [{ id: 'p1', canonical_name: 'the guard', collision: false, collision_part_id: null }],
    rename_person: [{ id: 'm1', canonical_name: 'kai', collision: false, collision_person_id: null }],
    merge_parts: 'p1',
    merge_persons: 'm1',
    undo_merge: 'p2',
    update_person_relationship: [{ id: 'm1', relationship: 'friend', relationship_set_by: 'user' }],
  };

  beforeEach(() => {
    mockVault.on = false;
    mockFake.on((call) => call.kind === 'rpc', (call) => ({ data: rpcAnswers[call.target] ?? null, error: null }));
  });

  it('calls each write RPC as before and posts nothing to the vault', async () => {
    await expect(submitEntry('five words make a take', 12, null, 'job-1', null, 'uid-a')).resolves.toBe('e1');
    await expect(submitAudioEntry('u/key.wav', 30, null, null, 'uid-a')).resolves.toBe('e2');
    await expect(createPartVisit({
      partId: 'p1', promptId: 'q1', startedAt: 's', completedAt: 'c', stance: 'curious', note: null, clientKey: 'k1',
    }, 'uid-a')).resolves.toBe('v1');
    await expect(resolvePrompt('q1', 'dismissed', 'uid-a')).resolves.toBeUndefined();
    await expect(confirmPartSuggestion('s1', 'The Planner')).resolves.toBe('p9');
    await expect(importJournalEntries({ sourceKind: 'journal_export', entries: [], clientKey: 'ck', expectedUid: 'uid-a' })).resolves.toBe('b1');
    await expect(renamePart('p1', 'The Guard')).resolves.toMatchObject({ id: 'p1', collision: false });
    await expect(renamePerson('m1', 'Kai')).resolves.toMatchObject({ id: 'm1', collision: false });
    await expect(deletePart('p1')).resolves.toBeUndefined();
    await expect(deletePerson('m1', 'uid-a')).resolves.toBeUndefined();
    await expect(mergeParts('p1', 'p2', 'Both', null, 'uid-a')).resolves.toBe('p1');
    await expect(mergePersons('m1', 'm2', 'uid-a')).resolves.toBe('m1');
    await expect(undoMerge('g1', 'uid-a')).resolves.toBe('p2');
    await expect(updatePersonRelationship('m1', 'friend')).resolves.toEqual({ id: 'm1', relationship: 'friend', setBy: 'user' });

    expect(mockVault.post).not.toHaveBeenCalled();
    expect(mockFake.calls.filter((call) => call.kind === 'rpc').map((call) => call.target)).toEqual([
      'submit_entry',
      'submit_audio_entry',
      'create_visit',
      'resolve_prompt',
      'confirm_part_suggestion',
      'import_entries',
      'rename_part',
      'rename_person',
      'delete_part',
      'delete_person',
      'merge_parts',
      'merge_persons',
      'undo_merge',
      'update_person_relationship',
    ]);
  });
});
