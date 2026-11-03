import { Motion } from '../motion';
import { timingUnlessReduced } from '../motionTiming';

describe('timingUnlessReduced', () => {
  it('runs on the given token when motion is allowed', () => {
    expect(timingUnlessReduced(false, Motion.gentle)).toEqual({ duration: Motion.gentle });
  });

  it('moves at once under Reduce Motion and while the setting is unknown', () => {
    expect(timingUnlessReduced(true, Motion.fast)).toBeNull();
    expect(timingUnlessReduced(null, Motion.fast)).toBeNull();
  });
});
