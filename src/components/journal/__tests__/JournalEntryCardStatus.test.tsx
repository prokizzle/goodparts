import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { JournalEntryCard } from '../JournalEntryCard';
import { formatEntryDate } from '../journalEntrySelectors';

// GOO-784 / GOO-621: the feed tells imported past writing from lived entries.

jest.mock('../../../store/journalStore', () => ({
  useJournalStore: (selector: (s: unknown) => unknown) => selector({ parts: [], mentions: [] }),
}));
jest.mock('../../../theme/ThemeContext', () => {
  const { makeTypography } = jest.requireActual('../../../design-tokens/typography');
  const { Colors: palette } = jest.requireActual('../../../design-tokens/colors');
  return { useTheme: () => ({ colors: palette, type: makeTypography(palette) }) };
});
jest.mock('../../GoodPartsIcon', () => ({ GoodPartsIcon: () => null }));

const createdAt = new Date('2026-10-01T09:30:00');
const base = { id: 'e1', transcript: 'A synthetic page about the garden.', status: 'enriched', partsCount: 0, createdAt };

// goodparts-rmr (A11Y-09): the card's spoken name replaces its children, so the visible status
// hint has to ride in it, or a VoiceOver user cannot tell an entry failed.
describe('JournalEntryCard status in its spoken name', () => {
  const date = formatEntryDate(createdAt).date;

  it('says an entry failed', async () => {
    await render(<JournalEntryCard entry={{ ...base, title: 'Garden', status: 'failed' }} onPress={jest.fn()} />);
    expect(screen.getByText('Needs attention')).toBeTruthy();
    expect(screen.getByRole('button', { name: `Garden, journal entry from ${date}. Needs attention` })).toBeTruthy();
  });

  it('says an entry is still processing', async () => {
    await render(<JournalEntryCard entry={{ ...base, status: 'transcribing' }} onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: `Journal entry from ${date}. Still processing` })).toBeTruthy();
  });

  it('adds nothing for a finished entry', async () => {
    await render(<JournalEntryCard entry={base} onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: `Journal entry from ${date}` })).toBeTruthy();
  });
});
