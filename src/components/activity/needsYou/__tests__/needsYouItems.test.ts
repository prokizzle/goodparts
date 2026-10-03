import type { ServerPrompt } from '../../../../supabase/journal';
import { selectNeedsYou } from '../needsYouItems';

const prompt = (over: Partial<ServerPrompt>): ServerPrompt => ({
  id: 'p',
  type: 'disambiguate',
  text: '',
  targetKind: 'part',
  targetId: null,
  targetId2: null,
  payload: null,
  priority: 4,
  ...over,
});

const parts = [
  { id: 'a', name: 'Fixer' },
  { id: 'b', name: 'The Protector' },
  { id: 'c', name: 'Morgan Hale Price' },
];
const mentions = [
  { id: 'm1', name: 'Rowan' },
  { id: 'm2', name: 'Ellison' },
];

const partMerge = prompt({ id: 'pm', targetId: 'a', targetId2: 'b' });
const legacyPartMerge = prompt({ id: 'legacy', targetKind: null, targetId: 'b', targetId2: 'c' });
const personMerge = prompt({ id: 'pp', targetKind: 'person', targetId: 'm1', targetId2: 'm2' });
const guard = prompt({
  id: 'guard',
  targetKind: 'person',
  targetId: 'm2',
  targetId2: 'm1',
  payload: { source: 'relationship_guard', reason: 'Same brother.' },
});
const rename = prompt({ id: 'rn', type: 'rename', targetId: 'c', payload: { suggestedName: 'Quinn Avery Stone' } });

describe('selectNeedsYou', () => {
  it('groups decisions as Merge parts, then Same person?, then Rename, whatever the input order', () => {
    const { groups, count } = selectNeedsYou([rename, personMerge, partMerge], parts, mentions);
    expect(groups.map((g) => g.kind)).toEqual(['partMerge', 'personMerge', 'rename']);
    expect(groups.map((g) => g.title)).toEqual(['Merge parts', 'Same person?', 'Rename']);
    expect(count).toBe(3);
  });

  it('treats a null target kind as a part pair, and both pair orders as their own cards', () => {
    const { groups } = selectNeedsYou([partMerge, legacyPartMerge, personMerge, guard], parts, mentions);
    expect(groups[0].items.map((i) => i.prompt.id)).toEqual(['pm', 'legacy']);
    expect(groups[1].items.map((i) => i.prompt.id)).toEqual(['pp', 'guard']);
  });

  it('hides a card whose target no longer exists, and does not count it', () => {
    const { groups, count } = selectNeedsYou([partMerge, personMerge], [parts[0]], mentions);
    expect(groups.map((g) => g.kind)).toEqual(['personMerge']);
    expect(count).toBe(1);
  });

  it('excludes a rename with no usable name or the current name', () => {
    const blank = prompt({ id: 'r1', type: 'rename', targetId: 'c', payload: { reason: 'vague' } });
    const same = prompt({ id: 'r2', type: 'rename', targetId: 'c', payload: { suggestedName: 'Morgan Hale Price' } });
    expect(selectNeedsYou([blank, same], parts, mentions)).toEqual({ groups: [], count: 0 });
  });

  it('leaves reflection invitations and enrichment prompts on Home', () => {
    const others = ['gap_fill', 'reflect', 'enrich'].map((type) => prompt({ id: type, type, targetId: 'a', targetId2: 'b' }));
    expect(selectNeedsYou(others, parts, mentions)).toEqual({ groups: [], count: 0 });
  });

  it('returns nothing for an empty store', () => {
    expect(selectNeedsYou([], [], [])).toEqual({ groups: [], count: 0 });
  });
});
