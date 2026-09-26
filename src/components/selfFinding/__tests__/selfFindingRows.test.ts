import type { SelfFindingVisitRow } from '../../../supabase/journal';
import { formatEntryDate } from '../../journal/journalEntrySelectors';
import { RECENT_SELF_FINDING_LIMIT, selfFindingRowView } from '../selfFindingRows';

// GOO-706: one recent practice reads as its date and the word it closed with. No note, no count.

const ROW: SelfFindingVisitRow = {
  id: 's1',
  promptId: 'body-settle',
  label: 'calm',
  note: 'Private words.',
  startedAt: '2026-09-24T10:00:00+00:00',
  completedAt: '2026-09-24T10:04:00+00:00',
};
const DATE = formatEntryDate(new Date(Date.parse(ROW.completedAt))).date;

it('shows five at most', () => {
  expect(RECENT_SELF_FINDING_LIMIT).toBe(5);
});

it('reads a practice as its date and word, and leaves the note out', () => {
  const view = selfFindingRowView(ROW);
  expect(view).toEqual({
    key: 's1',
    dateLabel: DATE,
    word: 'calm',
    accessibilityLabel: `Practice on ${DATE}. You chose calm.`,
  });
  expect(JSON.stringify(view)).not.toContain('Private words.');
});

it.each([
  ['no word', null],
  ['a word the app no longer offers', 'peaceful'],
])('shows no chip for %s', (_label, label) => {
  const view = selfFindingRowView({ ...ROW, label });
  expect(view.word).toBeNull();
  expect(view.accessibilityLabel).toBe(`Practice on ${DATE}.`);
});

it('falls back to the bare word for an unreadable date', () => {
  const view = selfFindingRowView({ ...ROW, completedAt: 'not a date', label: null });
  expect(view.dateLabel).toBe('Practice');
  expect(view.accessibilityLabel).toBe('Practice.');
});
