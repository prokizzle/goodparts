import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RecentLetters, RECENT_LETTERS_LIMIT } from '../RecentLetters';
import { LETTER_COPY } from '../letterCopy';
import { letterRowDate } from '../letterLabel';
import { listLettersForPart, listLettersForPerson, type LetterRow } from '../../../supabase/journal';

// GOO-787: the letters on part and person detail. Rows only, newest first: no count, and nothing at
// all until there is a letter to show ("Write a letter" is the empty state).

const mockPush = jest.fn();
let mockUseSupabase = true;
let mockStore: Record<string, unknown> = {};

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../supabase/journal', () => ({ listLettersForPart: jest.fn(), listLettersForPerson: jest.fn() }));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: unknown) => unknown) => selector(mockStore),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const forPart = listLettersForPart as jest.Mock;
const forPerson = listLettersForPerson as jest.Mock;

const TO_PART: LetterRow = {
  entryId: 'e2',
  createdAt: '2026-09-29T10:00:00Z',
  title: 'Easing off',
  letter: { kind: 'to_part', partId: 'p1', name: 'The Critic' },
};
const FROM_PART: LetterRow = {
  entryId: 'e1',
  createdAt: '2026-09-20T10:00:00Z',
  title: null,
  letter: { kind: 'from_part', partId: 'p1', name: 'The Critic' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSupabase = true;
  mockStore = {
    uid: 'u1',
    accountDataGeneration: 0,
    parts: [{ id: 'p1', name: 'The Inner Critic' }],
    mentions: [],
    entries: [{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }],
  };
  forPart.mockResolvedValue([TO_PART, FROM_PART]);
  forPerson.mockResolvedValue([]);
});

it('lists a part’s letters newest first, by its current name, each opening its entry', async () => {
  await render(<RecentLetters partId="p1" />);
  expect(await screen.findByText(LETTER_COPY.recentTitle)).toBeTruthy();
  expect(forPart).toHaveBeenCalledWith('p1', RECENT_LETTERS_LIMIT);
  const rows = screen.getAllByRole('button');
  expect(rows.map((r) => r.props.accessibilityLabel)).toEqual([
    `To The Inner Critic, ${letterRowDate(TO_PART.createdAt)}`,
    `From The Inner Critic, ${letterRowDate(FROM_PART.createdAt)}`,
  ]);
  expect(screen.getByText('Easing off')).toBeTruthy();
  await fireEvent.press(rows[1]);
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/entry/[id]', params: { id: 'e1' } });
});

it('never counts the letters', async () => {
  await render(<RecentLetters partId="p1" />);
  await screen.findByText(LETTER_COPY.recentTitle);
  expect(screen.queryByText(/\d+\s+letters?/i)).toBeNull();
});

it('lists a person’s letters', async () => {
  forPerson.mockResolvedValue([{ entryId: 'e3', createdAt: null, title: null, letter: { kind: 'to_person', personId: 'm1', name: 'Maya' } }]);
  await render(<RecentLetters personId="m1" />);
  expect(await screen.findByRole('button', { name: 'To Maya, Letter' })).toBeTruthy();
  expect(forPerson).toHaveBeenCalledWith('m1', RECENT_LETTERS_LIMIT);
});

it('renders nothing while loading', async () => {
  let resolve!: (rows: LetterRow[]) => void;
  forPart.mockReturnValue(new Promise((r) => (resolve = r)));
  await render(<RecentLetters partId="p1" />);
  expect(screen.queryByText(LETTER_COPY.recentTitle)).toBeNull();
  await act(async () => resolve([]));
});

it('renders nothing with no letters', async () => {
  forPart.mockResolvedValue([]);
  await render(<RecentLetters partId="p1" />);
  await act(async () => {});
  expect(forPart).toHaveBeenCalled();
  expect(screen.queryByText(LETTER_COPY.recentTitle)).toBeNull();
});

it('shows a failed load under its heading, with Retry', async () => {
  forPart.mockRejectedValueOnce(new Error('offline'));
  await render(<RecentLetters partId="p1" />);
  expect(await screen.findByText(LETTER_COPY.recentLoadError)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Easing off')).toBeTruthy();
});

it('reads nothing on the Firebase fallback', async () => {
  mockUseSupabase = false;
  await render(<RecentLetters partId="p1" />);
  expect(forPart).not.toHaveBeenCalled();
  expect(screen.queryByText(LETTER_COPY.recentTitle)).toBeNull();
});

// GOO-787 review: entry detail opens only an entry the journal has loaded, so a row it could not open
// is left out rather than leading to "Entry not found".
it('lists only the letters entry detail can open', async () => {
  mockStore = { ...mockStore, entries: [{ id: 'e1' }] };
  await render(<RecentLetters partId="p1" />);
  expect(await screen.findByText(LETTER_COPY.recentTitle)).toBeTruthy();
  expect(screen.getAllByRole('button').map((r) => r.props.accessibilityLabel)).toEqual([
    `From The Inner Critic, ${letterRowDate(FROM_PART.createdAt)}`,
  ]);
  expect(screen.queryByText('Easing off')).toBeNull();
});

it('renders nothing when no letter is one entry detail can open', async () => {
  mockStore = { ...mockStore, entries: [] };
  await render(<RecentLetters partId="p1" />);
  await act(async () => {});
  expect(forPart).toHaveBeenCalled();
  expect(screen.queryByText(LETTER_COPY.recentTitle)).toBeNull();
});
