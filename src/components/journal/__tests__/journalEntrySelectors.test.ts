import { formatEntryDate, entrySnippet, statusBadge, entryStatusHint, entryDisplayDate, entryDateLine } from '../journalEntrySelectors';
import { Colors, ColorsDark } from '../../../design-tokens/colors';

// ---------------------------------------------------------------------------
// formatEntryDate
// ---------------------------------------------------------------------------

describe('formatEntryDate', () => {
  it('returns empty strings when date is undefined', () => {
    expect(formatEntryDate(undefined)).toEqual({ date: '', time: '' });
  });

  it('returns non-empty date and time strings for a valid date', () => {
    const d = new Date('2024-03-15T09:30:00');
    const result = formatEntryDate(d);
    expect(result.date.length).toBeGreaterThan(0);
    expect(result.time.length).toBeGreaterThan(0);
  });

  it('date string contains the day of week abbreviation', () => {
    // March 15 2024 is a Friday
    const d = new Date('2024-03-15T09:30:00');
    const result = formatEntryDate(d);
    expect(result.date).toContain('Fri');
  });
});

// ---------------------------------------------------------------------------
// entrySnippet
// ---------------------------------------------------------------------------

describe('entrySnippet', () => {
  it('returns summary when analysis has one', () => {
    const entry = { analysis: { summary: 'Short summary' }, transcript: 'transcript' };
    expect(entrySnippet(entry)).toBe('Short summary');
  });

  it('falls back to transcript when analysis is undefined', () => {
    const entry = { analysis: undefined, transcript: 'raw transcript' };
    expect(entrySnippet(entry)).toBe('raw transcript');
  });

  it('falls back to transcript when analysis.summary is undefined', () => {
    const entry = { analysis: { summary: undefined as unknown as string }, transcript: 'fallback' };
    expect(entrySnippet(entry)).toBe('fallback');
  });

  it('truncates text longer than 120 chars with ellipsis', () => {
    const long = 'a'.repeat(121);
    const result = entrySnippet({ analysis: undefined, transcript: long });
    expect(result).toHaveLength(123); // 120 + '...'
    expect(result.endsWith('...')).toBe(true);
  });

  it('does not truncate text of exactly 120 chars', () => {
    const exact = 'b'.repeat(120);
    const result = entrySnippet({ analysis: undefined, transcript: exact });
    expect(result).toBe(exact);
  });

  it('does not truncate text shorter than 120 chars', () => {
    const short = 'hello';
    expect(entrySnippet({ analysis: undefined, transcript: short })).toBe('hello');
  });
});

// ---------------------------------------------------------------------------
// statusBadge
// ---------------------------------------------------------------------------

describe('statusBadge (GOO-438: palette-parameterized, text-duty inks)', () => {
  it('returns Complete + success color for enriched status', () => {
    const result = statusBadge(Colors, 'enriched');
    expect(result.label).toBe('Complete');
    expect(result.color).toBe(Colors.success);
  });

  it('returns Failed + error color for failed status', () => {
    const result = statusBadge(Colors, 'failed');
    expect(result.label).toBe('Failed');
    expect(result.color).toBe(Colors.error);
  });

  it('returns Processing + accentText — the badge colour paints 10px text, a duty accent fails', () => {
    const result = statusBadge(Colors, 'received');
    expect(result.label).toBe('Processing');
    expect(result.color).toBe(Colors.accentText);
    expect(result.color).not.toBe(Colors.accent);
  });

  it('returns Saved + muted color for unknown/non-running status', () => {
    const result = statusBadge(Colors, 'something_else');
    expect(result.label).toBe('Saved');
    expect(result.color).toBe(Colors.textMuted);
  });

  it('resolves through the palette it is handed — dark mode no longer paints light hues', () => {
    expect(statusBadge(ColorsDark, 'received').color).toBe(ColorsDark.accentText);
    expect(statusBadge(ColorsDark, 'enriched').color).toBe(ColorsDark.success);
  });
});

// ---------------------------------------------------------------------------
// entryStatusHint
// ---------------------------------------------------------------------------

describe('entryStatusHint', () => {
  it('returns null for a completed (enriched) entry — the common case shows no clutter', () => {
    expect(entryStatusHint('enriched')).toBeNull();
  });

  it('returns null for a saved/unknown status', () => {
    expect(entryStatusHint('something_else')).toBeNull();
  });

  it('flags a failed entry with the error tone', () => {
    expect(entryStatusHint('failed')).toEqual({ label: 'Needs attention', tone: 'error' });
  });

  it('flags an in-flight entry with the muted tone', () => {
    expect(entryStatusHint('received')).toEqual({ label: 'Still processing', tone: 'muted' });
  });
});

// ---------------------------------------------------------------------------
// entryDisplayDate / entryDateLine (GOO-784, decision 017)
// ---------------------------------------------------------------------------

describe('entryDisplayDate', () => {
  const createdAt = new Date('2026-10-01T09:30:00');

  it('dates a take by when it was made', () => {
    expect(entryDisplayDate({ createdAt })).toEqual(formatEntryDate(createdAt));
    expect(entryDisplayDate({ createdAt, source: 'take' })).toEqual(formatEntryDate(createdAt));
  });

  it('dates an import by when it was written, with no invented time', () => {
    const occurredAt = new Date('2023-04-05T12:00:00');
    expect(entryDisplayDate({ createdAt, occurredAt, source: 'import' })).toEqual({ date: formatEntryDate(occurredAt).date, time: '' });
  });

  it('labels an undated import Imported rather than giving it the admission date', () => {
    expect(entryDisplayDate({ createdAt, source: 'import' })).toEqual({ date: 'Imported', time: '' });
  });
});

describe('entryDateLine', () => {
  it('joins what is there with a middle dot', () => {
    expect(entryDateLine({ date: 'Fri, Mar 15', time: '9:30 AM' }, true)).toBe('Fri, Mar 15 · 9:30 AM');
    expect(entryDateLine({ date: 'Fri, Mar 15', time: '9:30 AM' }, false)).toBe('9:30 AM');
    expect(entryDateLine({ date: 'Imported', time: '' }, true)).toBe('Imported');
    expect(entryDateLine({ date: 'Imported', time: '' }, false)).toBe('');
  });
});
