import { activityBadgeCopy } from '../journalTopBarSelectors';

describe('activityBadgeCopy', () => {
  it('returns "Activity" when activityCount is 0', () => {
    expect(activityBadgeCopy(0, 0, 0)).toBe('Activity');
  });

  it('returns "Activity" with zero count regardless of inFlight/failed', () => {
    expect(activityBadgeCopy(0, 3, 2)).toBe('Activity');
  });

  it('includes inFlight count when inFlightCount > 0', () => {
    expect(activityBadgeCopy(2, 2, 0)).toBe('Activity, 2 in progress');
  });

  it('uses singular "needs" for one failed job', () => {
    expect(activityBadgeCopy(1, 0, 1)).toBe('Activity, 1 needs attention');
  });

  it('uses plural "need" for multiple failed jobs', () => {
    expect(activityBadgeCopy(3, 0, 3)).toBe('Activity, 3 need attention');
  });

  it('includes both inFlight and failed parts when both > 0', () => {
    expect(activityBadgeCopy(5, 3, 2)).toBe('Activity, 3 in progress, 2 need attention');
  });

  it('handles activityCount > 0 with neither inFlight nor failed', () => {
    expect(activityBadgeCopy(1, 0, 0)).toBe('Activity, ');
  });
});
