import { currentInsight, insightDetailParagraphs } from '../insightDetailSelectors';

describe('insightDetailParagraphs', () => {
  // GOO-456: the synthesis prompt tells the model detail must NOT repeat the
  // body, so the detail screen must show BOTH — the summary vanished exactly
  // when the user tapped through to read.
  it('leads with the summary, expanded copy after', () => {
    expect(
      insightDetailParagraphs({ body: ' Short. ', detailBody: '  Long first.\n\nLong second.  ' }),
    ).toEqual(['Short.', 'Long first.\n\nLong second.']);
  });

  it('renders the body once for legacy, blank, or duplicate detail', () => {
    expect(insightDetailParagraphs({ body: 'Short.' })).toEqual(['Short.']);
    expect(insightDetailParagraphs({ body: 'Short.', detailBody: '   ' })).toEqual(['Short.']);
    expect(insightDetailParagraphs({ body: 'Short.', detailBody: 'Short.' })).toEqual(['Short.']);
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
