import { activityBadgeCopy, activityBadgeNumber } from '../journalTopBarSelectors';

describe('activityBadgeCopy', () => {
  it('says just "Activity" when nothing outstanding', () => {
    expect(activityBadgeCopy(0, 0, 0)).toBe('Activity');
  });

  it('says just "Activity" for a dismissible take that is neither in flight nor failed', () => {
    expect(activityBadgeCopy(1, 0, 0)).toBe('Activity');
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

  it('names open decisions first, ahead of jobs (GOO-941)', () => {
    expect(activityBadgeCopy(0, 0, 0, 1)).toBe('Activity, 1 decision waiting');
    expect(activityBadgeCopy(2, 1, 1, 2)).toBe('Activity, 2 decisions waiting, 1 in progress, 1 needs attention');
  });
});

describe('activityBadgeNumber', () => {
  it('counts what is owed a tap: open decisions plus failures, never in-flight work', () => {
    expect(activityBadgeNumber(0, 0)).toBe(0);
    expect(activityBadgeNumber(1, 0)).toBe(1);
    expect(activityBadgeNumber(1, 2)).toBe(3);
  });

  it('caps the visible number so the badge stays one small pill', () => {
    expect(activityBadgeNumber(50, 49)).toBe(99);
    expect(activityBadgeNumber(50, 50)).toBe('99+');
  });
});
