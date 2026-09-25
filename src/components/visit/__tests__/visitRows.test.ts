import { RECENT_VISITS_LIMIT, visitRowView, withSavedVisit } from '../visitRows';
import { formatEntryDate } from '../../journal/journalEntrySelectors';
import type { PartVisitRow } from '../../../supabase/journal';

// GOO-609: the recent Visits on part detail. Each row is one Visit, read as a label: its date, the
// prompt, the stance and the note. Nothing counts or summarises them (GOO-377, decision 018).

const COMPLETED = '2026-09-24T18:30:00.000Z';
// formatEntryDate formats in the device's zone, so the expectation is built with it too.
const DATE = formatEntryDate(new Date(COMPLETED)).date;

function row(overrides: Partial<PartVisitRow> = {}): PartVisitRow {
  return Object.freeze({
    id: 'visit-1',
    partId: 'part-1',
    promptId: 'unblend-manager-feel',
    stance: 'curious',
    note: 'It wanted a rest.',
    startedAt: '2026-09-24T18:25:00.000Z',
    completedAt: COMPLETED,
    ...overrides,
  });
}

describe('visitRowView', () => {
  it('shows the date, the prompt, the stance and the note, and reads them as one label', () => {
    expect(visitRowView(row())).toEqual({
      key: 'visit-1',
      dateLabel: DATE,
      promptTitle: 'If it did not have to manage',
      stanceLabel: 'curious',
      note: 'It wanted a rest.',
      accessibilityLabel:
        `Visit on ${DATE}. If it did not have to manage. How you met this part: curious. Your note: It wanted a rest.`,
    });
  });

  it('leaves out of the label whatever the row does not show', () => {
    expect(visitRowView(row({ stance: null, note: null })).accessibilityLabel)
      .toBe(`Visit on ${DATE}. If it did not have to manage.`);
    expect(visitRowView(row({ promptId: 'unblend-retired', note: null })).accessibilityLabel)
      .toBe(`Visit on ${DATE}. How you met this part: curious.`);
    expect(visitRowView(row({ promptId: 'unblend-retired', stance: null })).accessibilityLabel)
      .toBe(`Visit on ${DATE}. Your note: It wanted a rest.`);
  });

  // A retired prompt id stays on its stored Visits; the row simply has no title for it.
  it('has no title for a prompt the library no longer has', () => {
    expect(visitRowView(row({ promptId: 'unblend-retired' })).promptTitle).toBeNull();
  });

  // partStanceLabel: a word outside the five shows no chip, never a guess.
  it.each(['grumpy', 'Curious', 'toString'])('shows no stance for %p', (stance) => {
    const view = visitRowView(row({ stance }));
    expect(view.stanceLabel).toBeNull();
    expect(view.accessibilityLabel).not.toContain('How you met this part');
  });

  it('shows no note for an empty one', () => {
    const view = visitRowView(row({ note: '' }));
    expect(view.note).toBeNull();
    expect(view.accessibilityLabel).not.toContain('Your note');
  });

  it('falls back to the bare word for a date it cannot read', () => {
    const view = visitRowView(row({ completedAt: 'not a date', stance: null, note: null }));
    expect(view.dateLabel).toBe('Visit');
    expect(view.accessibilityLabel).toBe('Visit. If it did not have to manage.');
  });
});

describe('withSavedVisit', () => {
  const older = row({ id: 'visit-a', completedAt: '2026-09-23T09:00:00.000Z' });
  const newer = row({ id: 'visit-b', completedAt: '2026-09-24T09:00:00.000Z' });
  const ids = (rows: PartVisitRow[]) => rows.map((r) => r.id);

  it('puts a Visit saved just now first', () => {
    const saved = row({ id: 'visit-new', completedAt: '2026-09-25T10:04:00.000Z' });
    expect(ids(withSavedVisit([newer, older], saved))).toEqual(['visit-new', 'visit-b', 'visit-a']);
  });

  // list_visits orders by completed_at desc, then id; the merge keeps that order wherever the
  // saved row falls.
  it('orders as list_visits does, newest first', () => {
    const between = row({ id: 'visit-m', completedAt: '2026-09-23T12:00:00.000Z' });
    expect(ids(withSavedVisit([newer, older], between))).toEqual(['visit-b', 'visit-m', 'visit-a']);
  });

  it('breaks a tie on completed_at by id', () => {
    const at = '2026-09-24T09:00:00.000Z';
    const z = row({ id: 'visit-z', completedAt: at });
    const m = row({ id: 'visit-m', completedAt: at });
    expect(ids(withSavedVisit([z, older], m))).toEqual(['visit-m', 'visit-z', 'visit-a']);
    expect(ids(withSavedVisit([m, older], z))).toEqual(['visit-m', 'visit-z', 'visit-a']);
  });

  // A retry that got the stored id back must not show the Visit twice.
  it('replaces a row with the same id rather than repeating it', () => {
    const saved = row({ id: 'visit-b', completedAt: newer.completedAt, note: 'Saved here.' });
    const merged = withSavedVisit([newer, older], saved);
    expect(ids(merged)).toEqual(['visit-b', 'visit-a']);
    expect(merged[0]).toBe(saved);
  });

  it('keeps no more than the cap', () => {
    const full = Array.from({ length: RECENT_VISITS_LIMIT }, (_, i) =>
      row({ id: `visit-${i}`, completedAt: new Date(Date.UTC(2026, 8, 20 - i)).toISOString() }),
    );
    const saved = row({ id: 'visit-new', completedAt: '2026-09-25T10:04:00.000Z' });
    expect(RECENT_VISITS_LIMIT).toBe(5);
    expect(ids(withSavedVisit(full, saved))).toEqual(['visit-new', 'visit-0', 'visit-1', 'visit-2', 'visit-3']);
    expect(ids(withSavedVisit([newer, older], saved, 2))).toEqual(['visit-new', 'visit-b']);
  });

  it('builds a new list and leaves the one it was given alone', () => {
    const rows = Object.freeze([older, newer]);
    const saved = row({ id: 'visit-new', completedAt: '2026-09-25T10:04:00.000Z' });
    const merged = withSavedVisit(rows, saved);
    expect(merged).not.toBe(rows);
    expect(ids([...rows])).toEqual(['visit-a', 'visit-b']);
    expect(ids(merged)).toEqual(['visit-new', 'visit-b', 'visit-a']);
  });
});
