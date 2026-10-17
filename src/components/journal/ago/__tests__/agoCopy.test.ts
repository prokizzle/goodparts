import { AGO_DISMISS_LABEL, AGO_OPEN_HINT, agoAccessibilityLabel, agoEyebrow, agoPartLine } from '../agoCopy';
import type { AgoEcho } from '../agoEcho';

const echo: AgoEcho = { entryId: 'e1', span: 'year', onTheDay: true, label: 'A walk by the water', partName: 'The driver' };

describe('agoCopy (GOO-766)', () => {
  it('says how long ago, on the day or this week', () => {
    expect(agoEyebrow({ span: 'year', onTheDay: true })).toBe('A year ago today');
    expect(agoEyebrow({ span: 'threeMonths', onTheDay: false })).toBe('Three months ago this week');
    expect(agoEyebrow({ span: 'month', onTheDay: true })).toBe('A month ago today');
  });

  it('names the part detected in the entry', () => {
    expect(agoPartLine('The driver')).toBe('The driver was part of it.');
  });

  it('reads the whole card to a screen reader, without the part line when there is none', () => {
    expect(agoAccessibilityLabel(echo)).toBe('A year ago today. A walk by the water. The driver was part of it.');
    expect(agoAccessibilityLabel({ ...echo, partName: null })).toBe('A year ago today. A walk by the water');
  });

  it('carries no number anywhere: decision 018', () => {
    const strings = [
      agoEyebrow({ span: 'year', onTheDay: true }),
      agoEyebrow({ span: 'threeMonths', onTheDay: false }),
      agoEyebrow({ span: 'month', onTheDay: false }),
      agoPartLine('The driver'),
      AGO_DISMISS_LABEL,
      AGO_OPEN_HINT,
    ];
    for (const s of strings) expect(s).not.toMatch(/\d/);
  });
});
