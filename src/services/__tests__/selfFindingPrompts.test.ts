import {
  SELF_FINDING_PROMPTS,
  selectSelfFindingPrompts,
} from '../selfFindingPrompts';

describe('Self-Finding prompt seed', () => {
  it('covers the four pre-Visit prompt jobs without naming Self as a part', () => {
    expect(SELF_FINDING_PROMPTS).toHaveLength(7);
    expect(new Set(SELF_FINDING_PROMPTS.map((prompt) => prompt.kind))).toEqual(
      new Set(['body_settle', 'curiosity', 'noticing', 'readiness']),
    );
    expect(SELF_FINDING_PROMPTS.every(({ text }) => !/name Self|create a part named Self/i.test(text))).toBe(true);
  });

  it('rotates deterministically and wraps at the end of the seed', () => {
    expect(selectSelfFindingPrompts(5, 4).map(({ id }) => id)).toEqual([
      'ready-enough', 'kindness', 'body-settle', 'breath-space',
    ]);
    expect(selectSelfFindingPrompts(-1, 2).map(({ id }) => id)).toEqual(['kindness', 'body-settle']);
  });

  it('caps oversized requests and returns an empty selection for zero', () => {
    expect(selectSelfFindingPrompts(2)).toHaveLength(SELF_FINDING_PROMPTS.length);
    expect(selectSelfFindingPrompts(0, 99)).toHaveLength(SELF_FINDING_PROMPTS.length);
    expect(selectSelfFindingPrompts(0, 0)).toEqual([]);
  });

  it('normalizes invalid and fractional offsets', () => {
    expect(selectSelfFindingPrompts(1.9, 1)[0].id).toBe('breath-space');
    expect(selectSelfFindingPrompts(Number.NaN, 1)[0].id).toBe('body-settle');
    expect(selectSelfFindingPrompts(Number.POSITIVE_INFINITY, 1)[0].id).toBe('body-settle');
  });
});
