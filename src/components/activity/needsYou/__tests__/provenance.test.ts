import { provenanceFor } from '../provenance';

// Noon local time keeps every date on the same calendar day in any test time zone.
const NOW = new Date(2026, 9, 3, 12);
const OCT_1 = new Date(2026, 9, 1, 12).toISOString();

describe('provenanceFor', () => {
  it('links to the source entry, dated by the entry, when it is loaded', () => {
    const entries = [{ id: 'e1', createdAt: new Date(2026, 8, 30, 12) }];
    expect(provenanceFor({ createdAt: OCT_1, payload: { entryId: 'e1' } }, entries, NOW)).toEqual({
      text: 'From your entry on Sep 30',
      accessibilityLabel: 'Open your entry from September 30',
      entryId: 'e1',
    });
  });

  it('still links when the entry is not loaded, dated by the prompt', () => {
    expect(provenanceFor({ createdAt: OCT_1, payload: { entryId: 'e9' } }, [], NOW)).toEqual({
      text: 'From your entry on Oct 1',
      accessibilityLabel: 'Open your entry from October 1',
      entryId: 'e9',
    });
  });

  it('falls back to the prompt date when the loaded entry has no date', () => {
    const entries = [{ id: 'e1' }];
    expect(provenanceFor({ createdAt: OCT_1, payload: { entryId: 'e1' } }, entries, NOW)?.text).toBe(
      'From your entry on Oct 1',
    );
  });

  it('links without a date when neither the entry nor the prompt has one', () => {
    expect(provenanceFor({ createdAt: 'not a date', payload: { entryId: 'e1' } }, [], NOW)).toEqual({
      text: 'From one of your entries',
      accessibilityLabel: 'Open the entry this came from',
      entryId: 'e1',
    });
  });

  it('says only when it came up when the source entry is unknown', () => {
    expect(provenanceFor({ createdAt: OCT_1, payload: { reason: 'r' } }, [], NOW)).toEqual({
      text: 'Came up on Oct 1',
      accessibilityLabel: 'Came up on October 1',
      entryId: null,
    });
    expect(provenanceFor({ createdAt: OCT_1, payload: null }, [], NOW)?.entryId).toBeNull();
  });

  it('adds the year for a date outside the current year', () => {
    const old = new Date(2025, 11, 24, 12).toISOString();
    expect(provenanceFor({ createdAt: old, payload: null }, [], NOW)).toEqual({
      text: 'Came up on Dec 24, 2025',
      accessibilityLabel: 'Came up on December 24, 2025',
      entryId: null,
    });
  });

  it.each([undefined, null, '', 'garbage'])('omits the line for an unknown source and a missing or bad date (%p)', (createdAt) => {
    expect(provenanceFor({ createdAt, payload: null }, [], NOW)).toBeNull();
  });

  it('defaults "now" to the current clock', () => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    expect(provenanceFor({ createdAt: today.toISOString(), payload: null }, [])?.text).toMatch(/^Came up on \w{3} \d{1,2}$/);
  });
});
