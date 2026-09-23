/** How many of the user's own quotes the prompt detail screen shows. */
export const DETAIL_QUOTE_COUNT = 3;

/** How much of a first entry's transcript stands in for it on the prompt detail screen. */
export const DETAIL_EXCERPT_CHARS = 200;

/**
 * The newest non-empty quotes, trimmed, at most `count`. An appearance with no date sorts
 * last. The input is not reordered.
 */
export function detailQuotes(
  appearances: readonly { quote: string | null; createdAt: string | null }[],
  count: number = DETAIL_QUOTE_COUNT,
): string[] {
  return appearances
    .filter((a): a is { quote: string; createdAt: string | null } => !!a.quote?.trim())
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
    .slice(0, count)
    .map((a) => a.quote.trim());
}

/** The start of a transcript, with an ellipsis when it was cut. Empty when there is none. */
export function entryExcerpt(transcript: string | undefined): string {
  const text = (transcript ?? '').trim();
  if (text.length <= DETAIL_EXCERPT_CHARS) return text;
  return `${text.slice(0, DETAIL_EXCERPT_CHARS).trimEnd()}…`;
}
