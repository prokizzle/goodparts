import { activityDrawerDuration } from '../activityDrawerState';
import { Motion } from '../../../design-tokens/motion';

describe('activityDrawerDuration', () => {
  it('animates at the fast feedback tempo when Reduce Motion is known to be off', () => {
    expect(activityDrawerDuration(false)).toBe(Motion.fast);
  });

  it('jumps when Reduce Motion is on', () => {
    expect(activityDrawerDuration(true)).toBe(0);
  });

  it('jumps while the setting is still being read, so the first tap never animates for a Reduce Motion user', () => {
    expect(activityDrawerDuration(null)).toBe(0);
  });

  it('stays within the 200ms feedback budget', () => {
    expect(activityDrawerDuration(false)).toBeLessThanOrEqual(200);
  });
});
