import { JOURNAL_EXPORT_SOURCE_KIND, importSourceKindFor } from '../importSourceKind';

describe('import source kind (GOO-780)', () => {
  it('sends every journal format as journal_export, never the generic file class', () => {
    expect(JOURNAL_EXPORT_SOURCE_KIND).toBe('journal_export');
    expect(importSourceKindFor('dayone_json')).toBe('journal_export');
    expect(importSourceKindFor('reflection_csv')).toBe('journal_export');
    expect(importSourceKindFor('rosebud_markdown')).toBe('journal_export');
  });
});
