import { formatEntryDate } from '../../journal/journalEntrySelectors';
import { entryLetterLabel, letterAddresseeLabel, letterRowDate } from '../letterLabel';

// GOO-787: how a letter names who it is to.

describe('letterAddresseeLabel', () => {
  it('names each kind', () => {
    expect(letterAddresseeLabel('to_part', 'The Critic')).toBe('To The Critic');
    expect(letterAddresseeLabel('from_part', 'The Critic')).toBe('From The Critic');
    expect(letterAddresseeLabel('to_person', ' Maya ')).toBe('To Maya');
    expect(letterAddresseeLabel('to_self_past', null)).toBe('To my past self');
    expect(letterAddresseeLabel('to_self_future', 'ignored')).toBe('To my future self');
  });

  it('reads generically for a missing or blank name', () => {
    expect(letterAddresseeLabel('to_part', undefined)).toBe('To one of my parts');
    expect(letterAddresseeLabel('from_part', '')).toBe('From one of my parts');
    expect(letterAddresseeLabel('to_person', '  ')).toBe('To someone in my life');
  });
});

describe('entryLetterLabel', () => {
  const parts = [{ id: 'p1', name: 'The Inner Critic' }];
  const people = [{ id: 'm1', name: 'Maya R.' }];

  it('prefers the live roster name, so a rename shows', () => {
    expect(entryLetterLabel({ kind: 'to_part', partId: 'p1', name: 'The Critic' }, parts, people)).toBe('To The Inner Critic');
    expect(entryLetterLabel({ kind: 'to_person', personId: 'm1', name: 'Maya' }, parts, people)).toBe('To Maya R.');
  });

  it('falls back to the snapshot name when the id no longer resolves', () => {
    expect(entryLetterLabel({ kind: 'from_part', partId: 'gone', name: 'The Critic' }, parts, people)).toBe('From The Critic');
    expect(entryLetterLabel({ kind: 'to_person', name: 'Sam' }, parts, people)).toBe('To Sam');
  });

  it('reads generically with neither', () => {
    expect(entryLetterLabel({ kind: 'to_part', partId: 'gone' }, parts, people)).toBe('To one of my parts');
    expect(entryLetterLabel({ kind: 'to_person', personId: 'gone' }, parts, people)).toBe('To someone in my life');
    expect(entryLetterLabel({ kind: 'to_self_past' }, parts, people)).toBe('To my past self');
  });
});

describe('letterRowDate', () => {
  it('writes the date as the journal does', () => {
    const iso = '2026-09-24T10:00:00Z';
    expect(letterRowDate(iso)).toBe(formatEntryDate(new Date(iso)).date);
  });

  it('reads the bare word for no date or one it cannot parse', () => {
    expect(letterRowDate(null)).toBe('Letter');
    expect(letterRowDate('not a date')).toBe('Letter');
  });
});
