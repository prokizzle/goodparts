import { openableLetterRows } from '../letterRows';
import type { LetterRow } from '../../../supabase/journal';

// GOO-787 review: a Letters row opens entry detail, which reads the journal's loaded entries only.

const row = (entryId: string): LetterRow => ({ entryId, createdAt: null, title: null, letter: { kind: 'to_self_past' } });

describe('openableLetterRows', () => {
  it('keeps the rows whose entry is loaded, in their order', () => {
    const rows = [row('e3'), row('e2'), row('e1')];
    expect(openableLetterRows(rows, [{ id: 'e1' }, { id: 'e3' }])).toEqual([row('e3'), row('e1')]);
  });

  it('keeps none when the journal holds none of them', () => {
    expect(openableLetterRows([row('e1')], [])).toEqual([]);
  });
});
