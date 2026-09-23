import { recentFeed, RECENT_COUNT } from '../recentFeed';

it('takes the newest rows and says whether more exist', () => {
  expect(recentFeed([1, 2, 3, 4])).toEqual({ rows: [1, 2, 3], hasMore: true });
  expect(recentFeed([1, 2])).toEqual({ rows: [1, 2], hasMore: false });
  expect(recentFeed([])).toEqual({ rows: [], hasMore: false });
  expect(RECENT_COUNT).toBe(3);
});
