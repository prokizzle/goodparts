import { currentInsight, insightDetailBody } from '../insightDetailSelectors';

describe('insightDetailBody', () => {
  it('uses distinct long-form copy when present', () => {
    expect(insightDetailBody({ body: 'Short.', detailBody: '  Long first.\n\nLong second.  ' })).toBe(
      'Long first.\n\nLong second.',
    );
  });

  it('falls back to the card body for legacy, blank, or duplicate detail', () => {
    expect(insightDetailBody({ body: 'Short.' })).toBe('Short.');
    expect(insightDetailBody({ body: 'Short.', detailBody: '   ' })).toBe('Short.');
    expect(insightDetailBody({ body: 'Short.', detailBody: 'Short.' })).toBe('Short.');
  });
});

describe('currentInsight', () => {
  it('prefers a newly cached insight after a cold fetch missed', () => {
    const cached = { id: 'insight-1' };
    expect(currentInsight(cached, { id: 'insight-1', insight: null }, 'insight-1')).toBe(cached);
    expect(currentInsight(undefined, { id: 'insight-1', insight: cached }, 'insight-1')).toBe(cached);
    expect(currentInsight(undefined, { id: 'other', insight: cached }, 'insight-1')).toBeNull();
    expect(currentInsight(undefined, null, 'insight-1')).toBeNull();
  });
});
