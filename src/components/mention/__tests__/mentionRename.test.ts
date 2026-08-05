import { isRenameDirty, mentionDisplayName, planRename } from '../mentionRename';
import type { RenamePersonResult } from '../../../supabase/journal';

const applied = (canonicalName: string): RenamePersonResult => ({
  id: 'p1',
  canonicalName,
  collision: false,
  collisionPersonId: null,
});

const collided = (collisionPersonId: string | null): RenamePersonResult => ({
  id: 'p1',
  canonicalName: 'sarah',
  collision: true,
  collisionPersonId,
});

describe('mentionDisplayName', () => {
  it('prefers the display name', () => {
    expect(mentionDisplayName({ id: 'a', name: 'Sarah', canonicalName: 'sarah' }, 'fb')).toBe('Sarah');
  });

  // The bug this guards: `??` only falls back on null/undefined, so an empty-string name
  // rendered as "" in the merge prompt. The rest of the screen uses `||` for this reason.
  it('falls back to the canonical name when the display name is empty, not just missing', () => {
    expect(mentionDisplayName({ id: 'a', name: '', canonicalName: 'sarah' }, 'fb')).toBe('sarah');
    expect(mentionDisplayName({ id: 'a', canonicalName: 'sarah' }, 'fb')).toBe('sarah');
    expect(mentionDisplayName({ id: 'a', name: null, canonicalName: 'sarah' }, 'fb')).toBe('sarah');
  });

  it('falls back to the supplied string when the mention has neither', () => {
    expect(mentionDisplayName({ id: 'a', name: '', canonicalName: '' }, 'fb')).toBe('fb');
    expect(mentionDisplayName({ id: 'a' }, 'fb')).toBe('fb');
  });

  it('falls back when there is no mention at all', () => {
    expect(mentionDisplayName(undefined, 'fb')).toBe('fb');
    expect(mentionDisplayName(null, 'fb')).toBe('fb');
  });
});

describe('planRename', () => {
  it('reports an applied rename with the server canonical name', () => {
    expect(planRename(applied('sara_jane'), 'Sara Jane', [])).toEqual({
      action: 'applied',
      canonicalName: 'sara_jane',
    });
  });

  it('offers a merge naming the mention that already holds the name', () => {
    const known = [{ id: 'other', name: 'Sarah', canonicalName: 'sarah' }];
    expect(planRename(collided('other'), 'Sarah', known)).toEqual({
      action: 'offer-merge',
      collisionId: 'other',
      existingLabel: 'Sarah',
    });
  });

  // The colliding mention can sit outside the cached top-N. Naming the attempted spelling is
  // still truthful — that is the name that collided — and beats showing a raw uuid.
  it('falls back to the attempted name when the colliding mention is not cached', () => {
    expect(planRename(collided('missing'), 'Sarah', [])).toEqual({
      action: 'offer-merge',
      collisionId: 'missing',
      existingLabel: 'Sarah',
    });
  });

  // Should not happen — the RPC pre-checks — but a collision without a target must never be
  // reported to the user as a successful rename.
  it('reports a bare conflict when the collision carries no target id', () => {
    expect(planRename(collided(null), 'Sarah', [])).toEqual({ action: 'conflict' });
  });
});

describe('isRenameDirty', () => {
  const current = { id: 'p1', name: 'Sara', canonicalName: 'sara' };

  it('is dirty for a genuinely different name', () => {
    expect(isRenameDirty('Sarah', current)).toBe(true);
  });

  it('is not dirty for the current name', () => {
    expect(isRenameDirty('Sara', current)).toBe(false);
  });

  // The server trims too, so a whitespace-only difference would resolve to the same name —
  // a round trip that changes nothing.
  it('is not dirty when only surrounding whitespace differs', () => {
    expect(isRenameDirty('  Sara  ', current)).toBe(false);
  });

  it('is not dirty for empty or whitespace-only input', () => {
    expect(isRenameDirty('', current)).toBe(false);
    expect(isRenameDirty('   ', current)).toBe(false);
  });

  it('compares against the canonical name when the display name is empty', () => {
    const unnamed = { id: 'p1', name: '', canonicalName: 'sara' };
    expect(isRenameDirty('sara', unnamed)).toBe(false);
    expect(isRenameDirty('Sarah', unnamed)).toBe(true);
  });
});
