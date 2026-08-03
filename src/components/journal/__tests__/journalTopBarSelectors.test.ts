import { activityBadgeCopy } from '../journalTopBarSelectors';

describe('activityBadgeCopy', () => {
  it('says just "Activity" when navigating with nothing outstanding', () => {
    expect(activityBadgeCopy(0, 0, 0, 'navigate')).toBe('Activity');
  });

  it('names in-flight work when navigating', () => {
    expect(activityBadgeCopy(2, 2, 0, 'navigate')).toBe('Activity, 2 in progress');
  });

  it('uses the singular verb for one failure', () => {
    expect(activityBadgeCopy(1, 0, 1, 'navigate')).toBe('Activity, 1 needs attention');
  });

  it('uses the plural verb for several failures', () => {
    expect(activityBadgeCopy(2, 0, 2, 'navigate')).toBe('Activity, 2 need attention');
  });

  it('names both kinds of outstanding work', () => {
    expect(activityBadgeCopy(3, 2, 1, 'navigate')).toBe('Activity, 2 in progress, 1 needs attention');
  });

  it('offers to show the drawer when it is collapsed', () => {
    expect(activityBadgeCopy(2, 2, 0, 'collapsed')).toBe('Show activity, 2 in progress');
  });

  it('offers to hide the drawer when it is expanded', () => {
    expect(activityBadgeCopy(2, 2, 0, 'expanded')).toBe('Hide activity, 2 in progress');
  });

  it('still names the action when the drawer mode has no counts to report', () => {
    expect(activityBadgeCopy(0, 0, 0, 'collapsed')).toBe('Show activity');
  });
});
