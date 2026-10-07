import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { MoreWaysToBegin } from '../../journal/moreWays/MoreWaysToBegin';
import { MORE_WAYS_COPY } from '../../journal/moreWays/moreWaysEntries';
import { LetterButton } from '../LetterButton';
import { LetterTag } from '../LetterTag';
import { JournalEntryCard } from '../../journal/JournalEntryCard';
import { formatEntryDate } from '../../journal/journalEntrySelectors';
import { LETTER_COPY } from '../letterCopy';

// GOO-787: the ways into an unsent letter (home's More ways sheet since GOO-977, part and person
// detail) and the line that marks a
// saved one. None of them is ever shown on the Firebase fallback, which has no letter door.

const mockPush = jest.fn();
let mockUseSupabase = true;
let mockStore: Record<string, unknown> = { parts: [], mentions: [] };

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../../../supabase/config', () => ({
  get USE_SUPABASE() {
    return mockUseSupabase;
  },
}));
jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: unknown) => unknown) => selector(mockStore),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

beforeEach(() => {
  jest.clearAllMocks();
  mockUseSupabase = true;
  mockStore = { parts: [], mentions: [] };
});

describe('the letter entry on home', () => {
  it('opens a new letter from the More ways sheet', async () => {
    await render(<MoreWaysToBegin />);
    await fireEvent.press(screen.getByRole('button', { name: MORE_WAYS_COPY.trigger }));
    const row = screen.getByRole('button', { name: LETTER_COPY.entryAction });
    expect(row.props.accessibilityHint).toBe(LETTER_COPY.entryHint);
    expect(screen.getByText(LETTER_COPY.entryHint)).toBeTruthy();
    await fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith('/letter');
  });

  it('is hidden on the Firebase fallback', async () => {
    mockUseSupabase = false;
    await render(<MoreWaysToBegin />);
    expect(screen.queryByText(MORE_WAYS_COPY.trigger)).toBeNull();
    expect(screen.queryByText(LETTER_COPY.entryAction)).toBeNull();
  });
});

describe('LetterButton', () => {
  it('opens a letter to this part, carrying its name', async () => {
    await render(<LetterButton kind="part" partId="p1" name="The Critic" />);
    const button = screen.getByRole('button', { name: 'Write a letter to The Critic' });
    expect(button.props.accessibilityHint).toBe(LETTER_COPY.writePartHint);
    await fireEvent.press(button);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/letter',
      params: { kind: 'to_part', partId: 'p1', partName: 'The Critic' },
    });
  });

  it('opens a letter to this person', async () => {
    await render(<LetterButton kind="person" personId="m1" name="Maya" />);
    const button = screen.getByRole('button', { name: 'Write a letter to Maya' });
    expect(button.props.accessibilityHint).toBe(LETTER_COPY.writePersonHint);
    await fireEvent.press(button);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/letter',
      params: { kind: 'to_person', personId: 'm1', personName: 'Maya' },
    });
  });

  it('is hidden on the Firebase fallback', async () => {
    mockUseSupabase = false;
    await render(<LetterButton kind="part" partId="p1" name="The Critic" />);
    expect(screen.queryByText(LETTER_COPY.writeAction)).toBeNull();
  });
});

describe('LetterTag', () => {
  it('marks the entry as an unsent letter, with who it is to', async () => {
    await render(<LetterTag label="To my future self" />);
    expect(screen.getByText('Unsent letter · To my future self')).toBeTruthy();
  });
});

describe('a letter on the feed card', () => {
  const createdAt = new Date('2026-09-30T10:00:00Z');
  const date = formatEntryDate(createdAt).date;
  const base = { id: 'e1', transcript: 'Dear you, I see how hard you work.', status: 'enriched', partsCount: 0, createdAt };

  it('shows and speaks who the letter is to, by the part’s current name', async () => {
    mockStore = { parts: [{ id: 'p1', name: 'The Inner Critic' }], mentions: [] };
    await render(
      <JournalEntryCard entry={{ ...base, letter: { kind: 'from_part', partId: 'p1', name: 'The Critic' } }} onPress={jest.fn()} />,
    );
    expect(screen.getByText('Unsent letter · From The Inner Critic')).toBeTruthy();
    expect(screen.getByRole('button', { name: `Unsent letter, From The Inner Critic, from ${date}` })).toBeTruthy();
  });

  it('shows no letter line on a plain entry', async () => {
    await render(<JournalEntryCard entry={base} onPress={jest.fn()} />);
    expect(screen.queryByText(/Unsent letter/)).toBeNull();
    expect(screen.getByRole('button', { name: `Journal entry from ${date}` })).toBeTruthy();
  });

  it('marks a letter on a card with nothing to open', async () => {
    await render(<JournalEntryCard entry={{ ...base, letter: { kind: 'to_person', name: 'Sam' } }} />);
    expect(screen.getByText('Unsent letter · To Sam')).toBeTruthy();
  });
});
