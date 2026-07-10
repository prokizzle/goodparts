import { selectMergeCandidates, mergeCandidateName } from '../mergeCandidates';
import type { ServerPrompt } from '../../../supabase/journal';

const prompt = (over: Partial<ServerPrompt>): ServerPrompt => ({
  id: 'p1',
  type: 'disambiguate',
  text: '',
  targetKind: 'part',
  targetId: 'a',
  targetId2: 'b',
  payload: null,
  priority: 0,
  ...over,
});

const parts = [{ id: 'a', name: 'The Critic' }, { id: 'b', name: 'Inner Critic' }];

describe('selectMergeCandidates', () => {
  it('resolves a disambiguate prompt to its two live parts', () => {
    const out = selectMergeCandidates([prompt({})], parts);
    expect(out).toHaveLength(1);
    expect(out[0].primary.id).toBe('a');
    expect(out[0].secondary.id).toBe('b');
  });

  it('ignores non-disambiguate prompts', () => {
    expect(selectMergeCandidates([prompt({ type: 'rename' })], parts)).toEqual([]);
  });

  it('drops a prompt missing either target', () => {
    expect(selectMergeCandidates([prompt({ targetId2: null })], parts)).toEqual([]);
  });

  it('drops a prompt whose part no longer exists (soft ref)', () => {
    expect(selectMergeCandidates([prompt({ targetId2: 'gone' })], parts)).toEqual([]);
  });

  it('filters by targetKind — a person prompt is ignored by the default (part) selector', () => {
    expect(selectMergeCandidates([prompt({ targetKind: 'person' })], parts)).toEqual([]);
  });

  it('treats a legacy null targetKind as a part (backward compat)', () => {
    const out = selectMergeCandidates([prompt({ targetKind: null })], parts);
    expect(out).toHaveLength(1);
    expect(out[0].primary.id).toBe('a');
  });

  it('does not surface a legacy null-targetKind prompt under the person selector', () => {
    const people = [{ id: 'a', name: 'Mom' }, { id: 'b', name: 'my mother' }];
    expect(selectMergeCandidates([prompt({ targetKind: null })], people, 'person')).toEqual([]);
  });

  it('resolves person prompts when asked for the person kind', () => {
    const people = [{ id: 'a', name: 'Mom' }, { id: 'b', name: 'my mother' }];
    const out = selectMergeCandidates([prompt({ targetKind: 'person' })], people, 'person');
    expect(out).toHaveLength(1);
    expect(out[0].primary.id).toBe('a');
  });

  it('preserves input order across multiple candidates', () => {
    const out = selectMergeCandidates(
      [prompt({ id: 'p1' }), prompt({ id: 'p2', targetId: 'b', targetId2: 'a' })],
      parts,
    );
    expect(out.map((c) => c.prompt.id)).toEqual(['p1', 'p2']);
  });
});

describe('mergeCandidateName', () => {
  it('prefers the trimmed suggested name from the payload', () => {
    const c = { prompt: prompt({ payload: { suggestedName: '  The Critic  ' } }), primary: parts[0], secondary: parts[1] };
    expect(mergeCandidateName(c)).toBe('The Critic');
  });

  it('falls back to the primary name when there is no suggestion', () => {
    const c = { prompt: prompt({ payload: null }), primary: parts[0], secondary: parts[1] };
    expect(mergeCandidateName(c)).toBe('The Critic');
  });

  it('falls back to the primary name for a blank suggestion', () => {
    const c = { prompt: prompt({ payload: { suggestedName: '   ' } }), primary: parts[0], secondary: parts[1] };
    expect(mergeCandidateName(c)).toBe('The Critic');
  });
});
