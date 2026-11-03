import { DELETE_REVIEW_OPTIONS, LAUNCH_EXIT_OPTIONS } from '../stackTransitions';

describe('root Stack transitions (goodparts-avw)', () => {
  it('fades out of the launch splash instead of pushing', () => {
    expect(LAUNCH_EXIT_OPTIONS.animation).toBe('fade');
  });

  it('dismisses the delete review downward, the way it rose', () => {
    expect(DELETE_REVIEW_OPTIONS).toEqual({ animation: 'slide_from_bottom', gestureDirection: 'vertical' });
  });
});
