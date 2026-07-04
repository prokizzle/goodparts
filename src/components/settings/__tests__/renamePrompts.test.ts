import { selectRenameSuggestions } from '../renamePrompts';
import type { ServerPrompt } from '../../../supabase/journal';

function prompt(p: Partial<ServerPrompt> & { id: string }): ServerPrompt {
  return {
    id: p.id,
    type: p.type ?? 'rename',
    text: p.text ?? 'Rename?',
    targetKind: p.targetKind ?? 'part',
    targetId: p.targetId ?? null,
    targetId2: p.targetId2 ?? null,
    payload: p.payload ?? null,
    priority: p.priority ?? 4,
  };
}

const parts = [
  { id: 'p1', name: 'Part 1' },
  { id: 'p2', name: 'Voice' },
];

describe('selectRenameSuggestions', () => {
  it('returns a suggestion for a rename prompt whose target part exists', () => {
    const out = selectRenameSuggestions(
      [prompt({ id: 'r1', targetId: 'p1', payload: { suggestedName: '  The Critic  ' } })],
      parts,
    );
    expect(out).toEqual([
      { prompt: expect.objectContaining({ id: 'r1' }), part: { id: 'p1', name: 'Part 1' }, suggestedName: 'The Critic' },
    ]);
  });

  it('ignores non-rename prompts', () => {
    const out = selectRenameSuggestions(
      [prompt({ id: 'd1', type: 'disambiguate', targetId: 'p1', payload: { suggestedName: 'X' } })],
      parts,
    );
    expect(out).toEqual([]);
  });

  it('ignores a prompt with no targetId', () => {
    expect(selectRenameSuggestions([prompt({ id: 'r1', targetId: null, payload: { suggestedName: 'X' } })], parts)).toEqual([]);
  });

  it('drops a suggestion whose target part no longer exists (soft ref)', () => {
    expect(selectRenameSuggestions([prompt({ id: 'r1', targetId: 'gone', payload: { suggestedName: 'X' } })], parts)).toEqual([]);
  });

  it('skips an empty / whitespace-only suggested name', () => {
    expect(selectRenameSuggestions([prompt({ id: 'r1', targetId: 'p1', payload: { suggestedName: '   ' } })], parts)).toEqual([]);
    expect(selectRenameSuggestions([prompt({ id: 'r2', targetId: 'p1', payload: null })], parts)).toEqual([]);
  });

  it('skips a no-op suggestion equal to the current name', () => {
    expect(selectRenameSuggestions([prompt({ id: 'r1', targetId: 'p2', payload: { suggestedName: 'Voice' } })], parts)).toEqual([]);
  });

  it('preserves prompt order across multiple suggestions', () => {
    const out = selectRenameSuggestions(
      [
        prompt({ id: 'r2', targetId: 'p2', payload: { suggestedName: 'The Muse' } }),
        prompt({ id: 'r1', targetId: 'p1', payload: { suggestedName: 'The Critic' } }),
      ],
      parts,
    );
    expect(out.map((s) => s.prompt.id)).toEqual(['r2', 'r1']);
  });
});
