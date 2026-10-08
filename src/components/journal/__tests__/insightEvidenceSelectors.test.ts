import { evidenceLabel, evidenceCaption, evidenceSpan } from '../insightEvidenceSelectors';

describe('evidenceLabel', () => {
  it('prefers the entry title', () => {
    expect(evidenceLabel({ id: 'e1', title: 'A Tense Call', summary: 'a summary' })).toBe('A Tense Call');
  });

  it('falls back to the summary when there is no title', () => {
    expect(evidenceLabel({ id: 'e1', summary: 'the same knot before a review' })).toBe(
      'the same knot before a review',
    );
  });

  it('truncates a long summary so a row stays one or two lines', () => {
    const long = 'x'.repeat(200);
    const label = evidenceLabel({ id: 'e1', summary: long });
    expect(label).toHaveLength(83); // 80 + the ellipsis
    expect(label.endsWith('...')).toBe(true);
  });

  it('does not truncate a summary that already fits', () => {
    const fits = 'y'.repeat(80);
    expect(evidenceLabel({ id: 'e1', summary: fits })).toBe(fits);
  });

  it('ignores whitespace-only text and falls through', () => {
    expect(evidenceLabel({ id: 'e1', title: '   ', summary: '  ' })).toBe('Untitled entry');
  });

  it('falls back to a fixed label when the entry has no text at all', () => {
    // Pre-analysis and failed entries can be cited; the row must still be tappable
    // and readable rather than rendering as an empty line.
    expect(evidenceLabel({ id: 'e1' })).toBe('Untitled entry');
  });

  it('trims surrounding whitespace', () => {
    expect(evidenceLabel({ id: 'e1', title: '  Padded  ' })).toBe('Padded');
  });
});

describe('evidenceCaption', () => {
  it('formats the entry date', () => {
    expect(evidenceCaption({ id: 'e1', createdAt: new Date('2026-03-04T12:00:00.000Z') })).toBe(
      'Wed, Mar 4',
    );
  });

  it('is empty when the entry has no date', () => {
    expect(evidenceCaption({ id: 'e1' })).toBe('');
  });
});

describe('evidenceSpan', () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

  it('is empty when the insight cites no entries', () => {
    expect(evidenceSpan([])).toBe('');
  });

  it('gives a single date for one entry', () => {
    expect(evidenceSpan([{ id: 'e1', createdAt: at('2026-07-06') }])).toBe('From 1 entry · Jul 6');
  });

  it('gives a single date when every cited entry is from one day', () => {
    expect(evidenceSpan([{ id: 'e1', createdAt: at('2026-07-06') }, { id: 'e2', createdAt: at('2026-07-06') }]))
      .toBe('From 2 entries · Jul 6');
  });

  it('spans the first to the last cited date, whatever order they come in', () => {
    expect(evidenceSpan([
      { id: 'e2', createdAt: at('2026-08-14') },
      { id: 'e1', createdAt: at('2026-10-06') },
      { id: 'e3', createdAt: at('2026-07-06') },
    ])).toBe('From 3 entries · Jul 6 – Oct 6');
  });

  it('names the years when the span crosses one', () => {
    expect(evidenceSpan([{ id: 'e1', createdAt: at('2025-12-28') }, { id: 'e2', createdAt: at('2026-01-04') }]))
      .toBe('From 2 entries · Dec 28, 2025 – Jan 4, 2026');
  });

  it('counts undated entries but dates the span from the dated ones', () => {
    expect(evidenceSpan([{ id: 'e1' }, { id: 'e2', createdAt: at('2026-07-06') }, { id: 'e3', createdAt: new Date('nope') }]))
      .toBe('From 3 entries · Jul 6');
  });

  it('gives the count alone when no cited entry has a date', () => {
    expect(evidenceSpan([{ id: 'e1' }, { id: 'e2' }])).toBe('From 2 entries');
  });
});
