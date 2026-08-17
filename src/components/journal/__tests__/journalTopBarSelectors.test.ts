import { activityBadgeCopy } from '../journalTopBarSelectors';

describe('activityBadgeCopy', () => {
  it('says just "Activity" when nothing outstanding', () => {
    expect(activityBadgeCopy(0, 0, 0)).toBe('Activity');
  });

  it('names in-flight work', () => {
    expect(activityBadgeCopy(2, 2, 0)).toBe('Activity, 2 in progress');
  });

  it('uses the singular verb for one failure', () => {
    expect(activityBadgeCopy(1, 0, 1)).toBe('Activity, 1 needs attention');
  });

  it('uses the plural verb for several failures', () => {
    expect(activityBadgeCopy(2, 0, 2)).toBe('Activity, 2 need attention');
  });

  it('names both kinds of outstanding work', () => {
    expect(activityBadgeCopy(3, 2, 1)).toBe('Activity, 2 in progress, 1 needs attention');
  });
});
