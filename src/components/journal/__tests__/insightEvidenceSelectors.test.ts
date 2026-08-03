import { evidenceLabel, evidenceCaption } from '../insightEvidenceSelectors';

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
