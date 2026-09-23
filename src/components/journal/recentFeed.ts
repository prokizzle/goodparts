export const RECENT_COUNT = 3;

/** The home tab's Recent strip: the newest feed rows (in-flight rows included, since the
 *  feed already orders them first) and whether History has more. */
export function recentFeed<T>(feed: readonly T[], count: number = RECENT_COUNT): { rows: T[]; hasMore: boolean } {
  return { rows: feed.slice(0, count), hasMore: feed.length > count };
}
