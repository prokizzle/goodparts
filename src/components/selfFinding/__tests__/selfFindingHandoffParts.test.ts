import type { FSPart } from '../../../store/journalStoreTypes';
import { HANDOFF_PART_LIMIT, handoffParts, mayOfferHandoff } from '../selfFindingHandoffParts';

// GOO-707: the parts a saved practice offers a Visit with. Never an exile (its one prompt turns
// toward the hurt, and the practice has read no consent), newest first, a few at most.

const part = (id: string, roleCategory: string, lastSeen?: string): FSPart => ({
  id,
  name: `Part ${id}`,
  canonicalName: `part_${id}`,
  roleCategory,
  ...(lastSeen ? { lastSeen: new Date(lastSeen) } : {}),
});

describe('handoffParts', () => {
  it('leaves out an exile and keeps every role a Visit can ask without consent', () => {
    const parts = [
      part('p', 'protector', '2026-09-20'),
      part('e', 'exile', '2026-09-25'),
      part('m', 'manager', '2026-09-19'),
      part('f', 'firefighter', '2026-09-18'),
      part('u', 'unknown', '2026-09-17'),
    ];
    expect(handoffParts(parts).map((p) => p.id)).toEqual(['p', 'm', 'f', 'u']);
  });

  it('reads the role in any case, as the Visit does', () => {
    expect(handoffParts([part('e', 'EXILE'), part('m', 'Manager')]).map((p) => p.id)).toEqual(['m']);
  });

  it('lists the parts seen most recently first, undated ones last, and keeps a tie in order', () => {
    const parts = [part('a', 'manager'), part('b', 'manager', '2026-09-01'), part('c', 'manager'), part('d', 'manager', '2026-09-10')];
    expect(handoffParts(parts).map((p) => p.id)).toEqual(['d', 'b', 'a', 'c']);
  });

  it('offers a few at most', () => {
    const parts = Array.from({ length: HANDOFF_PART_LIMIT + 3 }, (_, i) => part(`p${i}`, 'protector'));
    expect(handoffParts(parts)).toHaveLength(HANDOFF_PART_LIMIT);
    expect(handoffParts(parts, 2)).toHaveLength(2);
  });

  it('never reorders the list it was given', () => {
    const parts = [part('a', 'manager', '2026-09-01'), part('b', 'manager', '2026-09-10')];
    handoffParts(parts);
    expect(parts.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('offers nothing when there are no parts, or only exiles', () => {
    expect(handoffParts([])).toEqual([]);
    expect(handoffParts([part('e', 'exile')])).toEqual([]);
  });
});

describe('mayOfferHandoff', () => {
  it('offers a Visit after an ordinary note, or none', () => {
    expect(mayOfferHandoff('A little calmer than before.')).toBe(true);
    expect(mayOfferHandoff(null)).toBe(true);
  });

  it('offers no Visit after a note that reads as crisis', () => {
    expect(mayOfferHandoff('Honestly I dont want to be here anymore.')).toBe(false);
  });
});
