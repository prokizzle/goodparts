/**
 * Library editing in supabase/journalEdits.ts (GOO-743): renaming, deleting and merging parts
 * and people, AI name suggestions, and undoing a merge. Only the Supabase edge is faked; the
 * expected-caller helper and the error mapping run for real.
 */
import { createFakeSupabase, fn, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';
import { subscribeDepthConsentChanged } from '../../data/depthConsentChanged';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));

import { PersonDeleteUnavailableError } from '../../services/personDeleteAvailability';
import {
  deletePart,
  deletePerson,
  getPartDepthConsent,
  getUndoableMerge,
  mergeParts,
  mergePersons,
  renamePart,
  renamePerson,
  setPartDepthConsent,
  suggestPartNames,
  undoMerge,
  updatePersonRelationship,
} from '../journalEdits';

const DENIED = { message: 'denied', code: '42501' };

function onlyCall(match: (call: FakeCall) => boolean): FakeCall {
  const matching = mockFake.calls.filter(match);
  expect(matching).toHaveLength(1);
  return matching[0];
}

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

beforeEach(() => mockFake.reset());

describe('every edit needs a session', () => {
  it.each([
    ['suggestPartNames', () => suggestPartNames('p1')],
    ['renamePart', () => renamePart('p1', 'Critic')],
    ['deletePart', () => deletePart('p1')],
    ['deletePerson', () => deletePerson('m1', 'u1')],
    ['mergeParts', () => mergeParts('p1', 'p2')],
    ['renamePerson', () => renamePerson('m1', 'Sam')],
    ['updatePersonRelationship', () => updatePersonRelationship('m1', 'sister')],
    ['mergePersons', () => mergePersons('m1', 'm2')],
    ['getUndoableMerge', () => getUndoableMerge('p1')],
    ['undoMerge', () => undoMerge('g1')],
    ['getPartDepthConsent', () => getPartDepthConsent('p1')],
    ['setPartDepthConsent', () => setPartDepthConsent('p1', 'granted', 'u1')],
  ])('%s sends nothing when signed out', async (_name, run) => {
    mockFake.failSession(new Error('Not signed in'));

    await expect(run()).rejects.toThrow('Not signed in');
    expect(mockFake.calls).toEqual([]);
  });
});

describe('every edit surfaces the server error with its diagnostics', () => {
  it.each([
    ['suggestPartNames', fn('suggest-part-names'), () => suggestPartNames('p1')],
    ['renamePart', rpc('rename_part'), () => renamePart('p1', 'Critic')],
    ['deletePart', rpc('delete_part'), () => deletePart('p1')],
    ['deletePerson', rpc('delete_person'), () => deletePerson('m1', 'u1')],
    ['mergeParts', rpc('merge_parts'), () => mergeParts('p1', 'p2')],
    ['renamePerson', rpc('rename_person'), () => renamePerson('m1', 'Sam')],
    ['updatePersonRelationship', rpc('update_person_relationship'), () => updatePersonRelationship('m1', null)],
    ['mergePersons', rpc('merge_persons'), () => mergePersons('m1', 'm2')],
    ['getUndoableMerge', rpc('get_undoable_merge'), () => getUndoableMerge('p1')],
    ['undoMerge', rpc('undo_merge'), () => undoMerge('g1')],
    ['getPartDepthConsent', rpc('get_part_depth_consent'), () => getPartDepthConsent('p1')],
    ['setPartDepthConsent', rpc('set_part_depth_consent'), () => setPartDepthConsent('p1', 'granted', 'u1')],
  ])('%s throws rather than reporting an edit that did not happen', async (_name, match, run) => {
    mockFake.on(match, { error: DENIED });

    await expect(run()).rejects.toThrow('denied [code=42501]');
  });
});

describe('suggestPartNames', () => {
  it('invokes the edge function with the part and an explicit limit', async () => {
    mockFake.on(fn('suggest-part-names'), { data: { suggestions: [], source: 'ai' } });

    await suggestPartNames('p1', 3);

    expect(onlyCall(fn('suggest-part-names')).args).toEqual([{ body: { partId: 'p1', limit: 3 } }]);
  });

  it('leaves the limit to the server when none is given', async () => {
    mockFake.on(fn('suggest-part-names'), { data: { suggestions: [], source: 'ai' } });

    await suggestPartNames('p1');

    expect(onlyCall(fn('suggest-part-names')).args).toEqual([{ body: { partId: 'p1' } }]);
  });

  it('keeps a limit of zero rather than dropping it as falsy', async () => {
    mockFake.on(fn('suggest-part-names'), { data: { suggestions: [], source: 'ai' } });

    await suggestPartNames('p1', 0);

    expect(onlyCall(fn('suggest-part-names')).args).toEqual([{ body: { partId: 'p1', limit: 0 } }]);
  });

  // The response is LLM output relayed through an edge function, so every field is untrusted.
  it('normalizes each suggestion defensively', async () => {
    mockFake.on(fn('suggest-part-names'), {
      data: {
        source: 'ai',
        suggestions: [
          { name: '  The Critic  ', confidence: 0.8, reason: 'Judges every entry' },
          { name: 'The Pusher', confidence: 1.7 },
          { name: 'The Worrier', confidence: -0.2, reason: 42 },
          { name: 'The Sleeper', confidence: Number.NaN },
          { name: 'The Runner', confidence: Number.POSITIVE_INFINITY },
          { name: 'The Guard', confidence: '0.5' },
          { name: '   ' },
          { name: 7 },
          null,
          'The Loner',
        ],
      },
    });

    await expect(suggestPartNames('p1')).resolves.toEqual({
      source: 'ai',
      suggestions: [
        { name: 'The Critic', confidence: 0.8, reason: 'Judges every entry' },
        { name: 'The Pusher', confidence: 1, reason: undefined },
        { name: 'The Worrier', confidence: 0, reason: undefined },
        { name: 'The Sleeper', confidence: undefined, reason: undefined },
        { name: 'The Runner', confidence: undefined, reason: undefined },
        { name: 'The Guard', confidence: undefined, reason: undefined },
      ],
    });
  });

  it('reads an unrecognized source as ai', async () => {
    mockFake.on(fn('suggest-part-names'), { data: { source: 'llm', suggestions: [{ name: 'The Critic' }] } });

    await expect(suggestPartNames('p1')).resolves.toEqual({
      source: 'ai',
      suggestions: [{ name: 'The Critic', confidence: undefined, reason: undefined }],
    });
  });

  // "insufficient" is the deliberate "nothing to ground a name in yet" signal: the UI shows a
  // "journal more entries" state, so it must not be read as a malformed answer.
  it('accepts the insufficient signal without a suggestions array', async () => {
    mockFake.on(fn('suggest-part-names'), { data: { source: 'insufficient' } });

    await expect(suggestPartNames('p1')).resolves.toEqual({ suggestions: [], source: 'insufficient' });
  });

  it('still normalizes suggestions that arrive alongside the insufficient signal', async () => {
    mockFake.on(fn('suggest-part-names'), { data: { source: 'insufficient', suggestions: [{ name: 'The Critic' }] } });

    await expect(suggestPartNames('p1')).resolves.toEqual({
      source: 'insufficient',
      suggestions: [{ name: 'The Critic', confidence: undefined, reason: undefined }],
    });
  });

  // A malformed payload is a real failure: resolving it would show an empty state that says
  // "no ideas" when the truth is "the request broke", and hide the retry.
  it.each([
    ['null', null],
    ['a string', 'The Critic'],
  ])('throws on a %s payload instead of showing an empty state', async (_label, data) => {
    mockFake.on(fn('suggest-part-names'), { data });

    await expect(suggestPartNames('p1')).rejects.toThrow('suggest-part-names returned a malformed response');
  });

  it('throws when an ai answer has no suggestions array', async () => {
    mockFake.on(fn('suggest-part-names'), { data: { source: 'ai', suggestions: 'The Critic' } });

    await expect(suggestPartNames('p1')).rejects.toThrow('suggest-part-names returned no suggestions array');
  });
});

describe('renamePart', () => {
  it('renames and returns the applied result', async () => {
    mockFake.on(rpc('rename_part'), {
      data: [{ id: 'p1', canonical_name: 'critic', collision: false, collision_part_id: null }],
    });

    await expect(renamePart('p1', 'Critic')).resolves.toEqual({
      id: 'p1',
      canonicalName: 'critic',
      collision: false,
      collisionPartId: null,
    });
    expect(onlyCall(rpc('rename_part')).args).toEqual([{ p_part_id: 'p1', p_name: 'Critic' }]);
  });

  // On a collision the server does not mutate; the result names the part to offer a merge into.
  it('returns the collision so the UI can offer a merge, from a single-row answer', async () => {
    mockFake.on(rpc('rename_part'), {
      data: { id: 'p1', canonical_name: 'critic', collision: true, collision_part_id: 'p9' },
    });

    await expect(renamePart('p1', 'Critic')).resolves.toEqual({
      id: 'p1',
      canonicalName: 'critic',
      collision: true,
      collisionPartId: 'p9',
    });
  });

  it.each([
    ['an empty set', []],
    ['no row', null],
    ['a row without an id', [{ canonical_name: 'critic' }]],
  ])('refuses %s rather than reporting a rename', async (_label, data) => {
    mockFake.on(rpc('rename_part'), { data });

    await expect(renamePart('p1', 'Critic')).rejects.toThrow('rename_part returned an unexpected response');
  });
});

describe('deletePart', () => {
  it('deletes the part', async () => {
    await expect(deletePart('p1')).resolves.toBeUndefined();
    expect(onlyCall(rpc('delete_part')).args).toEqual([{ p_part_id: 'p1' }]);
  });
});

describe('deletePerson', () => {
  it('deletes the person as the stated caller', async () => {
    await expect(deletePerson('m1', 'u1')).resolves.toBeUndefined();
    const call = onlyCall(rpc('delete_person'));
    expect(call.args).toEqual([{ p_person_id: 'm1' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('states no caller when it has none', async () => {
    await deletePerson('m1');
    expect(onlyCall(rpc('delete_person')).ops).toEqual([]);
  });

  // The app can ship before the migration: a missing function hides the action, never an error.
  it.each(['PGRST202', '42883'])('reports a database without delete_person (%s) as unavailable', async (code) => {
    mockFake.on(rpc('delete_person'), { error: { message: 'Could not find the function', code } });
    await expect(deletePerson('m1', 'u1')).rejects.toBeInstanceOf(PersonDeleteUnavailableError);
  });

  it('surfaces person_not_found as the failure it is', async () => {
    mockFake.on(rpc('delete_person'), { error: { message: 'person_not_found', code: 'P0002' } });
    await expect(deletePerson('m1', 'u1')).rejects.toThrow('person_not_found [code=P0002]');
  });
});

describe('mergeParts', () => {
  it('merges with the optional name and description as the stated caller', async () => {
    mockFake.on(rpc('merge_parts'), { data: 'p1' });

    await expect(mergeParts('p1', 'p2', 'Critic', 'Judges', 'u1')).resolves.toBe('p1');
    const call = onlyCall(rpc('merge_parts'));
    expect(call.args).toEqual([{
      p_primary_part_id: 'p1',
      p_secondary_part_id: 'p2',
      p_name: 'Critic',
      p_description: 'Judges',
    }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('sends explicit nulls, and no caller header, when the optionals are omitted', async () => {
    mockFake.on(rpc('merge_parts'), { data: 'p1' });

    await mergeParts('p1', 'p2');
    const call = onlyCall(rpc('merge_parts'));
    expect(call.args).toEqual([{
      p_primary_part_id: 'p1',
      p_secondary_part_id: 'p2',
      p_name: null,
      p_description: null,
    }]);
    expect(call.ops).toEqual([]);
  });

  it.each([['null', null], ['an empty id', '']])('refuses %s as the survivor', async (_label, data) => {
    mockFake.on(rpc('merge_parts'), { data });

    await expect(mergeParts('p1', 'p2')).rejects.toThrow('merge_parts returned an unexpected response');
  });
});

describe('renamePerson', () => {
  it('renames and returns the applied result', async () => {
    mockFake.on(rpc('rename_person'), {
      data: [{ id: 'm1', canonical_name: 'sam', collision: false, collision_person_id: null }],
    });

    await expect(renamePerson('m1', 'Sam')).resolves.toEqual({
      id: 'm1',
      canonicalName: 'sam',
      collision: false,
      collisionPersonId: null,
    });
    expect(onlyCall(rpc('rename_person')).args).toEqual([{ p_person_id: 'm1', p_name: 'Sam' }]);
  });

  it('returns the collision from a single-row answer', async () => {
    mockFake.on(rpc('rename_person'), {
      data: { id: 'm1', canonical_name: 'sam', collision: true, collision_person_id: 'm9' },
    });

    await expect(renamePerson('m1', 'Sam')).resolves.toEqual({
      id: 'm1',
      canonicalName: 'sam',
      collision: true,
      collisionPersonId: 'm9',
    });
  });

  it('reads a missing collision id as none', async () => {
    mockFake.on(rpc('rename_person'), { data: [{ id: 'm1', canonical_name: 'sam', collision: false }] });

    await expect(renamePerson('m1', 'Sam')).resolves.toMatchObject({ collisionPersonId: null });
  });

  it.each([
    ['an empty set', []],
    ['a row without an id', { id: 3 }],
  ])('refuses %s rather than reporting a rename', async (_label, data) => {
    mockFake.on(rpc('rename_person'), { data });

    await expect(renamePerson('m1', 'Sam')).rejects.toThrow('rename_person returned an unexpected response');
  });
});

describe('updatePersonRelationship', () => {
  it('sets the relationship, which hands the field to the user', async () => {
    mockFake.on(rpc('update_person_relationship'), {
      data: [{ id: 'm1', relationship: 'sister', relationship_set_by: 'user' }],
    });

    await expect(updatePersonRelationship('m1', 'sister')).resolves.toEqual({
      id: 'm1',
      relationship: 'sister',
      setBy: 'user',
    });
    expect(onlyCall(rpc('update_person_relationship')).args).toEqual([{ p_person_id: 'm1', p_relationship: 'sister' }]);
  });

  // Clearing returns the field to model control, so an absent set-by reads as the model's.
  it('clears the relationship and reads missing fields as model-owned and empty', async () => {
    mockFake.on(rpc('update_person_relationship'), { data: { id: 'm1', relationship: null } });

    await expect(updatePersonRelationship('m1', null)).resolves.toEqual({
      id: 'm1',
      relationship: null,
      setBy: 'model',
    });
    expect(onlyCall(rpc('update_person_relationship')).args).toEqual([{ p_person_id: 'm1', p_relationship: null }]);
  });

  it.each([
    ['no row', null],
    ['a row without an id', [{ relationship: 'sister' }]],
  ])('refuses %s', async (_label, data) => {
    mockFake.on(rpc('update_person_relationship'), { data });

    await expect(updatePersonRelationship('m1', 'sister'))
      .rejects.toThrow('update_person_relationship returned an unexpected response');
  });
});

describe('mergePersons', () => {
  it('merges as the stated caller and returns the survivor', async () => {
    mockFake.on(rpc('merge_persons'), { data: 'm1' });

    await expect(mergePersons('m1', 'm2', 'u1')).resolves.toBe('m1');
    const call = onlyCall(rpc('merge_persons'));
    expect(call.args).toEqual([{ p_primary_person_id: 'm1', p_secondary_person_id: 'm2' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it.each([['null', null], ['an empty id', '']])('refuses %s as the survivor', async (_label, data) => {
    mockFake.on(rpc('merge_persons'), { data });

    await expect(mergePersons('m1', 'm2')).rejects.toThrow('merge_persons returned an unexpected response');
    expect(onlyCall(rpc('merge_persons')).ops).toEqual([]);
  });
});

describe('getUndoableMerge', () => {
  it('returns the most recent undoable merge for the survivor', async () => {
    mockFake.on(rpc('get_undoable_merge'), { data: [{ merge_id: 'g1', secondary_name: 'The Pusher' }] });

    await expect(getUndoableMerge('p1')).resolves.toEqual({ mergeId: 'g1', secondaryName: 'The Pusher' });
    expect(onlyCall(rpc('get_undoable_merge')).args).toEqual([{ p_primary_part_id: 'p1' }]);
  });

  it('keeps the Undo offer when the secondary name is missing', async () => {
    mockFake.on(rpc('get_undoable_merge'), { data: { merge_id: 'g1', secondary_name: null } });

    await expect(getUndoableMerge('p1')).resolves.toEqual({ mergeId: 'g1', secondaryName: '' });
  });

  // No undoable merge is a normal answer (nothing to undo), not a failure.
  it.each([
    ['an empty set', []],
    ['no row', null],
    ['a row without a merge id', [{ secondary_name: 'The Pusher' }]],
  ])('returns null for %s', async (_label, data) => {
    mockFake.on(rpc('get_undoable_merge'), { data });

    await expect(getUndoableMerge('p1')).resolves.toBeNull();
  });
});

describe('undoMerge', () => {
  it('reverses the merge and returns the restored part', async () => {
    mockFake.on(rpc('undo_merge'), { data: 'p2' });

    await expect(undoMerge('g1')).resolves.toBe('p2');
    expect(onlyCall(rpc('undo_merge')).args).toEqual([{ p_merge_id: 'g1' }]);
  });

  it('undoes as the stated caller, as the merges do (GOO-1134)', async () => {
    mockFake.on(rpc('undo_merge'), { data: 'p2' });

    await undoMerge('g1', 'u1');

    expect(callerHeader(onlyCall(rpc('undo_merge')))).toBe('u1');
  });

  it('sends no expectation when the caller states none', async () => {
    mockFake.on(rpc('undo_merge'), { data: 'p2' });

    await undoMerge('g1');

    expect(onlyCall(rpc('undo_merge')).ops).toEqual([]);
  });

  it.each([['null', null], ['an empty id', '']])('refuses %s as the restored part', async (_label, data) => {
    mockFake.on(rpc('undo_merge'), { data });

    await expect(undoMerge('g1')).rejects.toThrow('undo_merge returned an unexpected response');
  });
});

describe('go-deeper consent (GOO-745)', () => {
  it('reads a part\'s consent', async () => {
    mockFake.on(rpc('get_part_depth_consent'), { data: 'granted', error: null });
    await expect(getPartDepthConsent('p1')).resolves.toBe('granted');
    expect(onlyCall(rpc('get_part_depth_consent')).args).toEqual([{ p_part_id: 'p1' }]);
  });

  it('refuses a status it does not know rather than guessing one', async () => {
    mockFake.on(rpc('get_part_depth_consent'), { data: 'maybe', error: null });
    await expect(getPartDepthConsent('p1')).rejects.toThrow('unexpected response');
  });

  it('grants or revokes for one part, pinned to the expected account', async () => {
    await expect(setPartDepthConsent('p1', 'revoked', 'u1')).resolves.toBeUndefined();
    const call = onlyCall(rpc('set_part_depth_consent'));
    expect(call.args).toEqual([{ p_part_id: 'p1', p_status: 'revoked' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  // GOO-609: the Visit on the same screen hears the change, and only one the server took.
  describe('telling the screen', () => {
    const heard = jest.fn();
    let unsubscribe = () => {};
    beforeEach(() => {
      heard.mockClear();
      unsubscribe = subscribeDepthConsentChanged(heard);
    });
    afterEach(() => unsubscribe());

    it('says which part changed, and to what, once the write lands', async () => {
      await setPartDepthConsent('p1', 'granted', 'u1');
      expect(heard.mock.calls).toEqual([[{ partId: 'p1', status: 'granted' }]]);
    });

    it('says nothing when the server refuses the write', async () => {
      mockFake.on(rpc('set_part_depth_consent'), { error: DENIED });
      await expect(setPartDepthConsent('p1', 'revoked', 'u1')).rejects.toThrow('denied [code=42501]');
      expect(heard).not.toHaveBeenCalled();
    });

    it('says nothing when there is no session to write with', async () => {
      mockFake.failSession(new Error('Not signed in'));
      await expect(setPartDepthConsent('p1', 'revoked', 'u1')).rejects.toThrow('Not signed in');
      expect(heard).not.toHaveBeenCalled();
    });
  });
});
