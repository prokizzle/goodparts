import { IMPORTED_ENTRY_SOURCE, isImportedEntry, knownLivedTakes, livedEntries } from '../entryProvenance';

describe('entry provenance (GOO-784, GOO-621)', () => {
  it('names the server value for an imported entry', () => {
    expect(IMPORTED_ENTRY_SOURCE).toBe('import');
  });

  it('treats only source "import" as imported; a take or an unread source is lived', () => {
    expect(isImportedEntry({ source: 'import' })).toBe(true);
    expect(isImportedEntry({ source: 'take' })).toBe(false);
    // The Firebase fallback and older reads never select the column: those are all takes.
    expect(isImportedEntry({})).toBe(false);
  });

  it('keeps the lived entries in order and drops the imported ones', () => {
    const a = { id: 'a', source: 'take' };
    const b = { id: 'b', source: 'import' };
    const c = { id: 'c' };
    expect(livedEntries([a, b, c])).toEqual([a, c]);
    expect(livedEntries([])).toEqual([]);
  });

  it('knows every lived take once, from the page and the server list, by id', () => {
    const fromList = { id: 'old', createdAt: new Date(1) };
    const both = { id: 'both', createdAt: new Date(2) };
    const newTake = { id: 'new', createdAt: new Date(3), source: 'take' };
    const imported = { id: 'imp', createdAt: new Date(4), source: 'import' };
    const known = knownLivedTakes([newTake, imported, { ...both, source: 'take' }], [both, fromList]);
    expect(known.map((t) => t.id).sort()).toEqual(['both', 'new', 'old']);
  });

  it('falls back to the page when there is no server list', () => {
    const take = { id: 't', source: 'take' };
    expect(knownLivedTakes([take, { id: 'i', source: 'import' }], null)).toEqual([take]);
    expect(knownLivedTakes([take], undefined)).toEqual([take]);
  });
});
