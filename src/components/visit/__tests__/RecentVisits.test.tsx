import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { RecentVisits } from '../RecentVisits';
import { VISIT_COPY } from '../visitCopy';
import { CRISIS_RESOURCES } from '../../../data/crisisResources';
import * as visitSaved from '../visitSaved';
import { formatEntryDate } from '../../journal/journalEntrySelectors';
import { Colors } from '../../../design-tokens/colors';
import { makeTypography } from '../../../design-tokens/typography';
import { listPartVisits, type PartVisitRow } from '../../../supabase/journal';

// GOO-609: the recent Visits on part detail. Rows only, newest first: no count, no summary, and
// nothing at all until there is a Visit to show (the Visit button is the empty state).

let mockUseSupabase = true;
let mockAccount = { uid: 'u1' as string | null, accountDataGeneration: 0 };
let mockTextScale = 1;

jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../supabase/journal', () => ({ listPartVisits: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: unknown) => unknown) => selector(mockAccount),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette, mockTextScale) }) };
});

const listVisits = listPartVisits as jest.Mock;

function visit(id: string, completedAt: string, overrides: Partial<PartVisitRow> = {}): PartVisitRow {
  return {
    id,
    partId: 'part-1',
    promptId: 'unblend-manager-feel',
    stance: null,
    note: null,
    startedAt: completedAt,
    completedAt,
    ...overrides,
  };
}

const OLDER = visit('visit-a', '2026-09-20T10:00:00.000Z', { stance: 'curious', note: 'It wanted a rest.' });
const NEWER = visit('visit-b', '2026-09-23T10:00:00.000Z');
const dateOf = (row: PartVisitRow) => formatEntryDate(new Date(row.completedAt)).date;

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSupabase = true;
  mockAccount = { uid: 'u1', accountDataGeneration: 0 };
  mockTextScale = 1;
  listVisits.mockResolvedValue([NEWER, OLDER]);
});

describe('a row', () => {
  const row = async () => {
    await render(<RecentVisits partId="part-1" />);
    return screen.findByLabelText(new RegExp(`^Visit on ${dateOf(OLDER)}\\.`));
  };

  // The same order as its spoken label and as the quotes on part detail: the word, then the note.
  it('shows the stance word before the note', async () => {
    const texts = within(await row()).getAllByText(/./).map((t) => t.props.children);
    expect(texts.indexOf('curious')).toBeGreaterThan(-1);
    expect(texts.indexOf('curious')).toBeLessThan(texts.indexOf('“It wanted a rest.”'));
  });

  it('sizes the date, the note and the word with the in-app text size', async () => {
    mockTextScale = 1.15;
    const scaled = makeTypography(Colors, 1.15);
    const styleOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style);
    await row();
    expect(styleOf(dateOf(OLDER))).toMatchObject({ fontSize: scaled.chipLabel.fontSize });
    expect(styleOf('“It wanted a rest.”')).toMatchObject({ fontSize: scaled.callout.fontSize, fontStyle: 'italic' });
    expect(styleOf('curious')).toMatchObject({ fontSize: scaled.chipLabel.fontSize });
  });
});

it('renders nothing while the Visits load', async () => {
  listVisits.mockImplementation(() => new Promise(() => {}));
  await render(<RecentVisits partId="part-1" />);

  expect(listVisits).toHaveBeenCalledWith('part-1', 5);
  expect(screen.toJSON()).toBeNull();
});

it('renders nothing when the part has no Visits', async () => {
  listVisits.mockResolvedValue([]);
  await render(<RecentVisits partId="part-1" />);
  await act(async () => {});

  expect(screen.toJSON()).toBeNull();
});

// A failed load is not "none", so it says so and offers Retry.
it('shows a failed load under its heading, with a Retry that loads again', async () => {
  listVisits.mockRejectedValueOnce(new Error('offline'));
  await render(<RecentVisits partId="part-1" />);

  expect(await screen.findByText(VISIT_COPY.recentLoadError)).toBeTruthy();
  expect(screen.getByText(VISIT_COPY.recentTitle)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));

  expect(await screen.findByLabelText(new RegExp(`^Visit on ${dateOf(NEWER)}\\.`))).toBeTruthy();
  expect(listVisits).toHaveBeenCalledTimes(2);
});

it('shows each Visit in the server’s order, as one element that reads everything it shows', async () => {
  await render(<RecentVisits partId="part-1" />);
  await screen.findByText(VISIT_COPY.recentTitle);

  const rows = screen.getAllByLabelText(/^Visit on /);
  expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
    `Visit on ${dateOf(NEWER)}. If it did not have to manage.`,
    `Visit on ${dateOf(OLDER)}. If it did not have to manage. How you met this part: curious. Your note: It wanted a rest.`,
  ]);
  expect(rows.every((r) => r.props.accessible === true)).toBe(true);
  // The user's own words, quoted and clipped like the quotes on the same screen.
  const note = screen.getByText('“It wanted a rest.”');
  expect(note.props.numberOfLines).toBe(2);
  expect(screen.getByText('curious')).toBeTruthy();
});

it('adds a Visit saved for this part without loading again, and ignores another part’s', async () => {
  await render(<RecentVisits partId="part-1" />);
  await screen.findByText(VISIT_COPY.recentTitle);

  const saved = visit('visit-c', '2026-09-24T10:00:00.000Z', { note: 'Just now.' });
  await act(async () => {
    visitSaved.notifyVisitSaved(visit('visit-x', '2026-09-24T11:00:00.000Z', { partId: 'part-2', note: 'Elsewhere.' }));
    visitSaved.notifyVisitSaved(saved);
  });

  expect(screen.getAllByLabelText(/^Visit on /)[0].props.accessibilityLabel).toContain('Your note: Just now.');
  expect(screen.queryByText('“Elsewhere.”')).toBeNull();
  expect(listVisits).toHaveBeenCalledTimes(1);
});

it('shows a Visit saved for a part that had none yet', async () => {
  listVisits.mockResolvedValue([]);
  await render(<RecentVisits partId="part-1" />);
  await act(async () => {});

  await act(async () => visitSaved.notifyVisitSaved(visit('visit-c', '2026-09-24T10:00:00.000Z', { note: 'First one.' })));

  expect(screen.getByText(VISIT_COPY.recentTitle)).toBeTruthy();
  expect(screen.getByText('“First one.”')).toBeTruthy();
});

// A merge claim moves rows in under the same uid (GOO-523); a switch brings another account's.
it('reloads when the account changes, and drops the Visits it merged in', async () => {
  await render(<RecentVisits partId="part-1" />);
  await screen.findByText(VISIT_COPY.recentTitle);
  await act(async () => visitSaved.notifyVisitSaved(visit('visit-c', '2026-09-24T10:00:00.000Z', { note: 'Merged.' })));
  expect(screen.getByText('“Merged.”')).toBeTruthy();

  listVisits.mockResolvedValue([OLDER]);
  mockAccount = { uid: 'u2', accountDataGeneration: 0 };
  await screen.rerender(<RecentVisits partId="part-1" />);
  await act(async () => {});

  expect(listVisits).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('“Merged.”')).toBeNull();
  expect(screen.getAllByLabelText(/^Visit on /)).toHaveLength(1);
});

// The signal is module-level, so a section left behind must stop listening.
it('stops listening for saved Visits when it unmounts', async () => {
  const unsubscribe = jest.fn();
  const subscribe = jest.spyOn(visitSaved, 'subscribeVisitSaved').mockReturnValue(unsubscribe);
  const view = await render(<RecentVisits partId="part-1" />);
  expect(subscribe).toHaveBeenCalledTimes(1);

  await view.unmount();

  expect(unsubscribe).toHaveBeenCalledTimes(1);
  subscribe.mockRestore();
});

// GOO-760: a note shown here gets the crisis resources an entry would.
describe('crisis resources', () => {
  it('offers them once when a Visit shown here has a note that reads as crisis', async () => {
    listVisits.mockResolvedValue([
      visit('visit-c', '2026-09-24T10:00:00.000Z', { note: 'I dont want to be here anymore' }),
      visit('visit-d', '2026-09-22T10:00:00.000Z', { note: 'I want to disappear forever' }),
      OLDER,
    ]);
    await render(<RecentVisits partId="part-1" />);
    await screen.findByText(VISIT_COPY.recentTitle);

    expect(screen.getAllByRole('header', { name: CRISIS_RESOURCES.heading })).toHaveLength(1);
  });

  it('offers them for a Visit just saved on the Visit screen', async () => {
    await render(<RecentVisits partId="part-1" />);
    await screen.findByText(VISIT_COPY.recentTitle);
    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();

    await act(async () =>
      visitSaved.notifyVisitSaved(visit('visit-c', '2026-09-24T10:00:00.000Z', { note: 'I dont want to be here anymore' })),
    );

    expect(screen.getByRole('header', { name: CRISIS_RESOURCES.heading })).toBeTruthy();
  });

  it('offers none for ordinary notes', async () => {
    await render(<RecentVisits partId="part-1" />);
    await screen.findByText(VISIT_COPY.recentTitle);

    expect(screen.queryByText(CRISIS_RESOURCES.heading)).toBeNull();
  });
});

// Decision 018 and GOO-377: a Visit is a label, never a tally.
it('shows and says nothing that counts, ranks or summarises the Visits', async () => {
  await render(<RecentVisits partId="part-1" />);
  await screen.findByText(VISIT_COPY.recentTitle);

  const shown = screen.getAllByText(/./).map((t) => String(t.props.children));
  const spoken = screen.getAllByLabelText(/./).map((e) => String(e.props.accessibilityLabel));
  expect(shown.length).toBeGreaterThan(0);
  for (const text of [...shown, ...spoken]) {
    expect(text).not.toMatch(/average|score|streak|most|\d+\s+visits?/i);
  }
});

// The Firebase fallback has no Visit RPCs.
it('renders nothing and loads nothing without Supabase', async () => {
  mockUseSupabase = false;
  await render(<RecentVisits partId="part-1" />);
  await act(async () => {});

  expect(screen.toJSON()).toBeNull();
  expect(listVisits).not.toHaveBeenCalled();
});
