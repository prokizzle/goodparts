import {
  DELETE_REVIEW_OPTIONS,
  LAUNCH_EXIT_OPTIONS,
  MORE_WAYS_SHEET_OPTIONS,
  RELATIONSHIP_SHEET_OPTIONS,
} from '../stackTransitions';

describe('root Stack transitions (goodparts-avw)', () => {
  it('fades out of the launch splash instead of pushing', () => {
    expect(LAUNCH_EXIT_OPTIONS.animation).toBe('fade');
  });

  it('dismisses the delete review downward, the way it rose', () => {
    expect(DELETE_REVIEW_OPTIONS).toEqual({ animation: 'slide_from_bottom', gestureDirection: 'vertical' });
  });
});

// goodparts-i4h (HIG-10): the sheets are native form sheets with a grabber and detents.
describe('sheet routes', () => {
  it('presents More ways to begin as a form sheet that fits its rows', () => {
    expect(MORE_WAYS_SHEET_OPTIONS).toEqual(
      expect.objectContaining({ presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: 'fitToContents' }),
    );
  });

  it('presents the relationship picker as a form sheet that opens at 60% and drags to full', () => {
    expect(RELATIONSHIP_SHEET_OPTIONS).toEqual(
      expect.objectContaining({ presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: [0.6, 1] }),
    );
  });
});
