import { recentFeed, RECENT_COUNT } from '../recentFeed';

it('takes the newest rows, as many as there are up to the count', () => {
  expect(recentFeed([1, 2, 3, 4])).toEqual([1, 2, 3]);
  expect(recentFeed([1, 2])).toEqual([1, 2]);
  expect(recentFeed([])).toEqual([]);
  expect(recentFeed([1, 2, 3], 1)).toEqual([1]);
  expect(RECENT_COUNT).toBe(3);
});
