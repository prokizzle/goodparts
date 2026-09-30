import { type RecallCitationLookup, recallCitations } from '../recallCitations';

// GOO-788: each chip opens the record it cites, on the existing detail routes.

const LOOKUP: RecallCitationLookup = {
  entries: [
    { id: 'e1', title: 'Garden day' },
    { id: 'e2', analysis: { summary: 'Weeding with Maya' } },
    { id: 'e3', createdAt: new Date(2026, 8, 12) },
    { id: 'e4' },
  ],
  parts: [{ id: 'p1', name: 'The Planner' }],
  mentions: [
    { id: 'm1', name: 'Juniper', type: 'pet' },
    { id: 'm2', name: 'Quarterly review', type: 'situation' },
  ],
};

describe('recallCitations', () => {
  it('routes an entry, a part and a mention to their detail screens', () => {
    expect(recallCitations(['e1', 'p1', 'm1', 'm2'], LOOKUP)).toEqual([
      {
        id: 'e1',
        kind: 'entry',
        label: 'Garden day',
        a11yLabel: 'Open entry: Garden day',
        href: { pathname: '/entry/[id]', params: { id: 'e1' } },
      },
      {
        id: 'p1',
        kind: 'part',
        label: 'The Planner',
        a11yLabel: 'Open part: The Planner',
        href: { pathname: '/part/[id]', params: { id: 'p1' } },
      },
      {
        id: 'm1',
        kind: 'person',
        label: 'Juniper',
        a11yLabel: 'Open person: Juniper',
        href: { pathname: '/mention/[id]', params: { id: 'm1' } },
      },
      {
        id: 'm2',
        kind: 'situation',
        label: 'Quarterly review',
        a11yLabel: 'Open situation: Quarterly review',
        href: { pathname: '/mention/[id]', params: { id: 'm2' } },
      },
    ]);
  });

  it('labels an entry by title, else summary, else date, never by id', () => {
    const labels = recallCitations(['e2', 'e3', 'e4'], LOOKUP).map((c) => c.label);
    expect(labels[0]).toBe('Weeding with Maya');
    expect(labels[1]).toBe(new Date(2026, 8, 12).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    expect(labels[2]).toBe('an earlier entry');
  });

  it('drops a cite that does not resolve on this device', () => {
    expect(recallCitations(['gone', 'e1'], LOOKUP).map((c) => c.id)).toEqual(['e1']);
  });
});
