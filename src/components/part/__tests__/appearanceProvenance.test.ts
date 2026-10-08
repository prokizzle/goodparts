import { appearanceOpenLabel, appearancesByWhenWritten, appearanceWhen } from '../appearanceProvenance';

describe('appearanceWhen (GOO-784, GOO-621)', () => {
  it('dates a lived appearance by when it was linked', () => {
    expect(appearanceWhen({ createdAt: '2026-10-01T12:00:00Z' })).toEqual({ dateLabel: 'Thu, Oct 1', imported: false });
  });

  it('has no date for a lived appearance with none', () => {
    expect(appearanceWhen({ createdAt: null })).toEqual({ dateLabel: null, imported: false });
  });

  it('dates an imported appearance by when it was written, never the day it was kept', () => {
    expect(appearanceWhen({ createdAt: '2026-10-08T12:00:00Z', source: 'import', occurredAt: '2019-03-04T12:00:00Z' })).toEqual({
      dateLabel: 'Mon, Mar 4',
      imported: true,
    });
  });

  it('labels an undated import "Imported"', () => {
    expect(appearanceWhen({ createdAt: '2026-10-08T12:00:00Z', source: 'import' })).toEqual({ dateLabel: 'Imported', imported: true });
  });
});

describe('appearancesByWhenWritten', () => {
  it('orders newest written first, undated last, and keeps ties in loaded order', () => {
    const rows = [
      { id: 'kept-undated', createdAt: '2026-10-08T00:00:00Z', source: 'import' },
      { id: 'kept-old', createdAt: '2026-10-08T00:00:00Z', source: 'import', occurredAt: '2019-01-01T00:00:00Z' },
      { id: 'take-a', createdAt: '2026-10-01T00:00:00Z' },
      { id: 'take-b', createdAt: '2026-10-01T00:00:00Z' },
      { id: 'no-date', createdAt: null },
      { id: 'take-new', createdAt: '2026-10-05T00:00:00Z' },
    ];
    expect(appearancesByWhenWritten(rows).map((r) => r.id)).toEqual(['take-new', 'take-a', 'take-b', 'kept-old', 'kept-undated', 'no-date']);
    expect(rows[0].id).toBe('kept-undated');
  });
});

describe('appearanceOpenLabel (GOO-784, GOO-621)', () => {
  it('names a lived appearance by its date, or as this appearance when it has none', () => {
    expect(appearanceOpenLabel({ dateLabel: 'Thu, Oct 1', imported: false })).toBe('Open the entry from Thu, Oct 1');
    expect(appearanceOpenLabel({ dateLabel: null, imported: false })).toBe('Open the entry from this appearance');
  });

  it('marks a dated import as past writing', () => {
    expect(appearanceOpenLabel({ dateLabel: 'Mon, Mar 4', imported: true })).toBe('Open the entry from Mon, Mar 4, from your past writing');
  });

  it('never reads an undated import\'s "Imported" placeholder as a date', () => {
    expect(appearanceOpenLabel(appearanceWhen({ createdAt: '2026-10-08T12:00:00Z', source: 'import' }))).toBe(
      'Open the entry from your past writing',
    );
    expect(appearanceOpenLabel({ dateLabel: null, imported: true })).toBe('Open the entry from your past writing');
  });
});
