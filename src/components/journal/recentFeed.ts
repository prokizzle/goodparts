export const RECENT_COUNT = 3;

/** The home tab's Recent strip: the newest feed rows, in-flight rows included, since the feed
 *  already orders them first. Home offers "See all" whenever there is an entry, not only when
 *  History holds more than this. */
export function recentFeed<T>(feed: readonly T[], count: number = RECENT_COUNT): T[] {
  return feed.slice(0, count);
}
