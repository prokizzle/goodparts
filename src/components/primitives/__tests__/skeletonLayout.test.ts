import { LOADING_REGION_A11Y, skeletonLineWidth } from '../skeletonLayout';

describe('skeletonLineWidth', () => {
  it('keeps a lone line full width', () => {
    expect(skeletonLineWidth(0, 1)).toBe('100%');
  });

  it('shortens only the last line of a multi-line block', () => {
    expect([0, 1, 2].map((i) => skeletonLineWidth(i, 3))).toEqual(['100%', '100%', '60%']);
  });
});

describe('LOADING_REGION_A11Y', () => {
  it('announces one busy progressbar labelled Loading', () => {
    expect(LOADING_REGION_A11Y).toEqual({
      accessible: true,
      accessibilityRole: 'progressbar',
      accessibilityLabel: 'Loading',
      accessibilityState: { busy: true },
    });
  });
});
