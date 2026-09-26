import {
  REFLECTION_WAIT_MS,
  reflectionWatchDeadline,
  rowReflection,
  withEntryReflection,
} from '../entryReflection';
import type { FSEntry } from '../journalStoreTypes';

const NOW = Date.parse('2026-09-26T12:00:00.000Z');

describe('rowReflection', () => {
  it('returns a reflection with text in it', () => {
    expect(rowReflection({ reflection: 'A part of you kept watch.' })).toBe('A part of you kept watch.');
  });

  it('treats a missing, null, empty or blank reflection as none', () => {
    expect(rowReflection({})).toBeUndefined();
    expect(rowReflection({ reflection: null })).toBeUndefined();
    expect(rowReflection({ reflection: '' })).toBeUndefined();
    expect(rowReflection({ reflection: '  \n' })).toBeUndefined();
  });
});

describe('reflectionWatchDeadline', () => {
  it('listens on an entry that just finished, until the window closes', () => {
    const finishedAtMs = NOW - 5_000;
    expect(reflectionWatchDeadline({ status: 'enriched', finishedAtMs }, NOW)).toBe(finishedAtMs + REFLECTION_WAIT_MS);
  });

  it('stops listening once the window has passed', () => {
    expect(reflectionWatchDeadline({ status: 'enriched', finishedAtMs: NOW - REFLECTION_WAIT_MS }, NOW)).toBeUndefined();
  });

  it('does not listen on an entry that is not enriched', () => {
    expect(reflectionWatchDeadline({ status: 'analyzing', finishedAtMs: NOW }, NOW)).toBeUndefined();
    expect(reflectionWatchDeadline({ status: 'failed', finishedAtMs: NOW }, NOW)).toBeUndefined();
  });

  it('does not listen when nothing says when the entry finished', () => {
    expect(reflectionWatchDeadline({ status: 'enriched' }, NOW)).toBeUndefined();
  });
});

describe('withEntryReflection', () => {
  const entries: FSEntry[] = [
    { id: 'a', transcript: '', status: 'enriched', analysis: { summary: 'A recap.' } },
    { id: 'b', transcript: '', status: 'enriched' },
  ];

  it('sets the reflection on the entry and keeps its other analysis, without touching the input', () => {
    const next = withEntryReflection(entries, 'a', 'A part of you kept watch.');
    expect(next?.[0].analysis).toEqual({ summary: 'A recap.', reflection: 'A part of you kept watch.' });
    expect(next?.[1]).toBe(entries[1]);
    expect(entries[0].analysis).toEqual({ summary: 'A recap.' });
  });

  it('gives an entry with no analysis one holding just the reflection', () => {
    expect(withEntryReflection(entries, 'b', 'Hello.')?.[1].analysis).toEqual({ reflection: 'Hello.' });
  });

  it('returns null when the entry already holds this reflection', () => {
    const next = withEntryReflection(entries, 'a', 'Same.');
    expect(next && withEntryReflection(next, 'a', 'Same.')).toBeNull();
  });

  it('clears a reflection a reanalysis took away, keeping the rest of the analysis', () => {
    const withReflection = withEntryReflection(entries, 'a', 'Old.');
    const cleared = withReflection && withEntryReflection(withReflection, 'a', undefined);
    expect(cleared?.[0].analysis).toEqual({ summary: 'A recap.' });
    expect(cleared?.[0].analysis).not.toHaveProperty('reflection');
  });

  it('returns null when clearing an entry that has no reflection', () => {
    expect(withEntryReflection(entries, 'a', undefined)).toBeNull();
    expect(withEntryReflection(entries, 'b', undefined)).toBeNull();
  });

  it('returns null for an entry the store does not hold', () => {
    expect(withEntryReflection(entries, 'missing', 'Hello.')).toBeNull();
  });
});
