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

describe('JournalEntryCard, imported past writing', () => {
  it('marks it, dates it by when it was written, and says so to a screen reader', async () => {
    const occurredAt = new Date('2023-04-05T12:00:00');
    const date = formatEntryDate(occurredAt).date;
    await render(<JournalEntryCard entry={{ ...base, source: 'import', occurredAt }} onPress={jest.fn()} />);
    expect(screen.getByText('From your past writing')).toBeTruthy();
    expect(screen.getByText(date)).toBeTruthy();
    expect(screen.getByRole('button', { name: `Imported entry from ${date}` })).toBeTruthy();
  });

  it('labels an undated import Imported', async () => {
    await render(<JournalEntryCard entry={{ ...base, title: 'Old notes', source: 'import' }} onPress={jest.fn()} />);
    expect(screen.getByText('Imported')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Old notes, imported entry' })).toBeTruthy();
  });

  it('leaves a lived entry as it was', async () => {
    const date = formatEntryDate(createdAt).date;
    await render(<JournalEntryCard entry={{ ...base, source: 'take' }} onPress={jest.fn()} />);
    expect(screen.queryByText('From your past writing')).toBeNull();
    expect(screen.getByRole('button', { name: `Journal entry from ${date}` })).toBeTruthy();
  });

  it('marks an import on a card with nothing to open', async () => {
    await render(<JournalEntryCard entry={{ ...base, source: 'import' }} />);
    expect(screen.getByText('From your past writing')).toBeTruthy();
  });
});
